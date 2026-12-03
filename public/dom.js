(function () {
  "use strict";

  const addButton = document.getElementById("addSkillBtn");
  const clearButton = document.getElementById("clearSkillsBtn");
  const toggleButton = document.getElementById("toggleSkillsBtn");
  const skillsBlock = document.getElementById("skillsBlock");
  const skillsList = document.getElementById("skillsList");

  if (!addButton || !clearButton || !toggleButton || !skillsBlock || !skillsList) return;

  function addSkill(name) {
    const item = document.createElement("li");
    item.className = "skill-item";

    const text = document.createElement("span");
    text.textContent = name;

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-btn";
    removeButton.textContent = "Удалить";
    removeButton.addEventListener("click", () => item.remove());

    item.append(text, removeButton);
    skillsList.append(item);
  }

  addButton.addEventListener("click", () => {
    const value = window.prompt("Введите название нового навыка:");
    if (value && value.trim()) addSkill(value.trim());
  });

  clearButton.addEventListener("click", () => {
    skillsList.replaceChildren();
  });

  toggleButton.addEventListener("click", () => {
    const willHide = !skillsBlock.classList.contains("invisible");
    skillsBlock.classList.toggle("invisible", willHide);
    toggleButton.setAttribute("aria-expanded", String(!willHide));
    toggleButton.textContent = willHide ? "Показать список навыков" : "Скрыть список навыков";
  });
})();
