import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { createFileTools } from "./adapters/local-files.mjs";

const day = date => new Date(`${date}T12:00:00Z`);
const credentialsNotRead = { error: "That file holds credentials, so it is not read." };

async function mac(t, { spotlight = () => "", slower = () => "" } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "aa-files-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const home = join(base, "home");
  const data = join(base, "data");
  const put = async (file, content, changed = "2026-11-01") => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
    await utimes(file, day(changed), day(changed));
    return file;
  };
  const ran = [];
  const tools = createFileTools({ home, protectedFolders: [data], execute: async (program, args, options) => {
    ran.push({ program, args, options });
    const printed = await (program === "/usr/bin/mdfind" ? spotlight : slower)(args);
    return { stdout: Array.isArray(printed) ? printed.join("\n") + "\n" : printed, stderr: "" };
  } });
  const call = (name, args) => {
    const tool = tools.find(item => item.name === name);
    const parsed = tool.schema.safeParse(args);
    return parsed.success ? tool.run(parsed.data) : { invalid: true };
  };
  await mkdir(home, { recursive: true });
  await mkdir(data);
  return { base, home, data, put, ran, tools, call };
}

test("the three file tools carry their descriptions, refuse unknown arguments and carry no write flag", async t => {
  const { tools } = await mac(t);
  assert.deepEqual(tools.map(tool => [tool.name, tool.description]), [
    ["files_find", "Search this Mac for files and folders. By default it matches names; with contents true it also looks inside documents. Give a few words from the name, or what the file is about. Returns where each match is, its size and when it last changed, newest first."],
    ["files_list", "List what is in one folder on this Mac: each file and folder with its size and when it last changed."],
    ["files_read", "Read a text file on this Mac, a page at a time. It reads plain text, code, Markdown, CSV and similar; for a PDF or an Office document it says so and gives the file's details."],
  ]);
  for (const tool of tools) {
    assert.deepEqual([tool.write, tool.outward], [undefined, undefined], tool.name);
    assert.equal(tool.schema.safeParse({ query: "budget", path: "~/notes", extra: 1 }).success, false, tool.name);
  }
  assert.equal(createFileTools().length, 3, "the real home folder and the real programs are the defaults");
});

