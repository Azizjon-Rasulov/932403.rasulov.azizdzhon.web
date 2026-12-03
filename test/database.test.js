const test = require("node:test");
const assert = require("node:assert/strict");
const { ProductsDatabase } = require("../database");

test("ProductsDatabase: CRUD и фильтрация", async (t) => {
  const database = new ProductsDatabase(":memory:", { seed: false });
  t.after(() => database.close());

  await t.test("изначально таблица пустая", () => {
    assert.deepEqual(database.getAll(), []);
  });

  let created;
  await t.test("создание и чтение товара", () => {
    created = database.create({ name: "Компас", price: 250.5, stock: 7 });
    assert.equal(created.id, 1);
    assert.deepEqual(created, {
      id: 1,
      name: "Компас",
      price: 250.5,
      stock: 7
    });
    assert.deepEqual(database.getAll(), [created]);
    assert.deepEqual(database.getById(created.id), created);
  });

  await t.test("фильтрация по диапазону цены", () => {
    database.create({ name: "Фонарь", price: 90, stock: 3 });
    database.create({ name: "Рюкзак", price: 500, stock: 2 });
    assert.deepEqual(database.getAll({ minPrice: 100, maxPrice: 300 }), [created]);
  });

  await t.test("изменение только stock", () => {
    const updated = database.updateStock(created.id, 15);
    assert.deepEqual(updated, {
      id: created.id,
      name: "Компас",
      price: 250.5,
      stock: 15
    });
  });

  await t.test("удаление товара", () => {
    assert.equal(database.delete(created.id), true);
    assert.equal(database.getById(created.id), null);
    assert.equal(database.delete(created.id), false);
  });
});
