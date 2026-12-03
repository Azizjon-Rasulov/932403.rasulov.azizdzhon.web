(function () {
  "use strict";

  const API_PRODUCTS = "/api/products";
  const API_CATEGORIES = "/api/categories";
  const productGrid = document.getElementById("productGrid");
  const statusElement = document.getElementById("storeStatus");
  const filterForm = document.getElementById("storeFilterForm");
  const addForm = document.getElementById("addStoreProductForm");
  const addStatus = document.getElementById("addStoreProductStatus");
  const categoryForm = document.getElementById("addCategoryForm");
  const categoryStatus = document.getElementById("categoryFormStatus");
  const pagination = document.getElementById("productPagination");
  const productDialog = document.getElementById("productDialog");
  const productDialogContent = document.getElementById("productDialogContent");
  const cartDialog = document.getElementById("cartDialog");
  const cartDialogContent = document.getElementById("cartDialogContent");

  if (!productGrid || !statusElement || !filterForm || !addForm || !productDialog || !cartDialog) return;

  const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2 });
  let editFieldCounter = 0;

  const state = {
    categories: [],
    page: 1,
    perPage: 6,
    totalPages: 0,
    products: [],
    cart: new Map()
  };

  function setStatus(element, message, type = "") {
    if (!element) return;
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
    if (!response.ok) throw new Error(data.error || `Ошибка сервера: ${response.status}`);
    return data;
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = String(text);
    return element;
  }

  function makeButton(text, className, onClick, disabled = false) {
    const button = makeElement("button", className, text);
    button.type = "button";
    button.disabled = disabled;
    button.addEventListener("click", onClick);
    return button;
  }

  function populateCategorySelect(select, includeAll = false, selectedValue = "") {
    if (!select) return;
    select.replaceChildren();
    if (includeAll) {
      const all = makeElement("option", "", "Все категории");
      all.value = "";
      select.append(all);
    }
    for (const category of state.categories) {
      const option = makeElement("option", "", category.name);
      option.value = String(category.id);
      select.append(option);
    }
    if (selectedValue && [...select.options].some((option) => option.value === String(selectedValue))) {
      select.value = String(selectedValue);
    }
  }

  async function loadCategories() {
    const selectedFilter = document.getElementById("storeCategory")?.value || "";
    const selectedAdd = document.getElementById("newProductCategory")?.value || "";
    state.categories = await request(API_CATEGORIES);
    populateCategorySelect(document.getElementById("storeCategory"), true, selectedFilter);
    populateCategorySelect(document.getElementById("newProductCategory"), false, selectedAdd);
    renderCategoryAdmin();
  }

  function getFilters() {
    return {
      search: document.getElementById("storeSearch").value.trim(),
      categoryId: document.getElementById("storeCategory").value,
      minPrice: document.getElementById("storeMinPrice").value.trim(),
      maxPrice: document.getElementById("storeMaxPrice").value.trim()
    };
  }

  function buildProductsUrl() {
    const filters = getFilters();
    const params = new URLSearchParams({ page: String(state.page), perPage: String(state.perPage) });
    if (filters.search) params.set("search", filters.search);
    if (filters.categoryId) params.set("categoryId", filters.categoryId);
    if (filters.minPrice !== "") params.set("minPrice", filters.minPrice);
    if (filters.maxPrice !== "") params.set("maxPrice", filters.maxPrice);
    return `${API_PRODUCTS}?${params.toString()}`;
  }

  function categorySymbol(categoryName) {
    const symbols = {
      "Туризм": "🎒",
      "Посуда": "☕",
      "Навигация": "🧭",
      "Освещение": "🔦",
      "Разное": "🧰"
    };
    return symbols[categoryName] || "🏷️";
  }

  function renderProducts(products) {
    productGrid.replaceChildren();
    if (products.length === 0) {
      productGrid.append(makeElement("p", "empty-products", "По выбранным условиям товары не найдены. Попробуйте изменить фильтры."));
      return;
    }

    for (const product of products) {
      const card = makeElement("article", "product-card");
      const top = makeElement("div", "product-card-top");
      top.append(
        makeElement("span", "product-symbol", categorySymbol(product.category_name)),
        makeElement("span", "product-category", product.category_name)
      );
      const title = makeElement("h3", "", product.name);
      const description = makeElement("p", "product-card-description", product.description || "Описание пока не добавлено.");
      const bottom = makeElement("div", "product-card-bottom");
      bottom.append(makeElement("span", "product-price", currency.format(product.price)));
      const stock = makeElement("span", `product-stock${product.stock === 0 ? " out-of-stock" : ""}`,
        product.stock === 0 ? "Нет в наличии" : `На складе: ${product.stock}`);
      bottom.append(stock);

      const actions = makeElement("div", "product-card-actions");
      actions.append(makeButton("Подробнее", "", () => openProductDetails(product)));
      actions.append(makeButton("В корзину", "add-cart-btn", () => addToCart(product), product.stock === 0));

      card.append(top, title, description, bottom, actions);
      productGrid.append(card);
    }
  }

  function renderPagination() {
    pagination.replaceChildren();
    if (state.totalPages <= 1) return;

    pagination.append(makeButton("←", "", () => changePage(state.page - 1), state.page <= 1));
    const start = Math.max(1, state.page - 2);
    const end = Math.min(state.totalPages, start + 4);
    for (let page = start; page <= end; page += 1) {
      const button = makeButton(String(page), "", () => changePage(page));
      if (page === state.page) button.setAttribute("aria-current", "page");
      pagination.append(button);
    }
    pagination.append(makeButton("→", "", () => changePage(state.page + 1), state.page >= state.totalPages));
  }

  async function loadProducts() {
    setStatus(statusElement, "Загрузка каталога...");
    try {
      const result = await request(buildProductsUrl());
      state.products = result.items;
      state.totalPages = result.totalPages;
      if (state.totalPages > 0 && state.page > state.totalPages) {
        state.page = state.totalPages;
        return loadProducts();
      }
      renderProducts(state.products);
      renderPagination();
      const from = result.total === 0 ? 0 : (state.page - 1) * state.perPage + 1;
      const to = Math.min(state.page * state.perPage, result.total);
      setStatus(statusElement, `Показаны ${from}–${to} из ${result.total} товаров.`);
    } catch (error) {
      renderProducts([]);
      renderPagination();
      setStatus(statusElement, error.message, "error");
    }
  }

  async function changePage(page) {
    if (page < 1 || (state.totalPages && page > state.totalPages)) return;
    state.page = page;
    await loadProducts();
    document.getElementById("products-title").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function appendDefinition(list, label, value) {
    const wrapper = makeElement("div");
    wrapper.append(makeElement("dt", "", label), makeElement("dd", "", value));
    list.append(wrapper);
  }

  function openProductDetails(product) {
    document.getElementById("productDialogTitle").textContent = product.name;
    productDialogContent.replaceChildren();
    productDialogContent.append(makeElement("p", "product-detail-category", product.category_name));
    productDialogContent.append(makeElement("p", "product-detail-description", product.description || "Описание пока не добавлено."));

    const meta = makeElement("dl", "product-detail-meta");
    appendDefinition(meta, "Цена", currency.format(product.price));
    appendDefinition(meta, "Остаток на складе", String(product.stock));
    appendDefinition(meta, "Артикул", `#${product.id}`);
    productDialogContent.append(meta);

    const actions = makeElement("div", "product-edit-actions");
    actions.append(makeButton("Редактировать", "primary-action", () => renderProductEditor(product)));
    actions.append(makeButton("Удалить товар", "danger-action", () => deleteProduct(product)));
    productDialogContent.append(actions);
    if (!productDialog.open) productDialog.showModal();
  }

  function createLabeledField(labelText, input, parent) {
    const wrapper = makeElement("div", "field");
    const label = makeElement("label", "", labelText);
    const id = `store-edit-field-${++editFieldCounter}`;
    input.id = id;
    label.htmlFor = id;
    wrapper.append(label, input);
    parent.append(wrapper);
  }

  function renderProductEditor(product) {
    productDialogContent.replaceChildren();
    const form = makeElement("form", "product-edit-form");
    form.noValidate = true;

    const name = makeElement("input");
    name.type = "text";
    name.maxLength = 150;
    name.required = true;
    name.value = product.name;
    createLabeledField("Название товара", name, form);

    const category = makeElement("select");
    for (const item of state.categories) {
      const option = makeElement("option", "", item.name);
      option.value = String(item.id);
      category.append(option);
    }
    category.value = String(product.category_id);
    createLabeledField("Категория", category, form);

    const price = makeElement("input");
    price.type = "number";
    price.min = "0";
    price.step = "0.01";
    price.value = String(product.price);
    createLabeledField("Цена, ₽", price, form);

    const stock = makeElement("input");
    stock.type = "number";
    stock.min = "0";
    stock.step = "1";
    stock.value = String(product.stock);
    createLabeledField("Количество на складе", stock, form);

    const description = makeElement("textarea");
    description.rows = 4;
    description.maxLength = 2000;
    description.value = product.description || "";
    createLabeledField("Описание", description, form);

    const feedback = makeElement("p", "form-status");
    feedback.setAttribute("role", "status");
    const actions = makeElement("div", "product-edit-actions");
    const save = makeElement("button", "primary-action", "Сохранить изменения");
    save.type = "submit";
    const cancel = makeButton("Отмена", "", () => openProductDetails(product));
    actions.append(save, cancel);
    form.append(actions, feedback);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const priceValue = Number(price.value);
      const stockValue = Number(stock.value);
      if (!name.value.trim()) return setStatus(feedback, "Введите название товара.", "error");
      if (price.value.trim() === "" || !Number.isFinite(priceValue) || priceValue < 0) return setStatus(feedback, "Укажите цену не меньше 0.", "error");
      if (stock.value.trim() === "" || !Number.isSafeInteger(stockValue) || stockValue < 0) return setStatus(feedback, "Остаток должен быть целым числом не меньше 0.", "error");

      save.disabled = true;
      try {
        const updated = await request(`${API_PRODUCTS}/${product.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: name.value.trim(),
            category_id: Number(category.value),
            price: priceValue,
            stock: stockValue,
            description: description.value.trim()
          })
        });
        productDialog.close();
        setStatus(statusElement, `Товар «${updated.name}» обновлён.`, "success");
        await loadCategories();
        await loadProducts();
      } catch (error) {
        setStatus(feedback, error.message, "error");
      } finally {
        save.disabled = false;
      }
    });

    productDialogContent.append(form);
  }

  async function deleteProduct(product) {
    if (!window.confirm(`Удалить товар «${product.name}»?`)) return;
    try {
      await request(`${API_PRODUCTS}/${product.id}`, { method: "DELETE" });
      productDialog.close();
      removeFromCart(product.id);
      setStatus(statusElement, `Товар «${product.name}» удалён.`, "success");
      await loadCategories();
      await loadProducts();
    } catch (error) {
      setStatus(statusElement, error.message, "error");
    }
  }

  function updateCartCount() {
    let total = 0;
    for (const item of state.cart.values()) total += item.quantity;
    document.getElementById("cartCount").textContent = String(total);
  }

  function addToCart(product) {
    const existing = state.cart.get(product.id);
    const quantity = existing ? existing.quantity : 0;
    if (quantity >= product.stock) {
      setStatus(statusElement, "Нельзя добавить больше товара, чем есть на складе.", "error");
      return;
    }
    state.cart.set(product.id, { product, quantity: quantity + 1 });
    updateCartCount();
    setStatus(statusElement, `«${product.name}» добавлен в корзину (демо).`, "success");
  }

  function removeFromCart(productId) {
    state.cart.delete(productId);
    updateCartCount();
  }

  function renderCart() {
    cartDialogContent.replaceChildren();
    if (state.cart.size === 0) {
      cartDialogContent.append(makeElement("p", "empty-products", "Корзина пока пуста."));
      return;
    }

    const list = makeElement("ul", "cart-list");
    let total = 0;
    for (const [id, item] of state.cart) {
      const row = makeElement("li", "cart-item");
      const info = makeElement("div");
      info.append(makeElement("strong", "", item.product.name));
      info.append(makeElement("p", "", `${item.quantity} × ${currency.format(item.product.price)}`));
      const remove = makeButton("Убрать", "", () => {
        removeFromCart(id);
        renderCart();
      });
      row.append(info, remove);
      list.append(row);
      total += item.quantity * item.product.price;
    }
    cartDialogContent.append(list);
    const summary = makeElement("div", "cart-summary");
    summary.append(makeElement("span", "", "Итого (демо)"), makeElement("strong", "", currency.format(total)));
    cartDialogContent.append(summary);

    const actions = makeElement("div", "cart-actions");
    actions.append(makeButton("Очистить корзину", "secondary-btn", () => {
      state.cart.clear();
      updateCartCount();
      renderCart();
    }));
    actions.append(makeButton("Оформить заказ (демо)", "tool-btn", () => {
      state.cart.clear();
      updateCartCount();
      renderCart();
      setStatus(statusElement, "Демонстрационный заказ оформлен. Реальная оплата не выполняется.", "success");
    }));
    cartDialogContent.append(actions);
  }

  function renderCategoryAdmin() {
    const list = document.getElementById("categoryAdminList");
    if (!list) return;
    list.replaceChildren();
    list.append(makeElement("h4", "category-list-title", "Существующие категории"));
    const rows = makeElement("ul", "category-admin-list-items");
    for (const category of state.categories) {
      const row = makeElement("li", "category-admin-row");
      row.append(makeElement("span", "", `${category.name} (${category.product_count})`));
      const actions = makeElement("div", "category-admin-actions");
      actions.append(makeButton("Переименовать", "", async () => {
        const nextName = window.prompt("Новое название категории:", category.name);
        if (nextName === null) return;
        if (!nextName.trim()) return setStatus(categoryStatus, "Название не должно быть пустым.", "error");
        try {
          await request(`${API_CATEGORIES}/${category.id}`, {
            method: "PATCH",
            body: JSON.stringify({ name: nextName.trim() })
          });
          await loadCategories();
          await loadProducts();
          setStatus(categoryStatus, "Категория переименована.", "success");
        } catch (error) {
          setStatus(categoryStatus, error.message, "error");
        }
      }));
      actions.append(makeButton("Удалить", "category-delete-btn", async () => {
        if (!window.confirm(`Удалить категорию «${category.name}»?`)) return;
        try {
          await request(`${API_CATEGORIES}/${category.id}`, { method: "DELETE" });
          await loadCategories();
          await loadProducts();
          setStatus(categoryStatus, "Категория удалена.", "success");
        } catch (error) {
          setStatus(categoryStatus, error.message, "error");
        }
      }));
      row.append(actions);
      rows.append(row);
    }
    list.append(rows);
  }

  filterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const filters = getFilters();
    if (filters.minPrice !== "" && (!Number.isFinite(Number(filters.minPrice)) || Number(filters.minPrice) < 0)) {
      return setStatus(statusElement, "Минимальная цена должна быть неотрицательным числом.", "error");
    }
    if (filters.maxPrice !== "" && (!Number.isFinite(Number(filters.maxPrice)) || Number(filters.maxPrice) < 0)) {
      return setStatus(statusElement, "Максимальная цена должна быть неотрицательным числом.", "error");
    }
    if (filters.minPrice !== "" && filters.maxPrice !== "" && Number(filters.minPrice) > Number(filters.maxPrice)) {
      return setStatus(statusElement, "Минимальная цена не может быть больше максимальной.", "error");
    }
    state.page = 1;
    await loadProducts();
  });

  document.getElementById("resetStoreFilters").addEventListener("click", async () => {
    filterForm.reset();
    state.page = 1;
    await loadProducts();
  });

  document.getElementById("perPageSelect").addEventListener("change", async (event) => {
    state.perPage = Number(event.target.value);
    state.page = 1;
    await loadProducts();
  });

  addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = document.getElementById("newProductName").value.trim();
    const category_id = Number(document.getElementById("newProductCategory").value);
    const priceInput = document.getElementById("newProductPrice");
    const stockInput = document.getElementById("newProductStock");
    const price = Number(priceInput.value);
    const stock = Number(stockInput.value);
    const description = document.getElementById("newProductDescription").value.trim();
    if (!name) return setStatus(addStatus, "Введите название товара.", "error");
    if (!Number.isSafeInteger(category_id) || category_id <= 0) return setStatus(addStatus, "Выберите категорию.", "error");
    if (priceInput.value.trim() === "" || !Number.isFinite(price) || price < 0) return setStatus(addStatus, "Введите цену не меньше 0.", "error");
    if (stockInput.value.trim() === "" || !Number.isSafeInteger(stock) || stock < 0) return setStatus(addStatus, "Остаток должен быть целым числом не меньше 0.", "error");

    const submit = addForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const created = await request(API_PRODUCTS, {
        method: "POST",
        body: JSON.stringify({ category_id, name, price, stock, description })
      });
      addForm.reset();
      setStatus(addStatus, `Товар «${created.name}» добавлен.`, "success");
      state.page = 1;
      await loadCategories();
      await loadProducts();
    } catch (error) {
      setStatus(addStatus, error.message, "error");
    } finally {
      submit.disabled = false;
    }
  });

  categoryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = document.getElementById("newCategoryName").value.trim();
    if (!name) return setStatus(categoryStatus, "Введите название категории.", "error");
    try {
      await request(API_CATEGORIES, { method: "POST", body: JSON.stringify({ name }) });
      categoryForm.reset();
      await loadCategories();
      setStatus(categoryStatus, "Категория добавлена.", "success");
    } catch (error) {
      setStatus(categoryStatus, error.message, "error");
    }
  });

  document.getElementById("openCartBtn").addEventListener("click", () => {
    renderCart();
    cartDialog.showModal();
  });

  document.addEventListener("click", (event) => {
    const closeButton = event.target.closest("[data-close-dialog]");
    if (!closeButton) return;
    const dialog = document.getElementById(closeButton.dataset.closeDialog);
    if (dialog?.open) dialog.close();
  });

  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  (async function initializeStore() {
    try {
      await loadCategories();
      await loadProducts();
    } catch (error) {
      setStatus(statusElement, error.message, "error");
    }
  })();
})();