test("a name search asks Spotlight with an argument list and returns each match with its place, kind, size and time, newest first", async t => {
  const found = [];
  const { base, home, put, ran, call } = await mac(t, { spotlight: () => found });
  found.push(await put(join(home, "Documents", "budget-2025.csv"), "a,b\n1,2\n", "2025-12-30"), await put(join(home, "Desktop", "Budget notes.md"), "Spend less.\n", "2026-11-20"),
    await put(join(home, "Documents", "Budget", "plan.txt"), "x", "2026-03-01").then(dirname), await put(join(base, "shared", "budget.txt"), "outside the home folder", "2026-06-15"),
    join(home, "Documents", "budget-gone.csv"));
  await utimes(join(home, "Documents", "Budget"), day("2026-03-02"), day("2026-03-02"));

  assert.deepEqual(await call("files_find", { query: "budget" }), { query: "budget", within: "~", matches: [
    { path: "~/Desktop/Budget notes.md", kind: "file", bytes: 12, modified: "2026-11-20T12:00:00.000Z" },
    { path: join(base, "shared", "budget.txt"), kind: "file", bytes: 23, modified: "2026-06-15T12:00:00.000Z" },
    { path: "~/Documents/Budget", kind: "folder", modified: "2026-03-02T12:00:00.000Z" },
    { path: "~/Documents/budget-2025.csv", kind: "file", bytes: 8, modified: "2025-12-30T12:00:00.000Z" },
  ] });
  assert.deepEqual([ran[0].program, ran[0].args], ["/usr/bin/mdfind", ["-onlyin", home, "-name", "budget"]], "the query stays one argument and no shell reads it");
  assert.deepEqual([ran[0].options.shell, ran[0].options.timeout], [false, 15_000]);
  assert.equal(ran.length, 1, "the slower search is not run when Spotlight answers");

  assert.deepEqual((await call("files_find", { query: "budget", kind: "folder" })).matches.map(match => match.path), ["~/Documents/Budget"]);
  assert.deepEqual((await call("files_find", { query: "budget", kind: "file", within: "~/Documents" })).within, "~/Documents");
  assert.deepEqual(ran.at(-1).args, ["-onlyin", join(home, "Documents"), "-name", "budget"]);
  assert.deepEqual((await call("files_find", { query: "budget", within: join(base, "shared") })).within, join(base, "shared"));
  assert.deepEqual(await call("files_find", { query: "-live; rm -rf ~ $(whoami)" }).then(result => [result.query, ran.at(-1).args]),
    ["live; rm -rf ~ $(whoami)", ["-onlyin", home, "-name", "live; rm -rf ~ $(whoami)"]], "a leading hyphen is dropped so the query is never read as an option");
  const asked = ran.length;
  assert.match((await call("files_find", { query: "---" })).error, /at least two/);
  assert.match((await call("files_find", { query: "budget", within: "Documents" })).error, /full path/);
  assert.match((await call("files_find", { query: "budget", within: "~/Nowhere" })).error, /no folder/);
  assert.match((await call("files_find", { query: "budget", within: join(home, "Desktop", "Budget notes.md") })).error, /no folder/);
  for (const args of [{ query: "b" }, { query: "b".repeat(121) }, { query: "budget", limit: 51 }, { query: "budget", limit: 0 }, { query: "budget", kind: "link" }, {}]) {
    assert.deepEqual(await call("files_find", args), { invalid: true });
  }
  assert.equal(ran.length, asked, "a refused search runs nothing");
});

test("with contents true the plain query goes to Spotlight, which also looks inside documents", async t => {
  const { home, put, ran, call } = await mac(t, { spotlight: args => (args.includes("-name") ? [] : [join(home, "Documents", "minutes.txt")]) });
  await put(join(home, "Documents", "minutes.txt"), "We agreed the quarterly numbers.\n");
  assert.deepEqual((await call("files_find", { query: "quarterly numbers", contents: true })).matches.map(match => match.path), ["~/Documents/minutes.txt"]);
  assert.deepEqual(ran.map(item => [item.program, item.args]), [["/usr/bin/mdfind", ["-onlyin", home, "quarterly numbers"]]]);
});

test("when Spotlight returns nothing or fails, the slower name search runs under the folder six levels deep and the result says so", async t => {
  let spotlight = () => "";
  const { home, put, ran, call } = await mac(t, { spotlight: args => spotlight(args), slower: () => [join(home, "Projects", "site", "Invoice [draft].txt"), join(home, "Projects", "invoices")] });
  await put(join(home, "Projects", "site", "Invoice [draft].txt"), "Total: 40\n", "2026-10-01");
  await put(join(home, "Projects", "invoices", "one.txt"), "1");
  await utimes(join(home, "Projects", "invoices"), day("2026-10-05"), day("2026-10-05"));
  const note = "Spotlight found nothing, so the slower name search was used. It looks at names only, six folders deep.";

  assert.deepEqual(await call("files_find", { query: "invoice" }), { query: "invoice", within: "~", matches: [
    { path: "~/Projects/invoices", kind: "folder", modified: "2026-10-05T12:00:00.000Z" },
    { path: "~/Projects/site/Invoice [draft].txt", kind: "file", bytes: 10, modified: "2026-10-01T12:00:00.000Z" },
  ], note });
  assert.deepEqual(ran.map(item => item.program), ["/usr/bin/mdfind", "/usr/bin/find"]);
  assert.deepEqual(ran[1].args, [home, "-mindepth", "1", "-maxdepth", "6", "(", "-name", "node_modules", "-o", "-name", ".git", ")", "-prune", "-o", "-iname", "*invoice*", "-print"]);
  assert.deepEqual([ran[1].options.shell, ran[1].options.timeout], [false, 15_000]);

  spotlight = () => { throw Object.assign(new Error("mdfind: the Spotlight server is disabled"), { code: 1, stdout: "", stderr: "" }); };
  const afterFailure = await call("files_find", { query: "invoice [draft]*", kind: "file", within: "~/Projects", contents: true });
  assert.deepEqual([afterFailure.matches.map(match => match.path), afterFailure.note], [["~/Projects/site/Invoice [draft].txt"], note]);
  assert.deepEqual(ran.at(-1).args, [join(home, "Projects"), "-mindepth", "1", "-maxdepth", "6", "(", "-name", "node_modules", "-o", "-name", ".git", ")", "-prune", "-o",
    "-type", "f", "-iname", "*invoice \\[draft\\]\\**", "-print"], "the characters a name pattern would read are matched as themselves");
  assert.deepEqual(ran.at(-1).args.slice(-5, -3), ["-type", "f"]);
  assert.deepEqual((await call("files_find", { query: "invoice", kind: "folder" })).matches.map(match => match.path), ["~/Projects/invoices"]);
  assert.deepEqual(ran.at(-1).args.slice(-5, -3), ["-type", "d"]);
});

