const express = require("express");
const path = require("node:path");
const { StoreDatabase } = require("./database");

const PORT = process.env.PORT || 6000;
const PUBLIC_DIR = path.join(__dirname, "public");
const DEFAULT_DATABASE_PATH = path.join(__dirname, "data", "products.sqlite");
const PRODUCT_FIELDS = new Set(["category_id", "name", "price", "stock", "description"]);

function pad(value) {
  return String(value).padStart(2, "0");
}

// API времени из предыдущей лабораторной сохраняется.
function getTimeData(use12h) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).formatToParts(new Date());

  const values = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  const { hour, minute, second } = values;
  if (![hour, minute, second].every(Number.isFinite)) throw new Error("Не удалось получить время");

  const time = use12h
    ? `${pad(hour % 12 || 12)}:${pad(minute)}:${pad(second)} ${hour < 12 ? "AM" : "PM"}`
    : `${pad(hour)}:${pad(minute)}:${pad(second)}`;
  return { time, timezone: timeZone, format: use12h ? "12h" : "24h" };
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parsePositiveInteger(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function isNonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function parseOptionalPrice(value, fieldName) {
  if (typeof value !== "string" || value.trim() === "") {
    return { error: `${fieldName} должен быть числом не меньше 0` };
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    return { error: `${fieldName} должен быть числом не меньше 0` };
  }
  return { value: number };
}

function validateCategoryName(name) {
  return typeof name === "string" && name.trim().length > 0 && name.trim().length <= 60;
}

function validateProductBody(body, { partial = false, database } = {}) {
  if (!isObject(body)) return "Тело запроса должно быть JSON-объектом";
  const keys = Object.keys(body);
  if (keys.some((key) => !PRODUCT_FIELDS.has(key))) return "Переданы неизвестные поля товара";
  if (partial && keys.length === 0) return "Необходимо передать хотя бы одно поле для изменения";
  if (!partial && !["category_id", "name", "price", "stock"].every((key) => Object.hasOwn(body, key))) {
    return "Поля category_id, name, price и stock обязательны";
  }

  if (Object.hasOwn(body, "category_id")) {
    if (!isNonNegativeInteger(body.category_id) || body.category_id === 0) {
      return "category_id должен быть положительным целым числом";
    }
    if (!database.getCategoryById(body.category_id)) return "Указанная категория не существует";
  }
  if (Object.hasOwn(body, "name") && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 150)) {
    return "Название обязательно и должно содержать не более 150 символов";
  }
  if (Object.hasOwn(body, "price") && !isNonNegativeNumber(body.price)) {
    return "Цена должна быть числом не меньше 0";
  }
  if (Object.hasOwn(body, "stock") && !isNonNegativeInteger(body.stock)) {
    return "Остаток должен быть целым числом не меньше 0";
  }
  if (Object.hasOwn(body, "description") && (typeof body.description !== "string" || body.description.length > 2000)) {
    return "Описание должно быть строкой не длиннее 2000 символов";
  }
  return null;
}

function handleUniqueError(error, res, entityName) {
  if (error && String(error.message).includes("UNIQUE constraint failed")) {
    res.status(409).json({ error: `${entityName} с таким названием уже существует` });
    return true;
  }
  return false;
}

