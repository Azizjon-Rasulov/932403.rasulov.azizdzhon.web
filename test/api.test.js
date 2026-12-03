const test = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../server");

async function startServer(app) {
  const server = app.listen(0);
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

test("API магазина: CRUD, категории, фильтры, поиск, пагинация и ошибки", async (t) => {
  const app = createApp({ databasePath: ":memory:", seed: false });
  const { server, baseUrl } = await startServer(app);
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    app.locals.closeDatabase();
  });

  const send = async (url, options = {}) => {
    const response = await fetch(`${baseUrl}${url}`, {
      ...options,
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
    });
    const body = await response.json();
    return { status: response.status, body };
  };

  let category;
  await t.test("создание и чтение категории", async () => {
    const created = await send("/api/categories", { method: "POST", body: JSON.stringify({ name: "Туризм" }) });
    assert.equal(created.status, 201);
    category = created.body;
    assert.equal((await send("/api/categories")).body.length, 1);
  });

  let product;
  await t.test("POST создаёт товар со связью на категорию", async () => {
    const result = await send("/api/products", {
      method: "POST",
      body: JSON.stringify({ category_id: category.id, name: "Палатка", price: 450, stock: 4, description: "Двухместная" })
    });
    assert.equal(result.status, 201);
    assert.equal(result.body.category_name, "Туризм");
    product = result.body;
  });

  await t.test("GET поддерживает фильтрацию, поиск и пагинацию", async () => {
    const result = await send("/api/products?categoryId=1&minPrice=100&maxPrice=500&search=пал&page=1&perPage=2");
    assert.equal(result.status, 200);
    assert.equal(result.body.total, 1);
    assert.equal(result.body.items[0].name, "Палатка");
    assert.equal(result.body.totalPages, 1);
    assert.equal((await send(`/api/products/${product.id}`)).body.description, "Двухместная");
  });

  await t.test("граничные значения 0 для цены и остатка разрешены", async () => {
    const result = await send("/api/products", {
      method: "POST",
      body: JSON.stringify({ category_id: category.id, name: "Товар с нулевыми значениями", price: 0, stock: 0 })
    });
    assert.equal(result.status, 201);
    assert.equal(result.body.price, 0);
    assert.equal(result.body.stock, 0);
    assert.equal((await send(`/api/products/${result.body.id}`, { method: "DELETE" })).status, 200);
  });

  await t.test("сервер отклоняет отрицательную цену, остаток и неверную категорию", async () => {
    const negativePrice = await send("/api/products", {
      method: "POST", body: JSON.stringify({ category_id: category.id, name: "Ошибка", price: -1, stock: 1 })
    });
    const negativeStock = await send("/api/products", {
      method: "POST", body: JSON.stringify({ category_id: category.id, name: "Ошибка", price: 1, stock: -1 })
    });
    const fractionalStock = await send("/api/products", {
      method: "POST", body: JSON.stringify({ category_id: category.id, name: "Ошибка", price: 1, stock: 1.5 })
    });
    const wrongCategory = await send("/api/products", {
      method: "POST", body: JSON.stringify({ category_id: 999, name: "Ошибка", price: 1, stock: 1 })
    });
    assert.equal(negativePrice.status, 400);
    assert.equal(negativeStock.status, 400);
    assert.equal(fractionalStock.status, 400);
    assert.equal(wrongCategory.status, 400);
  });

  await t.test("PATCH редактирует карточку товара", async () => {
    const result = await send(`/api/products/${product.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Палатка семейная", price: 700, stock: 6, description: "Обновлённое описание" })
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.name, "Палатка семейная");
    assert.equal(result.body.stock, 6);
  });

  await t.test("DELETE удаляет товар; неизвестная запись даёт 404", async () => {
    assert.equal((await send(`/api/products/${product.id}`, { method: "DELETE" })).status, 200);
    assert.equal((await send(`/api/products/${product.id}`)).status, 404);
  });

  await t.test("категория переименовывается и удаляется, если не используется", async () => {
    const renamed = await send(`/api/categories/${category.id}`, {
      method: "PATCH", body: JSON.stringify({ name: "Снаряжение" })
    });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.name, "Снаряжение");
    assert.equal((await send(`/api/categories/${category.id}`, { method: "DELETE" })).status, 200);
  });

  await t.test("неверный диапазон цены возвращает 400", async () => {
    assert.equal((await send("/api/products?minPrice=500&maxPrice=100")).status, 400);
  });
});