test("a slower search that is stopped partway still returns what it had found", async t => {
  const { home, put, call } = await mac(t, { slower: () => { throw Object.assign(new Error("timed out"), { killed: true, signal: "SIGTERM", stdout: `${join(home, "notes", "plan.md")}\n` }); } });
  await put(join(home, "notes", "plan.md"), "Plan\n");
  assert.deepEqual((await call("files_find", { query: "plan" })).matches.map(match => match.path), ["~/notes/plan.md"]);
});

test("matches beyond the limit are cut from the newest down, and the result says how many more there were", async t => {
  const found = [];
  const { home, put, call } = await mac(t, { spotlight: () => found });
  for (let index = 1; index <= 25; index++) found.push(await put(join(home, "reports", `report-${String(index).padStart(2, "0")}.txt`), "r", `2026-10-${String(index).padStart(2, "0")}`));
  const usual = await call("files_find", { query: "report" });
  assert.deepEqual([usual.matches.length, usual.matches[0].path, usual.matches.at(-1).path], [20, "~/reports/report-25.txt", "~/reports/report-06.txt"]);
  assert.equal(usual.more, "5 more matched. Give more exact words, a folder to search in, or a higher limit.");
  const three = await call("files_find", { query: "report", limit: 3 });
  assert.deepEqual([three.matches.map(match => match.path), three.more.startsWith("22 more matched.")], [["~/reports/report-25.txt", "~/reports/report-24.txt", "~/reports/report-23.txt"], true]);
  assert.equal((await call("files_find", { query: "report", limit: 50 })).more, undefined);
});