function createApp(options = {}) {
  const databasePath = options.databasePath || DEFAULT_DATABASE_PATH;
  const database = new StoreDatabase(databasePath, { seed: options.seed !== false });
  const app = express();

  app.locals.database = database;
  app.locals.closeDatabase = () => database.close();

  app.use(express.json({ limit: "100kb" }));
  app.use(express.static(PUBLIC_DIR, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.endsWith("manifest.json")) res.type("application/manifest+json");
    }
  }));

  app.get("/", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));
  app.get("/about", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "about.html")));

  // Категории: полный CRUD.
  app.get("/api/categories", (req, res) => res.json(database.getCategories()));

  app.post("/api/categories", (req, res) => {
    if (!isObject(req.body) || !validateCategoryName(req.body.name)) {
      return res.status(400).json({ error: "Название категории обязательно (до 60 символов)" });
    }
    try {
      return res.status(201).json(database.createCategory(req.body.name.trim()));
    } catch (error) {
      if (handleUniqueError(error, res, "Категория")) return;
      throw error;
    }
  });

  app.patch("/api/categories/:id", (req, res) => {
    const id = parsePositiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: "Некорректный id категории" });
    if (!isObject(req.body) || Object.keys(req.body).length !== 1 || !validateCategoryName(req.body.name)) {
      return res.status(400).json({ error: "Для изменения передайте только непустое поле name (до 60 символов)" });
    }
    try {
      const category = database.updateCategory(id, req.body.name.trim());
      if (!category) return res.status(404).json({ error: "Категория не найдена" });
      return res.json(category);
    } catch (error) {
      if (handleUniqueError(error, res, "Категория")) return;
      throw error;
    }
  });

  app.delete("/api/categories/:id", (req, res) => {
    const id = parsePositiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: "Некорректный id категории" });
    const result = database.deleteCategory(id);
    if (result.inUse) return res.status(409).json({ error: "Нельзя удалить категорию, в которой есть товары" });
    if (!result.deleted) return res.status(404).json({ error: "Категория не найдена" });
    return res.json({ message: "Категория удалена", id });
  });

  // READ: поиск, фильтры categoryId/minPrice/maxPrice и постраничная выдача.
  app.get("/api/products", (req, res) => {
    const filters = {};
    if (req.query.categoryId !== undefined) {
      const categoryId = parsePositiveInteger(req.query.categoryId);
      if (!categoryId) return res.status(400).json({ error: "categoryId должен быть положительным целым числом" });
      if (!database.getCategoryById(categoryId)) return res.status(400).json({ error: "Указанная категория не существует" });
      filters.categoryId = categoryId;
    }
    for (const field of ["minPrice", "maxPrice"]) {
      if (req.query[field] !== undefined) {
        const parsed = parseOptionalPrice(req.query[field], field);
        if (parsed.error) return res.status(400).json({ error: parsed.error });
        filters[field] = parsed.value;
      }
    }
    if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
      return res.status(400).json({ error: "minPrice не может быть больше maxPrice" });
    }
    if (req.query.search !== undefined) {
      if (typeof req.query.search !== "string" || req.query.search.length > 100) {
        return res.status(400).json({ error: "Поисковый запрос должен быть короче 100 символов" });
      }
      filters.search = req.query.search.trim();
    }

    const page = req.query.page === undefined ? 1 : parsePositiveInteger(req.query.page);
    const perPage = req.query.perPage === undefined ? 6 : parsePositiveInteger(req.query.perPage);
    if (!page || !perPage || perPage > 24) {
      return res.status(400).json({ error: "page должен быть положительным числом, perPage — от 1 до 24" });
    }
    filters.page = page;
    filters.perPage = perPage;
    return res.json(database.getProducts(filters));
  });

  app.get("/api/products/:id", (req, res) => {
    const id = parsePositiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: "Некорректный id товара" });
    const product = database.getProductById(id);
    if (!product) return res.status(404).json({ error: "Товар не найден" });
    return res.json(product);
  });

  // CREATE: добавляет товар с категорией и описанием.
  app.post("/api/products", (req, res) => {
    const errorMessage = validateProductBody(req.body, { database });
    if (errorMessage) return res.status(400).json({ error: errorMessage });
    const product = database.createProduct({
      category_id: req.body.category_id,
      name: req.body.name.trim(),
      price: req.body.price,
      stock: req.body.stock,
      description: (req.body.description || "").trim()
    });
    return res.status(201).json(product);
  });

  // UPDATE: PATCH разрешает менять любые поля товара из белого списка.
  app.patch("/api/products/:id", (req, res) => {
    const id = parsePositiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: "Некорректный id товара" });
    const current = database.getProductById(id);
    if (!current) return res.status(404).json({ error: "Товар не найден" });
    const errorMessage = validateProductBody(req.body, { partial: true, database });
    if (errorMessage) return res.status(400).json({ error: errorMessage });
    const fields = { ...req.body };
    if (Object.hasOwn(fields, "name")) fields.name = fields.name.trim();
    if (Object.hasOwn(fields, "description")) fields.description = fields.description.trim();
    const updated = database.updateProduct(id, fields);
    return res.json(updated);
  });

  // DELETE: удаляет товар.
  app.delete("/api/products/:id", (req, res) => {
    const id = parsePositiveInteger(req.params.id);
    if (!id) return res.status(400).json({ error: "Некорректный id товара" });
    if (!database.deleteProduct(id)) return res.status(404).json({ error: "Товар не найден" });
    return res.json({ message: "Товар удалён", id });
  });

  // API предыдущей лабораторной сохранено.
  app.get("/api/time", (req, res) => {
    try {
      res.json(getTimeData(req.query.format === "12"));
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Internal server error" });
    }
  });
  app.get("/api/status", (req, res) => res.json({ status: "ok", uptime: Math.round(process.uptime()) }));

  app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
  app.use((req, res) => res.status(404).type("text/plain; charset=utf-8").send("Страница не найдена"));
  app.use((error, req, res, next) => {
    console.error(error);
    if (res.headersSent) return next(error);
    if (error && error.type === "entity.parse.failed") return res.status(400).json({ error: "Некорректный JSON" });
    if (error && error.type === "entity.too.large") return res.status(413).json({ error: "Тело запроса слишком большое" });
    return res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

if (require.main === module) {
  const app = createApp();
  const server = app.listen(PORT, () => {
    console.log(`Server started on http://localhost:${PORT}`);
    console.log(`SQLite database: ${DEFAULT_DATABASE_PATH}`);
  });
  let isShuttingDown = false;
  const shutdown = () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    server.close(() => {
      app.locals.closeDatabase();
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

module.exports = { createApp, getTimeData };
