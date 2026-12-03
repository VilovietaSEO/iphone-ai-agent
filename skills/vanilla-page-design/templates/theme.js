(() => {
  const root = document.documentElement;
  const key = root.dataset.themeKey;
  function set(mode) {
    if (mode === "light" || mode === "dark") root.dataset.theme = mode;
    else delete root.dataset.theme;
  }
  try { set(localStorage.getItem(key)); } catch {}
  window.addEventListener("DOMContentLoaded", () => {
    const picker = document.querySelector("#theme");
    picker.value = root.dataset.theme || "system";
    picker.addEventListener("change", () => {
      set(picker.value);
      try {
        if (root.dataset.theme) localStorage.setItem(key, root.dataset.theme);
        else localStorage.removeItem(key);
      } catch {}
    });
    picker.closest(".appearance").hidden = false;
  });
})();