async function guardedMac(t, options) {
  const made = await mac(t, options);
  const { home, data, put } = made;
  const secret = [
    await put(join(home, ".ssh", "config"), "Host example\n"), await put(join(home, ".ssh", "id_ed25519"), "made-up private key\n"), await put(join(home, ".gnupg", "trustdb.gpg"), "x"),
    await put(join(home, ".aws", "credentials"), "[default]\n"), await put(join(home, "Library", "Keychains", "login.keychain-db"), "x"),
    await put(join(home, ".config", "aa-personal-assistant", "env"), "MADE_UP=1\n"), await put(join(data, "servers.json"), "{}\n"), await put(join(data, "skills", "mine", "SKILL.md"), "x"),
    await put(join(home, "Library", "Application Support", "Google", "Chrome", "Default", "Cookies"), "x"), await put(join(home, "Library", "Application Support", "Safari", "History.db"), "x"),
    await put(join(home, "Library", "Application Support", "Firefox", "Profiles", "a.default", "logins.json"), "{}"), await put(join(home, "Library", "Application Support", "Microsoft Edge", "Default", "Login Data"), "x"),
    await put(join(home, "Library", "Application Support", "Arc", "User Data", "Default", "Cookies"), "x"), await put(join(home, "Library", "Application Support", "BraveSoftware", "Brave-Browser", "Default", "Cookies"), "x"),
  ];
  const named = [];
  for (const name of [".env", ".env.production", "server.pem", "deploy.key", "signing.p12", "old.keychain-db", "id_rsa", "id_rsa.pub", "id_ed25519_work", "SERVER.PEM.bak.pem"]) named.push(await put(join(home, "project", name), "made up\n"));
  const open = [await put(join(home, "project", "README.md"), "Read me.\n"), await put(join(home, "project", "environment.md"), "Not a secret.\n"), await put(join(home, ".config", "git", "ignore"), "node_modules\n"),
    await put(join(home, "Library", "Application Support", "Notes", "list.txt"), "milk\n")];
  await symlink(join(home, ".ssh"), join(home, "project", "keys"));
  await symlink(join(home, ".ssh", "config"), join(home, "project", "ssh-settings.txt"));
  await symlink(join(data, "servers.json"), join(home, "project", "servers.txt"));
  await symlink(join(home, "project", "README.md"), join(home, "project", "linked-readme.md"));
  const linked = [join(home, "project", "keys"), join(home, "project", "keys", "config"), join(home, "project", "ssh-settings.txt"), join(home, "project", "servers.txt")];
  return { ...made, secret, named, linked, open };
}

test("nothing in a credential store, the assistant's own folders or a browser profile, and no file named like a credential, comes back from a search", async t => {
  const found = [];
  const { home, data, secret, named, linked, open, call } = await guardedMac(t, { spotlight: () => found, slower: () => found });
  found.push(...secret, ...named, ...linked, ...open, join(home, ".ssh"), join(home, ".aws"), data, join(home, ".config", "aa-personal-assistant"), join(home, "project", "linked-readme.md"));
  const everything = await call("files_find", { query: "anything at all", limit: 50 });
  assert.deepEqual(everything.matches.map(match => match.path).sort(),
    ["~/.config/git/ignore", "~/Library/Application Support/Notes/list.txt", "~/project/README.md", "~/project/environment.md", "~/project/linked-readme.md"]);
  assert.equal(everything.more, undefined, "what is left out is not counted as more");
  for (const within of ["~/.ssh", "~/.aws", "~/.gnupg", "~/Library/Keychains", "~/.config/aa-personal-assistant", data, join(data, "skills"), "~/Library/Application Support/Google/Chrome/Default", "~/project/keys"]) {
    assert.deepEqual(await call("files_find", { query: "config", within }), { error: "That folder holds credentials, so it is not searched." }, within);
  }
});

