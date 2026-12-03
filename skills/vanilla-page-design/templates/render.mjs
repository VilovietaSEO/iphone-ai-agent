import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const layouts = ["reading-room", "blog-article", "chapter-portal"];
const text = value => String(value ?? "").replace(/[&<>"']/g, mark =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[mark]);
const fill = (template, slots) => template.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => {
  if (!(key in slots)) throw new Error(`Unknown template slot ${key}`);
  return slots[key];
});
const slug = /^[A-Za-z0-9][A-Za-z0-9_:.-]*$/;

function coverMarkup(cover) {
  if (!cover) return "";
  const { src, alt, width, height } = cover;
  if (!src || typeof alt !== "string" || !Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) {
    throw new Error("Cover needs src, alt and positive integer dimensions.");
  }
  return `<figure class="blog-cover"><img src="${text(src)}" alt="${text(alt)}" width="${width}" height="${height}" fetchpriority="high"></figure>`;
}

function assertPacket(packet) {
  if (!packet.title?.trim() || !packet.name?.trim() || !packet.deck?.trim() || !packet.chapters?.length) {
    throw new Error("A template needs a name, title, deck and at least one chapter.");
  }
  const seen = new Set(["guide", "guide-title", "short-version", "chapter-directory", "contents-title", "results-title", "theme", "guide-query", "guide-index"]);
  for (const chapter of packet.chapters) {
    if (typeof chapter.id !== "string" || !slug.test(chapter.id) || seen.has(chapter.id) || !chapter.title?.trim()) {
      throw new Error(`Each chapter needs a unique ID and title: ${chapter.id}`);
    }
    seen.add(chapter.id);
  }
}

function keyNote(chapter) {
  if (!chapter.keyNote) return "";
  return `<p class="chapter-note"><span class="chapter-note-label">Key note</span><strong>${text(chapter.keyNote)}</strong>${chapter.qualification ? ` <em>${text(chapter.qualification)}</em>` : ""}</p>`;
}

function chapterMarkup(chapter, portal) {
  const id = text(chapter.id);
  const title = text(chapter.title);
  const body = chapter.bodyHtml ?? "";
  if (portal) {
    return `<details class="portal-chapter"><summary>
      <h2 id="${id}" tabindex="-1">${title}${chapter.summary ? `<span class="portal-summary">${text(chapter.summary)}</span>` : ""}</h2>
    </summary><div class="portal-chapter-body">${keyNote(chapter)}${body}</div></details>`;
  }
  return `<section class="chapter" aria-labelledby="${id}"><h2 id="${id}" tabindex="-1">${title}</h2>
    ${chapter.summary || chapter.keyNote ? `<div class="chapter-opener">${chapter.summary ? `<p class="chapter-summary">${text(chapter.summary)}</p>` : ""}${keyNote(chapter)}</div>` : ""}
    ${body}</section>`;
}

export async function render(packet, layout, { assets = "./assets/" } = {}) {
  if (!layouts.includes(layout)) throw new Error(`Choose one of: ${layouts.join(", ")}`);
  assertPacket(packet);
  const [shell, structure] = await Promise.all(
    ["shell.html", `${layout}.html`].map(name => readFile(join(here, name), "utf8")),
  );
  const contents = packet.contents ?? packet.chapters;
  const links = contents.map(chapter => {
    if (typeof chapter.id !== "string" || !slug.test(chapter.id)) throw new Error("Invalid contents link.");
    return `<li><a href="#${encodeURIComponent(chapter.id)}">${text(chapter.navTitle ?? chapter.title)}</a></li>`;
  }).join("");
  const toc = `<ol class="toc-list">${links}</ol>`;
  const index = packet.index ?? packet.chapters.map(chapter => ({
    id: chapter.id, title: chapter.title, excerpt: chapter.summary ?? "", keywords: chapter.keywords ?? "",
  }));
  const main = fill(structure, {
    TITLE: `<h1 id="guide-title" tabindex="-1">${text(packet.title)}</h1>`,
    DECK_HTML: `<p class="standfirst">${text(packet.deck)}</p>`,
    SHORT_LINK: packet.takeawaysHtml ? '<a class="primary-link" href="#short-version">Read the short version <span aria-hidden="true">↓</span></a>' : "",
    BYLINE: packet.byline ? `<p class="byline">${text(packet.byline)}</p>` : "",
    COVER: coverMarkup(packet.cover),
    TOC: toc,
    STATIC_TOC: `<noscript><nav class="static-contents" aria-label="On this page"><h2>On this page</h2>${toc}</nav></noscript>`,
    TAKEAWAYS: packet.takeawaysHtml ? `<section class="takeaways" id="short-version" aria-labelledby="takeaways-label"><h2 id="takeaways-label">${text(packet.takeawaysTitle ?? "Key takeaways")}</h2>${packet.takeawaysHtml}</section>` : "",
    CHAPTERS: packet.chapters.map(chapter => chapterMarkup(chapter, false)).join("\n"),
    CHAPTER_PANELS: packet.chapters.map(chapter => chapterMarkup(chapter, true)).join("\n"),
    SOURCES: packet.sourcesHtml ?? "",
    EDITION: packet.edition ? `<p class="edition">${text(packet.edition)}</p>` : "",
  });
  return fill(shell, {
    LANG: text(packet.lang ?? "en"),
    THEME_KEY: text(packet.themeKey ?? "vanilla-editorial-appearance"),
    ROBOTS: packet.noindex ? '<meta name="robots" content="noindex, nofollow">' : "",
    TITLE_TEXT: text(packet.title),
    DECK: text(packet.deck),
    NAME: text(packet.name),
    ASSETS: text(assets),
    LAYOUT: layout,
    PALETTE: packet.paletteHref ? `<link rel="stylesheet" href="${text(packet.paletteHref)}">` : "",
    MAIN: main,
    TOC: toc,
    INDEX: JSON.stringify(index).replaceAll("<", "\\u003c"),
  });
}

export async function build(packet, outputDir) {
  const assets = join(outputDir, "assets");
  await mkdir(assets, { recursive: true });
  const files = ["guide.css", "reader.js", "theme.js", ...layouts.map(layout => `${layout}.css`)];
  await Promise.all(files.map(name => copyFile(join(here, name), join(assets, name))));
  await Promise.all(layouts.map(async layout => {
    const folder = join(outputDir, layout);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "index.html"), await render(packet, layout, { assets: "../assets/" }));
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , input, output] = process.argv;
  if (!input || !output) throw new Error("Usage: node render.mjs <manuscript.json> <output-folder>");
  await build(JSON.parse(await readFile(input, "utf8")), resolve(output));
}
