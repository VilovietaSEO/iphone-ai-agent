import { execFile } from "node:child_process";
import { chmod, copyFile, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { chartHtml, chartSchema } from "../charts/chart.mjs";
import { expenseSplitterHtml } from "./expense-splitter.mjs";
import { hotelGuideHtml } from "./hotel-guide.mjs";
import MarkdownIt from "markdown-it";
import {
  Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph,
  Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";

const exec = promisify(execFile);
const setupFile = /^connect-[a-z0-9]+(?:-[a-z0-9]+)*\.(?:command|sh)$/;
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ink = "22201E";
const accent = "943D2C";
const rule = { color: "D8D3C8", style: "single", size: 6 };
const markdown = new MarkdownIt({ html: false, linkify: true });
markdown.disable("image");
const headings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

function safeLink(url) {
  return /^(?:https?:\/\/|mailto:)/i.test(url ?? "");
}
markdown.validateLink = safeLink;

function tokenTree(tokens) {
  const root = { children: [] };
  const parents = [root];
  for (const token of tokens) {
    if (token.nesting < 0) {
      parents.pop();
      continue;
    }
    const node = { token, children: [] };
    parents.at(-1).children.push(node);
    if (token.nesting > 0) parents.push(node);
  }
  return root.children;
}

function inlineRuns(tokens, style = {}) {
  return inlineNodes(tokenTree(tokens), style);
}

function inlineNodes(nodes, style) {
  return nodes.flatMap(({ token, children }) => {
    switch (token.type) {
      case "strong_open": return inlineNodes(children, { ...style, bold: true });
      case "em_open": return inlineNodes(children, { ...style, italics: true });
      case "s_open": return inlineNodes(children, { ...style, strike: true });
      case "link_open": {
        const link = token.attrGet("href");
        return [new ExternalHyperlink({ link, children: inlineNodes(children, { ...style, style: "Hyperlink" }) })];
      }
      case "hardbreak": return [new TextRun({ break: 1 })];
      case "softbreak": return [new TextRun(" ")];
      case "code_inline": return [new TextRun({ ...style, text: token.content, font: "Menlo", size: 20 })];
      default: return [new TextRun({ ...style, text: token.content })];
    }
  });
}

function wordBlocks(nodes, config, style = {}) {
  return nodes.flatMap(({ token, children }) => {
    const inline = children.find(child => child.token.type === "inline")?.token.children ?? [];
    switch (token.type) {
      case "heading_open":
        return [new Paragraph({ heading: headings[Number(token.tag[1]) - 1], children: inlineRuns(inline) })];
      case "paragraph_open":
        return [new Paragraph({ ...style, children: inlineRuns(inline) })];
      case "blockquote_open":
        return wordBlocks(children, config, { ...style, indent: { left: 300 },
          spacing: { before: 110, after: 150, line: 300 },
          border: { left: { color: accent, style: "single", size: 12, space: 8 } } });
      case "bullet_list_open":
      case "ordered_list_open": {
        const depth = Math.min(8, (style.bullet?.level ?? style.numbering?.level ?? -1) + 1);
        const ordered = token.type === "ordered_list_open";
        const reference = `list-${config.length}`;
        if (ordered) {
          config.push({ reference, levels: [{
            level: depth, format: LevelFormat.DECIMAL, text: `%${depth + 1}.`,
            start: Number(token.attrGet("start") || 1),
            style: { paragraph: { indent: { left: 360 * (depth + 1), hanging: 240 } } },
          }] });
        }
        const listStyle = ordered ? { numbering: { reference, level: depth } } : { bullet: { level: depth } };
        return children.flatMap(item => item.children.flatMap((block, index) =>
          wordBlocks([block], config, index === 0 || block.token.type.endsWith("_list_open")
            ? listStyle : { indent: { left: 360 * (depth + 1) } })));
      }
      case "table_open":
        return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE },
          borders: { top: rule, bottom: rule, left: rule, right: rule, insideHorizontal: rule, insideVertical: rule },
          rows: children.flatMap(section => section.children.map(row =>
            new TableRow({ tableHeader: section.token.type === "thead_open", cantSplit: true,
              children: row.children.map(cell => new TableCell({
                margins: { top: 80, bottom: 80, left: 120, right: 120 },
                shading: cell.token.tag === "th" ? { fill: "F3EEE6" } : undefined,
                children: [new Paragraph({ spacing: { after: 0 },
                  children: inlineRuns(cell.children[0]?.token.children ?? [], { bold: cell.token.tag === "th" }) })],
              })),
            }))),
        })];
      case "fence":
      case "code_block":
        return token.content.trimEnd().split("\n").map(line => new Paragraph({
          spacing: { after: 0 }, indent: { left: 180 },
          children: [new TextRun({ text: line, font: "Menlo", size: 19 })],
        }));
      case "hr":
        return [new Paragraph({ border: { bottom: rule } })];
      default:
        return wordBlocks(children, config, style);
    }
  });
}

