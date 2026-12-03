const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

/**
 * Класс отвечает только за работу с таблицей products.
 * Все значения в SQL передаются через параметры подготовленных запросов.
 */
class ProductsDatabase {
  constructor(databasePath, options = {}) {
    const { seed = true } = options;

    if (!databasePath) {
      throw new TypeError("Не указан путь к SQLite-базе данных");
    }

    if (databasePath !== ":memory:") {
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    }

    this.db = new DatabaseSync(databasePath);
    this.db.exec("PRAGMA foreign_keys = ON;");

    const productsTableExisted = Boolean(
      this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get("products")
    );

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        price REAL NOT NULL CHECK (price >= 0),
        stock INTEGER NOT NULL CHECK (stock >= 0)
      );
    `);

    
    if (seed && !productsTableExisted) {
      this.seedIfEmpty();
    }
  }

  
  seedIfEmpty() {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM products").get();
    if (Number(row.count) > 0) return;

    const insert = this.db.prepare(
      "INSERT INTO products (name, price, stock) VALUES (?, ?, ?)"
    );

    const examples = [
      ["Рюкзак туристический", 3490, 12],
      ["Термос", 1290, 25],
      ["Компас", 790, 18],
      ["Фонарь", 590, 30]
    ];

    for (const product of examples) {
      insert.run(...product);
    }
  }

  
  getAll(filters = {}) {
    const { minPrice, maxPrice } = filters;
    let sql = "SELECT id, name, price, stock FROM products";
    let parameters = [];

    if (minPrice !== undefined && maxPrice !== undefined) {
      sql += " WHERE price BETWEEN ? AND ?";
      parameters = [minPrice, maxPrice];
    } else if (minPrice !== undefined) {
      sql += " WHERE price >= ?";
      parameters = [minPrice];
    } else if (maxPrice !== undefined) {
      sql += " WHERE price <= ?";
      parameters = [maxPrice];
    }

    sql += " ORDER BY id ASC";
    return this.db.prepare(sql).all(...parameters).map((row) => this.toProduct(row));
  }

  
  getById(id) {
    const row = this.db
      .prepare("SELECT id, name, price, stock FROM products WHERE id = ?")
      .get(id);
    return row ? this.toProduct(row) : null;
  }

  /** CREATE: добавляет товар и возвращает созданную запись. */
  create({ name, price, stock }) {
    const result = this.db
      .prepare("INSERT INTO products (name, price, stock) VALUES (?, ?, ?)")
      .run(name, price, stock);
    return this.getById(Number(result.lastInsertRowid));
  }

  /** UPDATE: изменяет только количество товара (stock). */
  updateStock(id, stock) {
    const result = this.db
      .prepare("UPDATE products SET stock = ? WHERE id = ?")
      .run(stock, id);

    if (Number(result.changes) === 0) return null;
    return this.getById(id);
  }

  /** DELETE: удаляет товар. Возвращает true, если запись существовала. */
  delete(id) {
    const result = this.db.prepare("DELETE FROM products WHERE id = ?").run(id);
    return Number(result.changes) > 0;
  }

  toProduct(row) {
    return {
      id: Number(row.id),
      name: row.name,
      price: Number(row.price),
      stock: Number(row.stock)
    };
  }

  close() {
    this.db.close();
  }
}

module.exports = { ProductsDatabase };
