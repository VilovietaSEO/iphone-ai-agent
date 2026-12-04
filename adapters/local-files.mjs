import { execFile } from "node:child_process";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";

const pageSize = 8000;
const mostBytes = 5_000_000;
const searchMs = 15_000;
const mostCandidates = 2000;
const credentialsNotRead = "That file holds credentials, so it is not read.";
const fullPath = "Give a full path, starting with / or ~/.";
const noFolder = "There is no folder at that path.";
const notAllowed = "This Mac did not allow that to be opened. macOS may need to be told that Terminal may access that folder, in System Settings under Privacy & Security, Files and Folders.";
const credentialName = /^(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|keychain-db)|id_(?:rsa|ed25519).*)$/i;
export const isCredentialFilename = name => credentialName.test(name);
export const browserFolders = ["Library/Application Support/Google/Chrome", "Library/Application Support/Safari", "Library/Application Support/Firefox", "Library/Application Support/Microsoft Edge",
  "Library/Application Support/Arc", "Library/Application Support/BraveSoftware/Brave-Browser", "Library/Safari", "Library/Containers/com.apple.Safari"];
const documentKinds = { pdf: "a PDF document", doc: "a Word document", docx: "a Word document", xls: "an Excel workbook", xlsx: "an Excel workbook", ppt: "a PowerPoint presentation",
  pptx: "a PowerPoint presentation", pages: "a Pages document", numbers: "a Numbers spreadsheet", png: "an image", jpg: "an image", jpeg: "an image", gif: "an image", webp: "an image",
  heic: "an image", zip: "a ZIP archive", mp4: "a video", mov: "a video", mp3: "an audio file", wav: "an audio file" };

export const credentialFolders = home => [".ssh", ".gnupg", ".aws", ".config/aa-personal-assistant", "Library/Keychains"].map(name => join(home, name));
export const within = (target, place) => {
  const [inner, outer] = [target, place].map(text => text.toLowerCase());
  return inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep);
};
export const withRealPaths = async places => [...new Set([...places, ...await Promise.all(places.map(place => realpath(place).catch(() => place)))])];
export const placeOf = (given, home) => (given === "~" ? home : given.startsWith("~/") ? join(home, given.slice(2)) : isAbsolute(given) ? resolve(given) : null);

const sized = bytes => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : bytes >= 1000 ? `${Math.round(bytes / 1000)} KB` : `${bytes} bytes`);
const kindOf = file => {
  const ending = extname(file).slice(1).toLowerCase();
  return documentKinds[ending] ?? (ending ? `a .${ending} file` : "a file with no ending");
};
const missing = error => {
  if (["ENOENT", "ENOTDIR", "ELOOP"].includes(error?.code)) return null;
  throw error;
};
const nearest = async file => {
  const rest = [];
  for (let at = file; ; at = dirname(at)) {
    const real = await realpath(at).catch(missing);
    if (real) return join(real, ...rest);
    if (dirname(at) === at) return file;
    rest.unshift(basename(at));
  }
};
const safely = run => async args => {
  try { return await run(args); } catch (error) {
    return { error: ["EACCES", "EPERM"].includes(error?.code) ? notAllowed : "That could not be read on this Mac." };
  }
};

