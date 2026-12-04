import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isCredentialFilename } from "../adapters/local-files.mjs";

const mime = new Map(Object.entries({
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".avif": "image/avif", ".gif": "image/gif", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2",
}));

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server.address().port;
}

function closeServer(server) {
  return new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

async function staticFile(root, incoming, closed) {
  if (!incoming?.startsWith("/") || incoming.startsWith("//")) return null;
  const url = new URL(incoming, "http://127.0.0.1");
  const names = decodeURIComponent(url.pathname).split("/").filter(Boolean);
  if (names.some(name => name.startsWith(".") || name.includes("\\") || isCredentialFilename(name))) return null;
  const named = url.pathname.endsWith("/") ? join(root, ...names, "index.html") : join(root, ...names);
  const file = await realpath(named).catch(() => null);
  if (!file || file !== named || !file.startsWith(root + sep) || closed?.(file)) return null;
  const type = mime.get(extname(file).toLowerCase());
  const info = type ? await stat(file).catch(() => null) : null;
  if (!info?.isFile() || info.size > 15_000_000) return null;
  return { file, type };
}

export async function startStaticPreview(root, closed) {
  const server = createServer(async (request, response) => {
    try {
      if (!["GET", "HEAD"].includes(request.method)) return response.writeHead(405).end();
      const found = await staticFile(root, request.url, closed);
      if (!found) return response.writeHead(404).end();
      response.writeHead(200, { "Content-Type": found.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
      if (request.method === "HEAD") return response.end();
      const body = createReadStream(found.file);
      body.once("error", () => response.destroy());
      response.once("close", () => body.destroy());
      body.pipe(response);
    } catch { response.writeHead(400).end(); }
  });
  const port = await listen(server);
  return { origin: `http://127.0.0.1:${port}`, close: () => closeServer(server) };
}

export async function startPreviewDenyProxy() {
  const server = createServer((_request, response) => { response.writeHead(403).end(); });
  server.on("connect", (_request, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());
  const port = await listen(server);
  return { address: `http://127.0.0.1:${port}`, close: () => closeServer(server) };
}

export async function startNextPreview({ root, npm, env, route }) {
  const reservation = createServer();
  const port = await listen(reservation);
  await closeServer(reservation);
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(npm, ["run", "dev", "--", "--hostname", "127.0.0.1", "--port", String(port)],
    { cwd: root, env, detached: true, stdio: "ignore" });
  let stopped = false;
  const exited = new Promise(resolve => {
    const noteExit = () => { stopped = true; resolve(true); };
    child.once("error", noteExit);
    child.once("exit", noteExit);
  });
  const kill = signal => {
    if (child.pid) {
      try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== "ESRCH") throw error; }
    }
  };
  const close = async () => {
    kill("SIGTERM");
    await Promise.race([exited, delay(1000)]);
    kill("SIGKILL");
  };
  try {
    const readyBy = Date.now() + 45_000;
    while (!stopped && Date.now() < readyBy) {
      try {
        const response = await fetch(origin + route, { redirect: "manual", signal: AbortSignal.timeout(3000) });
        await response.body?.cancel();
        if (!stopped) return { origin, close };
      } catch { /* The process can still be compiling its first route. */ }
      await Promise.race([exited, delay(300)]);
    }
    throw new Error("Next.js did not start on its local preview port.");
  } catch (error) {
    await close();
    throw error;
  }
}
