(() => {
  const key = "field-notes.appearance";
  const root = document.documentElement;
  const savedChoice = () => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };

  const apply = (choice) => {
    if (choice === "light" || choice === "dark") {
      root.dataset.theme = choice;
    } else {
      delete root.dataset.theme;
    }
  };

  apply(savedChoice());

  window.fieldNotesAppearance = {
    get choice() {
      return root.dataset.theme || "system";
    },
    set choice(value) {
      apply(value);
      try {
        if (root.dataset.theme) {
          localStorage.setItem(key, root.dataset.theme);
        } else {
          localStorage.removeItem(key);
        }
      } catch {
        // The current page still uses the choice.
      }
    },
  };
})();
