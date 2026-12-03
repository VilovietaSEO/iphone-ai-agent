export const measureScript = `(() => {
  const doc = document.documentElement;
  const width = doc.clientWidth;
  const name = el => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\\s+/)[0] : "");
  const wide = [...document.body.querySelectorAll("*")].filter(el => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.right > width + 1 && getComputedStyle(el).position !== "fixed";
  }).slice(0, 4).map(name);
  const pictures = [...document.images];
  const targets = [...document.querySelectorAll("a[href], button, input, select, textarea, summary, [role=button], [role=tab]")]
    .filter(el => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && (box.width < 24 || box.height < 24); });
  return {
    title: document.title,
    schemeApplied: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    sideScroll: Math.max(0, doc.scrollWidth - width),
    wideElements: wide,
    pictures: pictures.length,
    brokenPictures: pictures.filter(img => img.complete && img.naturalWidth === 0).length,
    smallTargets: targets.length,
    hasViewportTag: Boolean(document.querySelector('meta[name="viewport"]')),
    pageHeight: Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0),
  };
})()`;

export function problemsFrom(view, measures) {
  const found = [];
  const say = text => found.push(`${view.name}: ${text}`);
  if (measures.status >= 400 || measures.status === 0) say(`the address answered ${measures.status || "nothing"}, so this is not the page.`);
  if (measures.sideScroll > 1) say(`the page scrolls sideways by ${Math.round(measures.sideScroll)} px${measures.wideElements.length ? `, led by ${measures.wideElements.join(", ")}` : ""}.`);
  if (measures.brokenPictures) say(`${measures.brokenPictures} of ${measures.pictures} pictures did not load.`);
  if (view.mobile && !measures.hasViewportTag) say("there is no viewport tag, so a phone shows the page zoomed out.");
  if (view.mobile && measures.smallTargets > 0) say(`${measures.smallTargets} links or controls are under 24 px, too small to tap.`);
  if (measures.schemeApplied !== view.scheme) say(`the ${view.scheme} view did not apply, so the scheme could not be checked.`);
  if (measures.failedRequests.length) say(`${measures.failedRequests.length} requests failed, such as ${measures.failedRequests[0]}.`);
  if (measures.consoleErrors.length) say(`the page logged ${measures.consoleErrors.length} errors, such as ${measures.consoleErrors[0]}.`);
  return found;
}