test("a folder is listed folders first and then files by name, with sizes and times, leaving protected places and credential files out without a word", async t => {
  const { base, home, data, put, call } = await guardedMac(t);
  await put(join(home, "project", "src", "index.js"), "export {};\n");
  await put(join(home, "project", "Assets", "logo.svg"), "<svg/>");
  await utimes(join(home, "project", "src"), day("2026-09-01"), day("2026-09-01"));
  await utimes(join(home, "project", "Assets"), day("2026-09-02"), day("2026-09-02"));
  assert.deepEqual(await call("files_list", { path: "~/project" }), { path: "~/project", entries: [
    { name: "Assets", kind: "folder", modified: "2026-09-02T12:00:00.000Z" },
    { name: "src", kind: "folder", modified: "2026-09-01T12:00:00.000Z" },
    { name: "environment.md", kind: "file", bytes: 14, modified: "2026-11-01T12:00:00.000Z" },
    { name: "linked-readme.md", kind: "file", bytes: 9, modified: "2026-11-01T12:00:00.000Z" },
    { name: "README.md", kind: "file", bytes: 9, modified: "2026-11-01T12:00:00.000Z" },
  ] });
  const names = async path => (await call("files_list", { path })).entries.map(entry => entry.name);
  assert.deepEqual(await names("~"), [".config", "Library", "project"], "the credential folders in the home folder are not shown");
  assert.deepEqual(await names(join(home, ".config")), ["git"]);
  assert.deepEqual(await names("~/Library"), ["Application Support"]);
  assert.deepEqual(await names("~/Library/Application Support"), ["BraveSoftware", "Google", "Notes"]);
  assert.deepEqual([await names("~/Library/Application Support/Google"), await names("~/Library/Application Support/BraveSoftware")], [[], []], "the folder above a browser's profiles is shown, the profiles are not");
  assert.deepEqual(await names(base), ["home"], "the assistant's data folder is not shown");
  for (const path of ["~/.ssh", "~/.gnupg", "~/.aws", "~/Library/Keychains", "~/.config/aa-personal-assistant", data, join(data, "skills", "mine"), "~/Library/Application Support/Firefox/Profiles", "~/project/keys"]) {
    assert.deepEqual(await call("files_list", { path }), { error: "That folder holds credentials, so it is not listed." }, path);
  }

  const two = await call("files_list", { path: "~/project", limit: 2 });
  assert.deepEqual([two.entries.map(entry => entry.name), two.more], [["Assets", "src"], "3 more are in this folder. Ask for a higher limit, or look for one by name with files_find."]);
  assert.match((await call("files_list", { path: "~/project/README.md" })).error, /That is a file/);
  assert.match((await call("files_list", { path: "~/nowhere" })).error, /no folder/);
  assert.match((await call("files_list", { path: "project" })).error, /full path/);
  for (const args of [{ path: "~/project", limit: 201 }, { path: "" }, {}]) assert.deepEqual(await call("files_list", args), { invalid: true });
});