export function createFileTools({ home = homedir(), execute = promisify(execFile), protectedFolders = [] } = {}) {
  const guarded = [...credentialFolders(home), ...protectedFolders, ...browserFolders.map(name => join(home, name))];
  const shown = file => (within(file, home) ? "~" + file.slice(home.length) : file);
  const closed = async () => {
    const places = await withRealPaths(guarded);
    return file => places.some(place => within(file, place)) || isCredentialFilename(basename(file));
  };
  const place = z.string().min(1).max(1024);

  return [
    { name: "files_find",
      schema: z.strictObject({ query: z.string().trim().min(2).max(120).describe("A few words from the name, or what the file is about."),
        within: place.optional().describe("The folder to search in, as a full path or one starting with ~/. The default is the home folder."),
        kind: z.enum(["file", "folder", "any"]).optional().describe("file for files only, folder for folders only. The default is any."),
        contents: z.boolean().optional().describe("True to also look inside documents."),
        limit: z.number().int().min(1).max(50).optional().describe("How many matches to return. The default is 20.") }),
      description: "Search this Mac for files and folders. By default it matches names; with contents true it also looks inside documents. Give a few words from the name, or what the file is about. Returns where each match is, its size and when it last changed, newest first.",
      run: safely(async ({ query, within: given = "~", kind = "any", contents = false, limit = 20 }) => {
        const words = query.replace(/^[-\s]+/, "");
        if (words.length < 2) return { error: "Give at least two letters or digits to search for." };
        const start = placeOf(given, home);
        if (!start) return { error: fullPath };
        const hidden = await closed();
        const root = await realpath(start).catch(missing);
        if (!root || !(await stat(root)).isDirectory()) return { error: noFolder };
        if (hidden(start) || hidden(root)) return { error: "That folder holds credentials, so it is not searched." };
        const lines = text => [...new Set(String(text ?? "").split("\n").filter(line => isAbsolute(line)))];
        const search = async (program, args) => {
          try { return lines((await execute(program, args, { timeout: searchMs, maxBuffer: 8_000_000, shell: false, windowsHide: true })).stdout); } catch (error) { return lines(error?.stdout); }
        };
        let found = await search("/usr/bin/mdfind", ["-onlyin", root, ...(contents ? [] : ["-name"]), words]);
        const slower = !found.length;
        if (slower) {
          found = await search("/usr/bin/find", [root, "-mindepth", "1", "-maxdepth", "6", "(", "-name", "node_modules", "-o", "-name", ".git", ")", "-prune", "-o",
            ...(kind === "any" ? [] : ["-type", kind === "file" ? "f" : "d"]), "-iname", `*${words.replace(/[\\*?[\]]/g, "\\$&")}*`, "-print"]);
        }
        const matches = (await Promise.all(found.slice(0, mostCandidates).map(async file => {
          const real = await realpath(file).catch(() => null);
          if (!real || hidden(file) || hidden(real)) return null;
          const info = await stat(real).catch(() => null);
          const is = info?.isDirectory() ? "folder" : info?.isFile() ? "file" : null;
          if (!is || (kind !== "any" && kind !== is)) return null;
          return { path: shown(file), kind: is, ...(is === "file" ? { bytes: info.size } : {}), modified: info.mtime.toISOString(), changed: info.mtimeMs };
        }))).filter(Boolean).sort((a, b) => b.changed - a.changed);
        return { query: words, within: shown(start), matches: matches.slice(0, limit).map(({ changed, ...match }) => match),
          ...(matches.length > limit ? { more: `${matches.length - limit} more matched. Give more exact words, a folder to search in, or a higher limit.` } : {}),
          ...(slower ? { note: "Spotlight found nothing, so the slower name search was used. It looks at names only, six folders deep." } : {}) };
      }) },
    { name: "files_list",
      schema: z.strictObject({ path: place.describe("The folder, as a full path or one starting with ~/."),
        limit: z.number().int().min(1).max(200).optional().describe("How many entries to return. The default is 100.") }),
      description: "List what is in one folder on this Mac: each file and folder with its size and when it last changed.",
      run: safely(async ({ path: given, limit = 100 }) => {
        const start = placeOf(given, home);
        if (!start) return { error: fullPath };
        const hidden = await closed();
        const root = await realpath(start).catch(missing);
        const info = root ? await stat(root).catch(missing) : null;
        if (!info) return { error: noFolder };
        if (hidden(start) || hidden(root)) return { error: "That folder holds credentials, so it is not listed." };
        if (!info.isDirectory()) return { error: "That is a file. Read it with files_read." };
        const kept = (await Promise.all((await readdir(root, { withFileTypes: true })).map(async entry => {
          const real = entry.isSymbolicLink() ? await realpath(join(root, entry.name)).catch(() => null) : join(root, entry.name);
          if (!real || hidden(join(start, entry.name)) || hidden(real)) return null;
          const linked = entry.isSymbolicLink() ? await stat(real).catch(() => null) : entry;
          const kind = linked?.isDirectory() ? "folder" : linked?.isFile() ? "file" : null;
          return kind ? { name: entry.name, real, kind } : null;
        }))).filter(Boolean).sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
        const entries = await Promise.all(kept.slice(0, limit).map(async ({ name, real, kind }) => {
          const details = await stat(real).catch(() => null);
          return { name, kind, ...(kind === "file" && details ? { bytes: details.size } : {}), ...(details ? { modified: details.mtime.toISOString() } : {}) };
        }));
        return { path: shown(start), entries, ...(kept.length > limit ? { more: `${kept.length - limit} more are in this folder. Ask for a higher limit, or look for one by name with files_find.` } : {}) };
      }) },
    { name: "files_read",
      schema: z.strictObject({ path: place.describe("The file, as a full path or one starting with ~/."),
        page: z.number().int().min(1).max(10_000).optional().describe("Which page of the file, from 1. A page is 8,000 characters.") }),
      description: "Read a text file on this Mac, a page at a time. It reads plain text, code, Markdown, CSV and similar; for a PDF or an Office document it says so and gives the file's details.",
      run: safely(async ({ path: given, page = 1 }) => {
        const start = placeOf(given, home);
        if (!start) return { error: fullPath };
        const hidden = await closed();
        if (hidden(start)) return { error: credentialsNotRead };
        const real = await nearest(start);
        if (hidden(real)) return { error: credentialsNotRead };
        const info = await stat(real).catch(missing);
        if (!info) return { error: "There is no file at that path." };
        if (info.isDirectory()) return { error: "That is a folder. List it with files_list." };
        if (!info.isFile()) return { error: "That is not an ordinary file, so it is not read." };
        const details = { path: shown(start), kind: kindOf(real).replace(/^an? /, ""), bytes: info.size, modified: info.mtime.toISOString() };
        if (info.size > mostBytes) return { error: `That is ${kindOf(real)} of ${sized(info.size)}. A file over 5 MB is not read here.`, ...details };
        const data = await readFile(real);
        const head = data.subarray(0, pageSize);
        if (head.includes(0) || head.subarray(0, 5).toString("latin1") === "%PDF-") {
          return { error: `That is ${kindOf(real)} of ${sized(info.size)}, not plain text, so it is not read here.`, ...details };
        }
        const content = data.toString("utf8");
        const pages = Math.max(1, Math.ceil(content.length / pageSize));
        if (page > pages) return { error: `That file has ${pages} ${pages === 1 ? "page" : "pages"}.` };
        return { path: shown(start), page, pages, content: content.slice((page - 1) * pageSize, page * pageSize) };
      }) },
  ];
}
