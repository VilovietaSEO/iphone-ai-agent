(() => {
  const doc = document.documentElement;
  const dock = document.querySelector(".reading-dock");
  const form = dock.querySelector("form");
  const input = form.elements.q;
  const panel = dock.querySelector(".search-results");
  const results = panel.querySelector("[data-results]");
  const status = panel.querySelector("[data-search-status]");
  const contents = document.querySelector(".contents-sheet");
  const contentsButton = dock.querySelector(".contents-button");
  const stop = new Set("also and are about for from how into the their them then that this was were what when where which why who will with would you your does have has can could should".split(" "));
  const short = new Set(["ai", "go", "hn", "og", "pr", "ui", "ci"]);
  const synonyms = new Map([
    ["repo", "repository"], ["repos", "repository"], ["repositories", "repository"],
    ["describe", "description"], ["descriptions", "description"],
    ["tags", "tag"], ["topics", "topic"], ["screenshots", "screenshot"],
  ]);
  const normalize = text => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  function terms(text) {
    return new Set((normalize(text).match(/[\p{L}\p{N}]+/gu) || [])
      .filter(word => (word.length > 2 || short.has(word)) && !stop.has(word))
      .map(word => synonyms.get(word) || word));
  }

  const index = JSON.parse(document.querySelector("#guide-index").textContent).map(entry => ({
    ...entry, titleTokens: terms(entry.title), aliasTokens: terms(entry.keywords),
    excerptTokens: terms(entry.excerpt), detailTokens: terms(entry.body),
  }));

  function rank(value) {
    const query = [...terms(value)];
    if (!query.length) return [];
    const phrase = value.trim().toLowerCase();
    return index.map((entry, order) => {
      let hits = 0;
      let score = 0;
      for (const word of query) {
        const weight = (entry.titleTokens.has(word) ? 5 : 0) + (entry.aliasTokens.has(word) ? 3 : 0)
          + (entry.excerptTokens.has(word) ? 1 : 0) + (entry.detailTokens.has(word) ? .35 : 0);
        if (weight) hits += 1;
        score += weight;
      }
      if (hits) {
        score += hits * 2;
        if (entry.title.toLowerCase().includes(phrase)) score += 5;
      }
      return { entry, score, order };
    }).filter(match => match.score > 0)
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, 7).map(match => match.entry);
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const value = input.value.slice(0, 256);
    const matches = rank(value);
    if (matches.length) {
      status.textContent = matches.length === 1 ? "1 matching section" : `${matches.length} matching sections`;
      results.replaceChildren(...matches.map(entry => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.href = "#" + encodeURIComponent(entry.id);
        link.textContent = entry.title;
        item.append(link);
        if (entry.excerpt) {
          const excerpt = document.createElement("p");
          excerpt.textContent = entry.excerpt;
          item.append(excerpt);
        }
        return item;
      }));
    } else {
      status.textContent = value.trim() ? "No sections matched. Try different words or jump to a chapter below." : "Browse the guide by chapter.";
      results.replaceChildren(...[...contents.querySelector(".toc-list").children].map(row => row.cloneNode(true)));
    }
    panel.hidden = false;
    panel.scrollTop = 0;
    panel.querySelector("h2").focus({ preventScroll: true });
  });

  function closeResults() {
    panel.hidden = true;
    input.focus({ preventScroll: true });
  }
  panel.querySelector("[data-close-results]").addEventListener("click", closeResults);
  dock.addEventListener("keydown", event => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      closeResults();
    }
  });
  contentsButton.addEventListener("click", () => {
    panel.hidden = true;
    contentsButton.focus({ preventScroll: true });
    contents.showModal();
  });

  function fragmentTarget() {
    try { return document.getElementById(decodeURIComponent(location.hash.slice(1))); }
    catch { return null; }
  }

  function followFragment() {
    const target = fragmentTarget();
    if (!target) return;
    const closed = [];
    for (let element = target.parentElement; element; element = element.parentElement) {
      if (element.matches("details:not([open])")) closed.unshift(element);
    }
    for (const disclosure of closed) disclosure.open = true;
    if (closed.length) target.scrollIntoView({ block: "start" });
    if (target.parentElement?.matches(".image-track")) {
      const track = target.parentElement;
      track.scrollLeft += target.getBoundingClientRect().left - track.getBoundingClientRect().left;
      target.scrollIntoView({ block: "nearest" });
    }
  }

  document.addEventListener("click", event => {
    const link = event.target.closest("a[href^='#']");
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (link.closest(".search-results")) panel.hidden = true;
    if (link.closest("dialog")) contents.close();
    requestAnimationFrame(followFragment);
  });
  window.addEventListener("hashchange", followFragment);
  window.addEventListener("load", followFragment, { once: true });

  const viewport = window.visualViewport;
  function fitDock() {
    const height = viewport?.height ?? window.innerHeight;
    const offset = viewport?.scale === 1 ? Math.max(0, innerHeight - height - viewport.offsetTop) : 0;
    dock.style.setProperty("--keyboard", `${offset}px`);
    dock.style.setProperty("--view-height", `${height}px`);
  }
  viewport?.addEventListener("scroll", fitDock);
  viewport?.addEventListener("resize", fitDock);
  window.addEventListener("resize", fitDock);
  fitDock();
  dock.hidden = false;
  doc.classList.add("has-dock");

  const readAll = document.querySelector("[data-read-all]");
  if (readAll) {
    const chapters = [...document.querySelectorAll(".portal-chapter")];
    const syncReadingMode = () => {
      const expanded = chapters.every(chapter => chapter.open);
      readAll.setAttribute("aria-pressed", String(expanded));
      readAll.textContent = expanded ? "Collapse chapters" : "Read all chapters";
    };
    readAll.hidden = false;
    chapters.forEach(chapter => chapter.addEventListener("toggle", syncReadingMode));
    readAll.addEventListener("click", () => {
      const expanded = readAll.getAttribute("aria-pressed") === "true";
      chapters.forEach(chapter => { chapter.open = !expanded; });
      syncReadingMode();
    });
    syncReadingMode();
  }

  const track = document.querySelector(".image-track");
  if (!track) return;
  const slides = [...track.children];
  const controls = document.querySelector("[data-gallery-controls]");
  const previous = controls.querySelector("[data-prev]");
  const next = controls.querySelector("[data-next]");
  const shareStatus = document.querySelector("[data-share-status]");

  function currentSlide() {
    const edge = track.getBoundingClientRect().left;
    return slides.reduce((best, slide, i) =>
      Math.abs(slide.getBoundingClientRect().left - edge) < Math.abs(slides[best].getBoundingClientRect().left - edge) ? i : best, 0);
  }
  function moveBy(step) {
    const target = slides[currentSlide() + step];
    if (target) track.scrollLeft += target.getBoundingClientRect().left - track.getBoundingClientRect().left;
  }
  function sync() {
    const i = currentSlide();
    previous.setAttribute("aria-disabled", String(i === 0));
    next.setAttribute("aria-disabled", String(i === slides.length - 1));
  }
  previous.addEventListener("click", () => moveBy(-1));
  next.addEventListener("click", () => moveBy(1));
  track.addEventListener("scroll", sync, { passive: true });
  window.addEventListener("resize", sync);
  controls.hidden = false;
  sync();
  for (const slide of slides) {
    const share = slide.querySelector("[data-share]");
    if (!navigator.share && !navigator.clipboard) continue;
    share.hidden = false;
    share.addEventListener("click", async () => {
      const url = new URL(location.href);
      url.search = "";
      url.hash = slide.id;
      shareStatus.textContent = "";
      try {
        if (navigator.share) await navigator.share({ title: share.dataset.title, url: url.href });
        else {
          await navigator.clipboard.writeText(url.href);
          shareStatus.textContent = "Image link copied.";
        }
      } catch (error) {
        if (error.name === "AbortError") return;
        const link = document.createElement("a");
        link.href = url.href;
        link.textContent = "Open the image link to share it.";
        shareStatus.replaceChildren(link);
      }
    });
  }
})();
