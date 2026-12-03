const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const DEFAULT_CATEGORIES = ["Туризм", "Посуда", "Навигация", "Освещение", "Разное"];

/** Доступ к данным магазина. SQL-параметры передаются отдельно от текста запросов. */
class StoreDatabase {
  constructor(databasePath, options = {}) {
    const { seed = true } = options;
    if (!databasePath) throw new TypeError("Не указан путь к SQLite-базе данных");

    if (databasePath !== ":memory:") {
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    }

    this.db = new DatabaseSync(databasePath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    // SQLite NOCASE не учитывает кириллицу; функция делает поиск без учёта регистра для русского текста.
    this.db.function("unicode_lower", (value) => String(value).toLocaleLowerCase("ru-RU"));
    this.initialize({ seed });
  }

  initialize({ seed }) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0)
      );
    `);

    const productsExisted = Boolean(
      this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get("products")
    );

    if (!productsExisted) {
      this.db.exec(`
        CREATE TABLE products (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category_id INTEGER NOT NULL,
          name TEXT NOT NULL CHECK (length(trim(name)) > 0),
          price REAL NOT NULL CHECK (price >= 0),
          stock INTEGER NOT NULL CHECK (stock >= 0),
          description TEXT NOT NULL DEFAULT '',
          FOREIGN KEY (category_id) REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT
        );
      `);
    }

    // Миграция базы из лабораторной №7: сохраняем имеющиеся товары и расширяем их поля.
    const columns = this.db.prepare("PRAGMA table_info(products)").all();
    const columnNames = new Set(columns.map((column) => column.name));
    if (!columnNames.has("category_id")) {
      this.db.exec("ALTER TABLE products ADD COLUMN category_id INTEGER REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT;");
    }
    if (!columnNames.has("description")) {
      this.db.exec("ALTER TABLE products ADD COLUMN description TEXT NOT NULL DEFAULT '';");
    }

    if (seed) this.seedCategories();

    const defaultCategory = this.db.prepare("SELECT id FROM categories WHERE name = ?").get("Разное");
    if (defaultCategory) {
      this.db.prepare("UPDATE products SET category_id = ? WHERE category_id IS NULL").run(defaultCategory.id);
    }

    // Индексы ускоряют фильтрацию по категории и цене.
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
      CREATE INDEX IF NOT EXISTS idx_products_price ON products(price);
    `);

    if (seed && !productsExisted) this.seedProducts();
  }

  seedCategories() {
    const insert = this.db.prepare("INSERT OR IGNORE INTO categories (name) VALUES (?)");
    for (const name of DEFAULT_CATEGORIES) insert.run(name);
  }

  seedProducts() {
    const categoryId = (name) => this.db.prepare("SELECT id FROM categories WHERE name = ?").get(name).id;
    const insert = this.db.prepare(`
      INSERT INTO products (category_id, name, price, stock, description)
      VALUES (?, ?, ?, ?, ?)
    `);
    const examples = [
      ["Туризм", "Рюкзак туристический", 3490, 12, "Вместительный рюкзак для походов и поездок."],
      ["Посуда", "Термос", 1290, 25, "Термос для горячих и холодных напитков."],
      ["Навигация", "Компас", 790, 18, "Компактный компас для ориентирования на местности."],
      ["Освещение", "Фонарь", 590, 30, "Небольшой фонарь для кемпинга и прогулок."],
      ["Туризм", "Палатка двухместная", 5490, 7, "Лёгкая палатка для двух человек."]
    ];
    for (const [category, name, price, stock, description] of examples) {
      insert.run(categoryId(category), name, price, stock, description);
    }
  }

  // Категории
  getCategories() {
    return this.db.prepare(`
      SELECT c.id, c.name, COUNT(p.id) AS product_count
      FROM categories c
      LEFT JOIN products p ON p.category_id = c.id
      GROUP BY c.id, c.name
      ORDER BY c.name COLLATE NOCASE
    `).all().map((row) => ({
      id: Number(row.id),
      name: row.name,
      product_count: Number(row.product_count)
    }));
  }

  getCategoryById(id) {
    const row = this.db.prepare("SELECT id, name FROM categories WHERE id = ?").get(id);
    return row ? { id: Number(row.id), name: row.name } : null;
  }

  createCategory(name) {
    const result = this.db.prepare("INSERT INTO categories (name) VALUES (?)").run(name);
    return this.getCategoryById(Number(result.lastInsertRowid));
  }

  updateCategory(id, name) {
    const result = this.db.prepare("UPDATE categories SET name = ? WHERE id = ?").run(name, id);
    return Number(result.changes) ? this.getCategoryById(id) : null;
  }

  deleteCategory(id) {
    const count = this.db.prepare("SELECT COUNT(*) AS count FROM products WHERE category_id = ?").get(id);
    if (Number(count.count) > 0) return { deleted: false, inUse: true };
    const result = this.db.prepare("DELETE FROM categories WHERE id = ?").run(id);
    return { deleted: Number(result.changes) > 0, inUse: false };
  }

  // Товары с JOIN и параметризованной фильтрацией + пагинация.
  getProducts(filters = {}) {
    const { categoryId, minPrice, maxPrice, search, page = 1, perPage = 6 } = filters;
    const conditions = [];
    const parameters = [];

    if (categoryId !== undefined) {
      conditions.push("p.category_id = ?");
      parameters.push(categoryId);
    }
    if (minPrice !== undefined) {
      conditions.push("p.price >= ?");
      parameters.push(minPrice);
    }
    if (maxPrice !== undefined) {
      conditions.push("p.price <= ?");
      parameters.push(maxPrice);
    }
    if (search) {
      conditions.push("unicode_lower(p.name) LIKE unicode_lower(?) ESCAPE '\\'");
      const escaped = search.replace(/[\\%_]/g, "\\$&");
      parameters.push(`%${escaped}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS total FROM products p ${where}`).get(...parameters).total);
    const offset = (page - 1) * perPage;
    const items = this.db.prepare(`
      SELECT p.id, p.category_id, c.name AS category_name,
             p.name, p.price, p.stock, p.description
      FROM products p
      INNER JOIN categories c ON c.id = p.category_id
      ${where}
      ORDER BY p.id DESC
      LIMIT ? OFFSET ?
    `).all(...parameters, perPage, offset).map((row) => this.toProduct(row));

    return { items, total, page, perPage, totalPages: Math.ceil(total / perPage) };
  }

  getProductById(id) {
    const row = this.db.prepare(`
      SELECT p.id, p.category_id, c.name AS category_name,
             p.name, p.price, p.stock, p.description
      FROM products p
      INNER JOIN categories c ON c.id = p.category_id
      WHERE p.id = ?
    `).get(id);
    return row ? this.toProduct(row) : null;
  }

  createProduct({ category_id, name, price, stock, description = "" }) {
    const result = this.db.prepare(`
      INSERT INTO products (category_id, name, price, stock, description)
      VALUES (?, ?, ?, ?, ?)
    `).run(category_id, name, price, stock, description);
    return this.getProductById(Number(result.lastInsertRowid));
  }

  updateProduct(id, fields) {
    const allowed = ["category_id", "name", "price", "stock", "description"];
    const keys = allowed.filter((key) => Object.hasOwn(fields, key));
    if (keys.length === 0) return this.getProductById(id);
    const setClause = keys.map((key) => `${key} = ?`).join(", ");
    const values = keys.map((key) => fields[key]);
    const result = this.db.prepare(`UPDATE products SET ${setClause} WHERE id = ?`).run(...values, id);
    return Number(result.changes) ? this.getProductById(id) : null;
  }

  deleteProduct(id) {
    const result = this.db.prepare("DELETE FROM products WHERE id = ?").run(id);
    return Number(result.changes) > 0;
  }

  toProduct(row) {
    return {
      id: Number(row.id),
      category_id: Number(row.category_id),
      category_name: row.category_name,
      name: row.name,
      price: Number(row.price),
      stock: Number(row.stock),
      description: row.description || ""
    };
  }

  close() {
    this.db.close();
  }
}

module.exports = { StoreDatabase, DEFAULT_CATEGORIES };
