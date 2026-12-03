const express = require("express");
const path = require("node:path");
const { ProductsDatabase } = require("./database");

const PORT = process.env.PORT || 4000;
const PUBLIC_DIR = path.join(__dirname, "public");
const DEFAULT_DATABASE_PATH = path.join(__dirname, "data", "products.sqlite");

function pad(value) {
  return String(value).padStart(2, "0");
}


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
  if (![hour, minute, second].every(Number.isFinite)) {
    throw new Error("Не удалось получить время");
  }

  let time;
  if (use12h) {
    const suffix = hour < 12 ? "AM" : "PM";
    const hour12 = hour % 12 || 12;
    time = `${pad(hour12)}:${pad(minute)}:${pad(second)} ${suffix}`;
  } else {
    time = `${pad(hour)}:${pad(minute)}:${pad(second)}`;
  }

  return { time, timezone: timeZone, format: use12h ? "12h" : "24h" };
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseProductId(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isNonNegativeNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function parsePriceFilter(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function createApp(options = {}) {
  const databasePath = options.databasePath || DEFAULT_DATABASE_PATH;
  const database = new ProductsDatabase(databasePath, { seed: options.seed !== false });
  const app = express();

  app.locals.database = database;
  app.locals.closeDatabase = () => database.close();

  app.use(express.json({ limit: "100kb" }));
  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.endsWith("manifest.json")) {
          res.type("application/manifest+json");
        }
      }
    })
  );

  app.get("/", (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "index.html"));
  });

  app.get("/about", (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, "about.html"));
  });

  // READ: GET /api/products?minPrice=100&maxPrice=500
  app.get("/api/products", (req, res) => {
    const filters = {};

    if (req.query.minPrice !== undefined) {
      const minPrice = parsePriceFilter(req.query.minPrice);
      if (minPrice === null) {
        return res.status(400).json({ error: "minPrice должен быть числом не меньше 0" });
      }
      filters.minPrice = minPrice;
    }

    if (req.query.maxPrice !== undefined) {
      const maxPrice = parsePriceFilter(req.query.maxPrice);
      if (maxPrice === null) {
        return res.status(400).json({ error: "maxPrice должен быть числом не меньше 0" });
      }
      filters.maxPrice = maxPrice;
    }

    if (
      filters.minPrice !== undefined &&
      filters.maxPrice !== undefined &&
      filters.minPrice > filters.maxPrice
    ) {
      return res.status(400).json({ error: "minPrice не может быть больше maxPrice" });
    }

    return res.json(database.getAll(filters));
  });

  // POST /api/products
  app.post("/api/products", (req, res) => {
    const body = req.body;
    if (!isObject(body)) {
      return res.status(400).json({ error: "Тело запроса должно быть JSON-объектом" });
    }

    if (typeof body.name !== "string" || body.name.trim() === "") {
      return res.status(400).json({ error: "Поле name обязательно и не должно быть пустым" });
    }
    if (!isNonNegativeNumber(body.price)) {
      return res.status(400).json({ error: "price должен быть числом не меньше 0" });
    }
    if (!isNonNegativeInteger(body.stock)) {
      return res.status(400).json({ error: "stock должен быть целым числом не меньше 0" });
    }

    const product = database.create({
      name: body.name.trim(),
      price: body.price,
      stock: body.stock
    });
    return res.status(201).json(product);
  });

  // UPDATE: PATCH /api/products/:id — разрешено менять только stock.
  app.patch("/api/products/:id", (req, res) => {
    const id = parseProductId(req.params.id);
    if (id === null) {
      return res.status(400).json({ error: "Некорректный id товара" });
    }

    const body = req.body;
    if (!isObject(body) || Object.keys(body).length !== 1 || !Object.hasOwn(body, "stock")) {
      return res.status(400).json({ error: "PATCH разрешает изменить только поле stock" });
    }
    if (!isNonNegativeInteger(body.stock)) {
      return res.status(400).json({ error: "stock должен быть целым числом не меньше 0" });
    }

    const product = database.updateStock(id, body.stock);
    if (!product) {
      return res.status(404).json({ error: "Товар не найден" });
    }
    return res.json(product);
  });

  // DELETE: DELETE /api/products/:id
  app.delete("/api/products/:id", (req, res) => {
    const id = parseProductId(req.params.id);
    if (id === null) {
      return res.status(400).json({ error: "Некорректный id товара" });
    }

    const deleted = database.delete(id);
    if (!deleted) {
      return res.status(404).json({ error: "Товар не найден" });
    }
    return res.json({ message: "Товар удалён", id });
  });

  
  app.get("/api/time", (req, res) => {
    try {
      const use12h = req.query.format === "12";
      res.json(getTimeData(use12h));
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  app.get("/api/status", (req, res) => {
    res.json({ status: "ok", uptime: Math.round(process.uptime()) });
  });

  app.use("/api", (req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use((req, res) => {
    res.status(404).type("text/plain; charset=utf-8").send("Страница не найдена");
  });

  app.use((error, req, res, next) => {
    console.error(error);
    if (res.headersSent) return next(error);

    if (error && error.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Некорректный JSON" });
    }
    if (error && error.type === "entity.too.large") {
      return res.status(413).json({ error: "Тело запроса слишком большое" });
    }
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