test("a text file is read a page at a time, and a file that is too large, not text, a folder or missing is refused with its size and kind", async t => {
  const { base, home, put, ran, call } = await mac(t);
  await put(join(home, "notes", "long.md"), "a".repeat(8000) + "b".repeat(8000) + "c".repeat(100), "2026-08-08");
  await put(join(home, "notes", "data.csv"), "name,amount\nrent,1200\n");
  await put(join(base, "shared", "outside.txt"), "Outside the home folder.\n");
  await put(join(home, "notes", "empty.txt"), "");
  assert.deepEqual(await call("files_read", { path: "~/notes/data.csv" }), { path: "~/notes/data.csv", page: 1, pages: 1, content: "name,amount\nrent,1200\n" });
  const second = await call("files_read", { path: join(home, "notes", "long.md"), page: 2 });
  assert.deepEqual([second.path, second.page, second.pages, second.content], ["~/notes/long.md", 2, 3, "b".repeat(8000)]);
  assert.equal((await call("files_read", { path: "~/notes/long.md", page: 3 })).content, "c".repeat(100));
  assert.deepEqual(await call("files_read", { path: "~/notes/long.md", page: 4 }), { error: "That file has 3 pages." });
  assert.equal((await call("files_read", { path: join(base, "shared", "outside.txt") })).content, "Outside the home folder.\n");
  assert.deepEqual(await call("files_read", { path: "~/notes/empty.txt" }), { path: "~/notes/empty.txt", page: 1, pages: 1, content: "" });

  await put(join(home, "notes", "huge.log"), Buffer.alloc(5_000_001, 97), "2026-07-07");
  await put(join(home, "notes", "most.log"), Buffer.alloc(5_000_000, 97));
  await put(join(home, "Documents", "Contract.pdf"), "%PDF-1.7\nplain enough to pass for text\n", "2026-05-05");
  await put(join(home, "Documents", "Offer.docx"), Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.alloc(2000)]));
  await put(join(home, "Documents", "photo.png"), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]));
  await put(join(home, "Documents", "late-zero"), Buffer.concat([Buffer.alloc(7999, 97), Buffer.from([0])]));
  await put(join(home, "Documents", "zero-after-first-page.txt"), Buffer.concat([Buffer.alloc(8000, 97), Buffer.from([0])]));
  assert.deepEqual(await call("files_read", { path: "~/notes/huge.log" }), { error: "That is a .log file of 5.0 MB. A file over 5 MB is not read here.",
    path: "~/notes/huge.log", kind: ".log file", bytes: 5_000_001, modified: "2026-07-07T12:00:00.000Z" });
  assert.equal((await call("files_read", { path: "~/notes/most.log" })).pages, 625, "a file of exactly 5 MB is read");
  assert.deepEqual(await call("files_read", { path: "~/Documents/Contract.pdf" }), { error: "That is a PDF document of 39 bytes, not plain text, so it is not read here.",
    path: "~/Documents/Contract.pdf", kind: "PDF document", bytes: 39, modified: "2026-05-05T12:00:00.000Z" });
  const offer = await call("files_read", { path: "~/Documents/Offer.docx" });
  assert.deepEqual([offer.error, offer.kind, offer.bytes], ["That is a Word document of 2 KB, not plain text, so it is not read here.", "Word document", 2004]);
  assert.equal((await call("files_read", { path: "~/Documents/photo.png" })).error, "That is an image of 12 bytes, not plain text, so it is not read here.");
  assert.equal((await call("files_read", { path: "~/Documents/late-zero" })).error, "That is a file with no ending of 8 KB, not plain text, so it is not read here.");
  assert.equal((await call("files_read", { path: "~/Documents/zero-after-first-page.txt" })).pages, 2, "only the first 8,000 bytes decide whether a file is text");

  assert.deepEqual(await call("files_read", { path: "~/notes" }), { error: "That is a folder. List it with files_list." });
  assert.deepEqual(await call("files_read", { path: "~/notes/missing.txt" }), { error: "There is no file at that path." });
  assert.deepEqual(await call("files_read", { path: "~/notes/data.csv/inside" }), { error: "There is no file at that path." });
  assert.deepEqual(await call("files_read", { path: "notes/data.csv" }), { error: "Give a full path, starting with / or ~/." });
  for (const args of [{ path: "~/notes/data.csv", page: 0 }, { path: "~/notes/data.csv", write: true }, {}]) assert.deepEqual(await call("files_read", args), { invalid: true });
  assert.deepEqual(ran, [], "listing and reading run no program");
  assert.equal(await readFile(join(home, "notes", "data.csv"), "utf8"), "name,amount\nrent,1200\n");
});

test("a credential file is never read, by its name, by where it is, through two dots or through a link into a protected place", async t => {
  const { home, data, secret, named, linked, open, call } = await guardedMac(t);
  for (const path of [...secret, ...named, ...linked]) assert.deepEqual(await call("files_read", { path }), credentialsNotRead, path);
  for (const path of ["~/.ssh/config", "~/.ssh/known_hosts", "~/.aws/config", "~/project/keys/config", "~/project/keys/missing", "~/project/../.ssh/config", "~/project/.env", "~/project/.ENV.local", "~/project/missing.pem",
    "~/.config/aa-personal-assistant/env", join(data, "usage", "2026-12.jsonl"), join(home, "Library", "Application Support", "Google", "Chrome", "Local State")]) {
    assert.deepEqual(await call("files_read", { path }), credentialsNotRead, path);
  }
  for (const path of open) assert.equal(typeof (await call("files_read", { path })).content, "string", path);
  assert.equal((await call("files_read", { path: "~/project/linked-readme.md" })).content, "Read me.\n", "a link to an ordinary file is followed");
  assert.equal((await call("files_read", { path: "~/project/environment.md" })).content, "Not a secret.\n", "a name that only resembles a credential file is read");
});
