import assert from "node:assert/strict";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { chartHtml, chartSchema } from "../charts/chart.mjs";
import { writeMessageAttachment } from "./write-message-attachment.mjs";
import { macMessages } from "./mac-messages.mjs";

const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const title = "Fixture report";
const markdown = "# Fixture report\n\n## Fixture section\n\nSynthetic attachment content.\n";

async function tempDirectory(t) {
  const root = await mkdtemp(join(tmpdir(), "aa-attachment-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function zipEntries(bytes) {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "ZIP end of central directory");
  const entries = [];
  let offset = bytes.readUInt32LE(end + 16);
  const count = bytes.readUInt16LE(end + 10);
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50, "ZIP central directory entry");
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    entries.push(bytes.toString("utf8", offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function executableFixture(directory, filename, script) {
  const executable = join(directory, filename);
  await writeFile(executable, "#!/usr/bin/env node\n" + script, { mode: 0o700 });
  return executable;
}

test("the writer emits an actual Word document package under a safe basename", async t => {
  const directory = await tempDirectory(t);
  const path = await writeMessageAttachment(directory, {
    title: "../Fixture / report", markdown, format: "docx",
  });
  assert.equal(path, join(directory, "Fixture report.docx"));
  const docx = await readFile(path);
  assert.deepEqual(docx.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  assert.ok(zipEntries(docx).includes("word/document.xml"), "Word document part is in the ZIP package");
});

test("the writer emits generated HTML from validated chart data", async t => {
  const directory = await tempDirectory(t);
  const chart = {
    title, subtitle: "Synthetic monthly totals", type: "bar", unit: "hours",
    sourceLabel: "Synthetic fixture", source: "https://example.invalid/chart",
    values: [{ label: "January", value: 4 }, { label: "February", value: 8 }],
  };
  const path = await writeMessageAttachment(directory, { title, format: "html", chart });
  assert.equal(path, join(directory, "Fixture report.html"));
  assert.equal(await readFile(path, "utf8"), chartHtml(chartSchema.parse(chart)));
  await assert.rejects(writeMessageAttachment(directory, {
    title: "Invalid chart", format: "html", chart: { ...chart, values: [] },
  }), { name: "ZodError" });
  assert.deepEqual(await readdir(directory), ["Fixture report.html"]);
});

test("the writer rejects unsupported formats before inspecting the title or Markdown", async t => {
  const directory = await tempDirectory(t);
  await assert.rejects(writeMessageAttachment(directory, {
    format: "rtf",
    get title() { assert.fail("Unsupported format reached pathname derivation"); },
    get markdown() { assert.fail("Unsupported format reached Markdown handling"); },
  }), { message: "Unsupported document format." });
  assert.deepEqual(await readdir(directory), []);
});

test("the PDF writer passes the expected local print arguments and validates the output header", async t => {
  for (const { name, output, valid } of [
    { name: "PDF bytes", output: "%PDF-1.7\nSynthetic PDF fixture\n", valid: true },
    { name: "invalid bytes", output: "Not a PDF\n", valid: false },
  ]) {
    await t.test(name, async t => {
      const directory = await tempDirectory(t);
      const path = join(directory, "Fixture report.pdf");
      const rendererExecutable = await executableFixture(directory, "render.mjs", `
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const input = pathToFileURL(${JSON.stringify(join(directory, "document.html"))});
const output = ${JSON.stringify(path)};
assert.deepEqual(process.argv.slice(2), [
  "--headless",
  "--no-first-run",
  "--disable-background-networking",
  "--no-pdf-header-footer",
  ${JSON.stringify("--user-data-dir=" + join(directory, "chrome"))},
  "--print-to-pdf=" + output,
  input.href,
]);
const html = await readFile(input, "utf8");
assert.ok(html.includes('<h1 class="title">Fixture report</h1><h2>Fixture section</h2>'));
assert.ok(html.includes("<p>Synthetic attachment content.</p>"));
await writeFile(output, ${JSON.stringify(output)});
`);
      const write = writeMessageAttachment(directory, { title, markdown, format: "pdf" }, { rendererExecutable });
      if (valid) assert.equal(await write, path);
      else await assert.rejects(write, { message: "PDF rendering failed." });
      assert.equal(await readFile(path, "utf8"), output);
    });
  }
});

test("the Chrome print path emits a nontrivial PDF from local Markdown", async t => {
  const explicitChrome = process.env.AA_TEST_CHROME;
  const rendererExecutable = explicitChrome ?? macChrome;
  try {
    await access(rendererExecutable, constants.X_OK);
  } catch (error) {
    if (explicitChrome !== undefined) {
      throw new Error(`AA_TEST_CHROME is not executable: ${rendererExecutable}`, { cause: error });
    }
    t.skip("Infrastructure: Chrome unavailable. Set AA_TEST_CHROME to an installed executable.");
    return;
  }

  const directory = await tempDirectory(t);
  const path = await writeMessageAttachment(directory, { title, markdown, format: "pdf" },
    explicitChrome === undefined ? undefined : { rendererExecutable });
  const bytes = await readFile(path);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  assert.ok(bytes.length > 1024, "Chrome printed more than a PDF header");
  assert.match(bytes.subarray(-64).toString(), /%%EOF\s*$/);
});

test("Messages offers private Markdown fallback bytes and deletes the send directory after the receipt", async t => {
  const directory = await tempDirectory(t);
  const capture = join(directory, "captured.md");
  const receipt = join(directory, "receipt.json");
  const owner = "+12025550123";
  const original = "# Fixture report\n\nSynthetic Markdown — café.\n\n";
  const binary = await executableFixture(directory, "imessage.mjs", `
import assert from "node:assert/strict";
import { copyFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";

const args = process.argv.slice(2);
assert.equal(args.length, 10);
assert.deepEqual(args.slice(0, -1), [
  "send", "--to", ${JSON.stringify(owner)},
  "--text=I couldn't format the document. I attached the Markdown.",
  "--service", "imessage", "--no-sms-fallback", "--json", "--file",
]);
const attachment = args.at(-1);
assert.equal(basename(attachment), "iPhone AI Agent.md");
assert.equal((await stat(attachment)).mode & 0o777, 0o600);
assert.equal((await stat(dirname(attachment))).mode & 0o777, 0o700);
await copyFile(attachment, ${JSON.stringify(capture)});
const receipt = { status: "sent" };
await writeFile(${JSON.stringify(receipt)}, JSON.stringify({ attachment, receipt }));
process.stdout.write(JSON.stringify(receipt));
`);
  await macMessages(binary, owner).send("Here is the report.", {
    title, markdown: original, format: "rtf",
  });
  assert.deepEqual(await readFile(capture), Buffer.from(original));
  const sent = JSON.parse(await readFile(receipt, "utf8"));
  assert.deepEqual(sent.receipt, { status: "sent" });
  assert.equal(basename(sent.attachment), "iPhone AI Agent.md");
  await assert.rejects(access(sent.attachment), { code: "ENOENT" });
  await assert.rejects(access(dirname(sent.attachment)), { code: "ENOENT" });
});

test("Messages offers a setup file under its own name with its caption, and sends nothing when that file is not one the assistant made", async t => {
  const directory = await tempDirectory(t);
  const source = join(directory, "made", "connect-macbook.command");
  const capture = join(directory, "captured.command");
  const receipt = join(directory, "receipt.json");
  const owner = "+12025550123";
  const script = "echo a stand-in setup file\n";
  await mkdir(dirname(source));
  await writeFile(source, script, { mode: 0o700 });
  const binary = await executableFixture(directory, "imessage.mjs", `
import assert from "node:assert/strict";
import { copyFile, stat, writeFile } from "node:fs/promises";
import { basename } from "node:path";

const args = process.argv.slice(2);
assert.deepEqual(args.slice(0, -1), ["send", "--to", ${JSON.stringify(owner)}, "--text=Run this on your MacBook.", "--service", "imessage", "--no-sms-fallback", "--json", "--file"]);
const attachment = args.at(-1);
assert.equal(basename(attachment), "connect-macbook.command");
assert.equal((await stat(attachment)).mode & 0o777, 0o700);
await copyFile(attachment, ${JSON.stringify(capture)});
await writeFile(${JSON.stringify(receipt)}, JSON.stringify({ attachment }));
process.stdout.write(JSON.stringify({ status: "sent" }));
`);
  const messages = macMessages(binary, owner);
  await messages.send("Run this on your MacBook.", { title: "connect-macbook.command", format: "file", path: source, caption: "Run this on your MacBook." });
  assert.equal(await readFile(capture, "utf8"), script);
  const sent = JSON.parse(await readFile(receipt, "utf8"));
  await assert.rejects(access(sent.attachment), { code: "ENOENT" }, "the copy that was offered to Messages is deleted after the receipt");
  assert.equal(await readFile(source, "utf8"), script, "the file the assistant keeps is left where it was");
  await rm(receipt);
  for (const path of [join(directory, "made", "connect-studio.command"), join(directory, "imessage.mjs"), "/etc/hosts"]) {
    await assert.rejects(messages.send("Run this on your MacBook.", { title: "x", format: "file", path, caption: "x" }), `a file at ${path} was sent`);
  }
  await assert.rejects(access(receipt), { code: "ENOENT" }, "nothing reached Messages for a file that is missing or is not a setup file");
});

test("Messages effects only reach the native adapter for the current owner in a direct iMessage chat", async t => {
  const directory = await tempDirectory(t);
  const owner = "+12025550123";
  const binary = await executableFixture(directory, "imessage.mjs", `
const [command, , chat] = process.argv.slice(2);
if (command === "group") console.log(JSON.stringify({ service: "iMessage", is_group: chat === "8" }));
else if (command === "history") console.log(JSON.stringify({
  chat_id: Number(chat), id: 41, is_from_me: false, is_group: false,
  sender: chat === "9" ? "+12025550199" : ${JSON.stringify(owner)},
}));
else process.exit(1);
`);
  const calls = [];
  const messages = macMessages(binary, owner, {
    async sendNativeEffect(request) { calls.push(request); return "accepted"; },
  });
  assert.equal(macMessages(binary, owner).sendEffect, undefined);
  const request = { chatId: 7, rowid: 41, text: "You did it!", effect: "confetti" };
  assert.equal(await messages.sendEffect({ ...request, chatId: 8 }), "not-sent");
  assert.equal(await messages.sendEffect({ ...request, chatId: 9 }), "not-sent");
  assert.equal(await messages.sendEffect({ ...request, rowid: 40 }), "not-sent");
  assert.equal(await messages.sendEffect({ ...request, effect: "unknown" }), "not-sent");
  assert.deepEqual(calls, []);
  assert.equal(await messages.sendEffect(request), "accepted");
  assert.deepEqual(calls, [{ ...request, owner, signal: undefined }]);
});
