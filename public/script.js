(function () {
  "use strict";

  const button = document.getElementById("toggleThemeBtn");
  if (!button) return;

  function setTheme(isDark) {
    document.body.classList.toggle("dark", isDark);
    button.setAttribute("aria-pressed", String(isDark));
    button.textContent = isDark ? "Светлая тема" : "Тёмная тема";
    try {
      localStorage.setItem("traveler-theme", isDark ? "dark" : "light");
    } catch (error) {
      // Сайт продолжает работать, даже если браузер запрещает localStorage.
    }
  }

  let savedTheme = "light";
  try {
    savedTheme = localStorage.getItem("traveler-theme") || "light";
  } catch (error) {
    // Используем светлую тему по умолчанию.
  }

  setTheme(savedTheme === "dark");
  button.addEventListener("click", () => {
    setTheme(!document.body.classList.contains("dark"));
  });
})();
