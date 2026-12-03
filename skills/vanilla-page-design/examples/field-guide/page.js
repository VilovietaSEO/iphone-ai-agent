const themeControl = document.querySelector("[data-theme-control]");
const themeChoice = document.querySelector("[data-theme-choice]");
const appearance = window.fieldNotesAppearance;

if (appearance) {
  themeChoice.value = appearance.choice;
  themeChoice.addEventListener("change", () => {
    appearance.choice = themeChoice.value;
  });
  themeControl.hidden = false;
}

function revealFragment() {
  if (!location.hash) return;

  let fragment;
  try {
    fragment = decodeURIComponent(location.hash.slice(1));
  } catch {
    return;
  }

  const target = document.getElementById(fragment);
  const disclosures = [];
  for (let parent = target?.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches("details")) disclosures.unshift(parent);
  }
  if (!disclosures.some((detail) => !detail.open)) return;

  for (const detail of disclosures) detail.open = true;
  target.scrollIntoView({ block: "start" });
}

revealFragment();
window.addEventListener("hashchange", revealFragment);
