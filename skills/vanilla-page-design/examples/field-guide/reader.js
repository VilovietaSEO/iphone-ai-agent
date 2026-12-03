(() => {
  const headings = [...document.querySelectorAll("#guide h2[data-guide-heading][id]")];
  const stopWords = new Set("the and for with that this from what who how does are you your can not have has was were which when where why into about them they their our its also than then".split(" "));
  const words = (text) => new Set(
    (text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) || [])
      .filter((word) => word.length > 2 && !stopWords.has(word)),
  );

  // Take the summary from the published text. Keywords are navigation metadata.
  const sections = headings.map((heading) => {
    const title = heading.textContent.trim();
    const excerpt = heading.closest("section")?.querySelector("p")?.textContent.trim() || "";
    return {
      id: heading.id,
      title,
      excerpt,
      titleWords: words(title),
      summaryWords: words(excerpt),
      keywords: words(heading.dataset.keywords || ""),
    };
  });

  function sectionLink(section) {
    const link = document.createElement("a");
    link.href = "#" + encodeURIComponent(section.id);
    link.textContent = section.title;
    return link;
  }

  function sectionList(items, showExcerpt = false) {
    return items.map((section) => {
      const row = document.createElement("li");
      row.append(sectionLink(section));
      if (showExcerpt && section.excerpt) {
        const excerpt = document.createElement("p");
        excerpt.textContent = section.excerpt;
        row.append(excerpt);
      }
      return row;
    });
  }

  for (const list of document.querySelectorAll("[data-toc]")) {
    list.replaceChildren(...sectionList(sections));
  }

  const form = document.querySelector(".guide-search");
  const query = form.elements.q;
  const dock = document.querySelector(".reading-dock");
  const results = document.querySelector("#search-results");
  const resultsTitle = document.querySelector("#results-title");
  const contents = document.querySelector(".contents-sheet");
  const contentsButton = document.querySelector(".contents-button");

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const asked = [...words(query.value.slice(0, 256))];
    const matches = sections.map((section, order) => ({
      section,
      order,
      score: asked.reduce((sum, word) => sum
        + (section.titleWords.has(word) ? 3 : 0)
        + (section.summaryWords.has(word) ? 1 : 0)
        + (section.keywords.has(word) ? 1 : 0), 0),
    })).filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, 6)
      .map(({ section }) => section);

    results.querySelector("[data-search-status]").textContent = matches.length
      ? (matches.length === 1 ? "1 matching section" : `${matches.length} matching sections`)
      : (query.value.trim() ? "No sections matched. Browse the guide or try different words." : "Browse the guide by section.");
    results.querySelector("[data-results]").replaceChildren(
      ...sectionList(matches.length ? matches : sections, Boolean(matches.length)),
    );
    results.hidden = false;
    results.scrollTop = 0;
    resultsTitle.focus({ preventScroll: true });
  });

  function closeResults() {
    results.hidden = true;
    query.focus();
  }

  results.querySelector("[data-close-results]").addEventListener("click", closeResults);
  dock.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !results.hidden) {
      event.preventDefault();
      closeResults();
    }
  });

  contentsButton.addEventListener("click", () => {
    results.hidden = true;
    contentsButton.focus({ preventScroll: true });
    contents.showModal();
  });

  // Leave fragment navigation and back/forward with the browser.
  results.addEventListener("click", (event) => {
    if (event.target.closest("a")) results.hidden = true;
  });
  contents.addEventListener("click", (event) => {
    if (event.target.closest("a")) contents.close();
  });

  const viewport = window.visualViewport;
  function fitDock() {
    const offset = viewport?.scale === 1
      ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      : 0;
    dock.style.setProperty("--keyboard-inset", `${offset}px`);
    dock.style.setProperty("--visible-height", `${viewport?.height ?? window.innerHeight}px`);
  }

  if (sections.length) {
    document.querySelectorAll("[data-reading-tools]").forEach((tool) => { tool.hidden = false; });
    document.documentElement.classList.add("has-reading-dock");
    viewport?.addEventListener("resize", fitDock);
    viewport?.addEventListener("scroll", fitDock);
    fitDock();
  }

  for (const gallery of document.querySelectorAll("[data-gallery]")) {
    const track = gallery.querySelector(".gallery__track");
    const slides = [...track.children];
    const previous = gallery.querySelector("[data-gallery-previous]");
    const next = gallery.querySelector("[data-gallery-next]");
    const status = gallery.querySelector("[data-share-status]");
    const activeIndex = () => slides.reduce((closest, slide, index) => {
      const left = track.getBoundingClientRect().left;
      return Math.abs(slide.getBoundingClientRect().left - left)
        < Math.abs(slides[closest].getBoundingClientRect().left - left) ? index : closest;
    }, 0);

    function syncControls() {
      const index = activeIndex();
      previous.setAttribute("aria-disabled", String(index === 0));
      next.setAttribute("aria-disabled", String(index === slides.length - 1));
    }

    function moveBy(step) {
      const slide = slides[activeIndex() + step];
      if (slide) track.scrollLeft += slide.getBoundingClientRect().left - track.getBoundingClientRect().left;
    }

    previous.addEventListener("click", () => moveBy(-1));
    next.addEventListener("click", () => moveBy(1));
    track.addEventListener("scroll", syncControls, { passive: true });
    window.addEventListener("resize", syncControls);
    syncControls();
    gallery.querySelector("[data-gallery-controls]").hidden = false;

    for (const slide of slides) {
      const share = slide.querySelector("[data-share]");
      if (!navigator.share && !navigator.clipboard) continue;
      share.hidden = false;
      share.addEventListener("click", async () => {
        const url = new URL(location.href);
        url.search = "";
        url.hash = slide.id;
        status.textContent = "";
        try {
          if (navigator.share) {
            await navigator.share({ title: share.textContent.replace(/^Share /, ""), url: url.href });
          } else {
            await navigator.clipboard.writeText(url.href);
            status.textContent = "Image link copied.";
          }
        } catch (error) {
          if (error.name === "AbortError") return;
          status.replaceChildren("Share this link ", sectionLink({ id: slide.id, title: share.textContent.replace(/^Share /, "") }));
        }
      });
    }
  }
})();