async function writeDocx(path, title, body) {
  const config = [];
  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, text: title }),
    ...wordBlocks(tokenTree(markdown.parse(body, {})), config),
  ];
  const doc = new Document({
    title, creator: "iPhone AI Agent",
    numbering: { config },
    styles: { default: {
      document: { run: { font: "Arial", color: ink, size: 22 }, paragraph: { spacing: { after: 150, line: 300, widowControl: true } } },
      title: { run: { font: "Arial", bold: true, size: 54, color: "000000" }, paragraph: { spacing: { after: 300 }, keepNext: true } },
      heading1: { run: { bold: true, size: 36, color: ink }, paragraph: { spacing: { before: 250, after: 90 }, keepNext: true } },
      heading2: { run: { bold: true, size: 30, color: ink }, paragraph: { spacing: { before: 220, after: 80 }, keepNext: true } },
      heading3: { run: { bold: true, size: 26, color: ink }, paragraph: { spacing: { before: 180, after: 70 }, keepNext: true } },
    } },
    sections: [{ properties: { page: { margin: { top: 1120, bottom: 1120, left: 1180, right: 1180 } } }, children }],
  });
  await writeFile(path, await Packer.toBuffer(doc), { mode: 0o600 });
}

async function writePdf(path, directory, title, body, rendererExecutable) {
  const safeTitle = markdown.utils.escapeHtml(title);
  const html = `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${safeTitle}</title>
<style>
@page { size: Letter; margin: .66in .76in .7in; }
* { box-sizing: border-box; }
body { margin: 0; font: 11.5pt/1.48 Arial, sans-serif; color: #${ink}; print-color-adjust: exact; }
.banner { background: #171923; color: #fff;
  padding: 12pt 17pt; border-bottom: 2pt solid #1489fb; font-size: 12pt; font-weight: 700; margin-bottom: 27pt; }
.title { color: #111218; font-size: 29pt; line-height: 1.09; margin: 0 0 16pt; }
h1, h2, h3, h4, h5, h6 { line-height: 1.2; margin: 17pt 0 5pt; break-after: avoid; }
h1 { font-size: 19pt; } h2 { font-size: 16pt; } h3 { font-size: 13pt; }
p, ul, ol, pre, blockquote, table { margin: 0 0 10pt; }
p, li { orphans: 2; widows: 2; overflow-wrap: anywhere; }
li > p { margin-bottom: 4pt; } ul, ol { padding-left: 22pt; }
a { color: #${accent}; text-underline-offset: 2px; overflow-wrap: anywhere; }
blockquote { border-left: 2pt solid #b5503a; padding: 5pt 10pt; background: #f3eee6; }
blockquote > :last-child { margin-bottom: 0; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; background: #f3eee6; padding: 8pt; }
code { font: 9.5pt Menlo, monospace; }
table { table-layout: fixed; width: calc(100% - 1px); border-collapse: collapse; font-size: 10.5pt; }
thead { display: table-header-group; } tr { break-inside: avoid; }
td, th { border: 1px solid #d8d3c8; padding: 5pt 7pt; vertical-align: top; overflow-wrap: anywhere; }
th { background: #f3eee6; text-align: left; }
hr { border: 0; border-top: 1px solid #d8d3c8; }
</style>
<header class="banner">iPhone AI Agent</header>
<main><h1 class="title">${safeTitle}</h1>${markdown.render(body)}</main>`;
  const input = join(directory, "document.html");
  await writeFile(input, html, { mode: 0o600 });
  await exec(rendererExecutable, [
    "--headless", "--no-first-run", "--disable-background-networking",
    "--no-pdf-header-footer", `--user-data-dir=${join(directory, "chrome")}`,
    `--print-to-pdf=${path}`, pathToFileURL(input).href,
  ], { timeout: 25_000, maxBuffer: 65_536 });
  const content = await readFile(path);
  if (content.subarray(0, 5).toString() !== "%PDF-") throw new Error("PDF rendering failed.");
}

export async function writeMessageAttachment(directory, attachment, { rendererExecutable = chrome } = {}) {
  const { format } = attachment;
  if (format === "file") {
    const name = basename(String(attachment.path ?? ""));
    if (!setupFile.test(name)) throw new Error("Unsupported file.");
    const path = join(directory, name);
    await copyFile(attachment.path, path);
    await chmod(path, 0o700);
    return path;
  }
  if (format !== "docx" && format !== "pdf" && format !== "html" && format !== "markdown") {
    throw new Error("Unsupported document format.");
  }
  const { title } = attachment;
  const stem = title.normalize("NFKC").replace(/[^\p{L}\p{N} ._-]/gu, " ").replace(/\s+/g, " ")
    .trim().replace(/^\.+|\.+$/g, "").slice(0, 65).trim() || "iPhone AI Agent";
  const path = join(directory, `${stem}.${format === "markdown" ? "md" : format}`);
  if (format === "markdown") {
    await writeFile(path, attachment.markdown, { mode: 0o600 });
    return path;
  }
  if (format === "html") {
    if ([attachment.expenseSplitter, attachment.hotelGuide, attachment.chart].filter(Boolean).length !== 1) {
      throw new Error("Choose one interactive file.");
    }
    const html = attachment.expenseSplitter ? expenseSplitterHtml(attachment.expenseSplitter)
      : attachment.hotelGuide ? hotelGuideHtml(attachment.hotelGuide)
      : chartHtml(chartSchema.parse(attachment.chart));
    await writeFile(path, html, { mode: 0o600 });
    return path;
  }
  const body = attachment.markdown.replace(/^#\s+([^\n]+)\n+/, (heading, text) =>
    text.trim().toLowerCase() === title.trim().toLowerCase() ? "" : heading);
  if (format === "docx") await writeDocx(path, title, body);
  else await writePdf(path, directory, title, body, rendererExecutable);
  return path;
}
