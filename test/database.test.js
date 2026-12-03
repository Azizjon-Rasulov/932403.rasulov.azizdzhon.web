const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { StoreDatabase } = require("../database");

test("StoreDatabase: категории, товары, JOIN, фильтры и пагинация", async (t) => {
  const database = new StoreDatabase(":memory:", { seed: false });
  t.after(() => database.close());

  const category = database.createCategory("Туризм");
  const otherCategory = database.createCategory("Посуда");
  assert.equal(category.name, "Туризм");

  const first = database.createProduct({
    category_id: category.id,
    name: "Компас",
    price: 250.5,
    stock: 7,
    description: "Для походов"
  });
  database.createProduct({ category_id: otherCategory.id, name: "Термос", price: 500, stock: 4, description: "Для напитков" });
  database.createProduct({ category_id: category.id, name: "Фонарь", price: 90, stock: 0, description: "Компактный" });

  await t.test("связь товара с категорией возвращается через JOIN", () => {
    assert.equal(database.getProductById(first.id).category_name, "Туризм");
    assert.equal(database.getCategories().find((item) => item.id === category.id).product_count, 2);
  });

  await t.test("поиск и фильтрация по категории и цене", () => {
    const result = database.getProducts({ categoryId: category.id, minPrice: 100, maxPrice: 300, search: "ком", page: 1, perPage: 6 });
    assert.equal(result.total, 1);
    assert.equal(result.items[0].name, "Компас");
  });

  await t.test("пагинация возвращает общее число и страницу", () => {
    const result = database.getProducts({ page: 1, perPage: 2 });
    assert.equal(result.total, 3);
    assert.equal(result.items.length, 2);
    assert.equal(result.totalPages, 2);
  });

  await t.test("изменение товара и удаление", () => {
    const updated = database.updateProduct(first.id, { name: "Компас походный", stock: 10 });
    assert.equal(updated.name, "Компас походный");
    assert.equal(updated.stock, 10);
    assert.equal(database.deleteProduct(first.id), true);
    assert.equal(database.getProductById(first.id), null);
  });

  await t.test("нельзя удалить категорию, у которой есть товары", () => {
    assert.deepEqual(database.deleteCategory(otherCategory.id), { deleted: false, inUse: true });
  });
});

test("StoreDatabase: миграция старой схемы лабораторной №7 сохраняет товары", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "store-migration-"));
  const filePath = path.join(directory, "legacy.sqlite");
  const legacy = new DatabaseSync(filePath);
  legacy.exec(`
    CREATE TABLE products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      stock INTEGER NOT NULL
    );
    INSERT INTO products (name, price, stock) VALUES ('Старый товар', 100, 5);
  `);
  legacy.close();

  const database = new StoreDatabase(filePath, { seed: true });
  t.after(() => {
    database.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const products = database.getProducts({ page: 1, perPage: 10 }).items;
  assert.equal(products.length, 1);
  assert.equal(products[0].name, "Старый товар");
  assert.equal(products[0].category_name, "Разное");
  assert.equal(products[0].description, "");
});
