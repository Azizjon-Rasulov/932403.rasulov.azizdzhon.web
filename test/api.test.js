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
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`
  };
}

test("Express API: products CRUD, validation and price filter", async (t) => {
  const app = createApp({ databasePath: ":memory:", seed: false });
  const { server, baseUrl } = await startServer(app);

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    app.locals.closeDatabase();
  });

  const send = async (path, options = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
      }
    });
    const body = await response.json();
    return { status: response.status, body };
  };

  await t.test("GET возвращает массив", async () => {
    const result = await send("/api/products");
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, []);
  });

  let productId;
  await t.test("POST создаёт товар", async () => {
    const result = await send("/api/products", {
      method: "POST",
      body: JSON.stringify({ name: "Палатка", price: 450, stock: 4 })
    });
    assert.equal(result.status, 201);
    assert.equal(result.body.name, "Палатка");
    assert.equal(result.body.price, 450);
    productId = result.body.id;
  });

  await t.test("GET фильтрует price через диапазон", async () => {
    const result = await send("/api/products?minPrice=100&maxPrice=500");
    assert.equal(result.status, 200);
    assert.equal(result.body.length, 1);
    assert.equal(result.body[0].id, productId);
  });

  await t.test("POST отклоняет отрицательную цену", async () => {
    const result = await send("/api/products", {
      method: "POST",
      body: JSON.stringify({ name: "Ошибка", price: -1, stock: 2 })
    });
    assert.equal(result.status, 400);
  });

  await t.test("PATCH меняет stock, но запрещает name и price", async () => {
    const result = await send(`/api/products/${productId}`, {
      method: "PATCH",
      body: JSON.stringify({ stock: 9 })
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.stock, 9);
    assert.equal(result.body.name, "Палатка");

    const forbidden = await send(`/api/products/${productId}`, {
      method: "PATCH",
      body: JSON.stringify({ name: "Другое название", stock: 2 })
    });
    assert.equal(forbidden.status, 400);
  });

  await t.test("PATCH и DELETE возвращают 404 для отсутствующего товара", async () => {
    const patch = await send("/api/products/999", {
      method: "PATCH",
      body: JSON.stringify({ stock: 1 })
    });
    const remove = await send("/api/products/999", { method: "DELETE" });
    assert.equal(patch.status, 404);
    assert.equal(remove.status, 404);
  });

  await t.test("DELETE удаляет существующий товар", async () => {
    const result = await send(`/api/products/${productId}`, { method: "DELETE" });
    assert.equal(result.status, 200);
    assert.equal(result.body.id, productId);
    assert.deepEqual((await send("/api/products")).body, []);
  });
});
