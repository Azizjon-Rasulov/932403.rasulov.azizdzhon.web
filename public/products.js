(function () {
  "use strict";

  const API_URL = "/api/products";
  const tableBody = document.getElementById("productsTableBody");
  const statusElement = document.getElementById("productsStatus");
  const addForm = document.getElementById("addProductForm");
  const addStatus = document.getElementById("productFormStatus");
  const filterForm = document.getElementById("productFilterForm");
  const clearFilterButton = document.getElementById("clearProductFilterBtn");

  if (!tableBody || !statusElement || !addForm || !filterForm || !clearFilterButton) return;

  const formatter = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 2
  });

  function setStatus(element, message, type) {
    element.textContent = message;
    element.classList.toggle("error", type === "error");
    element.classList.toggle("success", type === "success");
  }

  async function request(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
      }
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `Ошибка сервера: ${response.status}`);
    }
    return data;
  }

  function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = String(value);
    return cell;
  }

  function renderProducts(products) {
    tableBody.replaceChildren();

    if (products.length === 0) {
      const row = document.createElement("tr");
      const cell = createCell("Товары не найдены.");
      cell.colSpan = 5;
      row.append(cell);
      tableBody.append(row);
      return;
    }

    for (const product of products) {
      const row = document.createElement("tr");
      row.append(
        createCell(product.id),
        createCell(product.name),
        createCell(`${formatter.format(product.price)} ₽`)
      );

      const stockCell = document.createElement("td");
      const stockEditor = document.createElement("div");
      stockEditor.className = "stock-editor";

      const stockInput = document.createElement("input");
      stockInput.className = "stock-input";
      stockInput.type = "number";
      stockInput.min = "0";
      stockInput.step = "1";
      stockInput.value = String(product.stock);
      stockInput.setAttribute("aria-label", `Количество товара «${product.name}»`);

      const updateButton = document.createElement("button");
      updateButton.type = "button";
      updateButton.className = "table-action-btn";
      updateButton.textContent = "Сохранить";
      updateButton.addEventListener("click", async () => {
        const stock = Number(stockInput.value);
        if (!Number.isSafeInteger(stock) || stock < 0) {
          setStatus(statusElement, "Количество должно быть целым числом не меньше 0.", "error");
          stockInput.focus();
          return;
        }

        updateButton.disabled = true;
        try {
          // В PATCH отправляется только поле stock — name и price не меняются.
          await request(`${API_URL}/${product.id}`, {
            method: "PATCH",
            body: JSON.stringify({ stock })
          });
          setStatus(statusElement, `Количество товара «${product.name}» обновлено.`, "success");
          await loadProducts();
        } catch (error) {
          setStatus(statusElement, error.message, "error");
        } finally {
          updateButton.disabled = false;
        }
      });

      stockEditor.append(stockInput, updateButton);
      stockCell.append(stockEditor);
      row.append(stockCell);

      const actionCell = document.createElement("td");
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "table-action-btn delete-product-btn";
      deleteButton.textContent = "Удалить";
      deleteButton.addEventListener("click", async () => {
        if (!window.confirm(`Удалить товар «${product.name}»?`)) return;

        deleteButton.disabled = true;
        try {
          await request(`${API_URL}/${product.id}`, { method: "DELETE" });
          setStatus(statusElement, `Товар «${product.name}» удалён.`, "success");
          await loadProducts();
        } catch (error) {
          setStatus(statusElement, error.message, "error");
        } finally {
          deleteButton.disabled = false;
        }
      });
      actionCell.append(deleteButton);
      row.append(actionCell);
      tableBody.append(row);
    }
  }

  function buildFilterUrl() {
    const params = new URLSearchParams();
    const minPrice = document.getElementById("minPrice").value.trim();
    const maxPrice = document.getElementById("maxPrice").value.trim();

    if (minPrice !== "") params.set("minPrice", minPrice);
    if (maxPrice !== "") params.set("maxPrice", maxPrice);

    const query = params.toString();
    return query ? `${API_URL}?${query}` : API_URL;
  }

  async function loadProducts() {
    setStatus(statusElement, "Загрузка каталога...", "");
    try {
      const products = await request(buildFilterUrl());
      renderProducts(products);
      setStatus(statusElement, `Найдено товаров: ${products.length}.`, "success");
    } catch (error) {
      renderProducts([]);
      setStatus(statusElement, error.message, "error");
    }
  }

  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = document.getElementById("productName").value.trim();
    const price = Number(document.getElementById("productPrice").value);
    const stock = Number(document.getElementById("productStock").value);

    if (!name) {
      setStatus(addStatus, "Введите название товара.", "error");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setStatus(addStatus, "Цена должна быть числом не меньше 0.", "error");
      return;
    }
    if (!Number.isSafeInteger(stock) || stock < 0) {
      setStatus(addStatus, "Количество должно быть целым числом не меньше 0.", "error");
      return;
    }

    const submitButton = addForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const created = await request(API_URL, {
        method: "POST",
        body: JSON.stringify({ name, price, stock })
      });
      addForm.reset();
      setStatus(addStatus, `Товар «${created.name}» добавлен.`, "success");
      await loadProducts();
    } catch (error) {
      setStatus(addStatus, error.message, "error");
    } finally {
      submitButton.disabled = false;
    }
  });

  filterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const minInput = document.getElementById("minPrice").value.trim();
    const maxInput = document.getElementById("maxPrice").value.trim();

    if (minInput !== "" && (!Number.isFinite(Number(minInput)) || Number(minInput) < 0)) {
      setStatus(statusElement, "Минимальная цена должна быть числом не меньше 0.", "error");
      return;
    }
    if (maxInput !== "" && (!Number.isFinite(Number(maxInput)) || Number(maxInput) < 0)) {
      setStatus(statusElement, "Максимальная цена должна быть числом не меньше 0.", "error");
      return;
    }
    if (minInput !== "" && maxInput !== "" && Number(minInput) > Number(maxInput)) {
      setStatus(statusElement, "Минимальная цена не может быть больше максимальной.", "error");
      return;
    }

    await loadProducts();
  });

  clearFilterButton.addEventListener("click", async () => {
    filterForm.reset();
    await loadProducts();
  });

  loadProducts();
})();
