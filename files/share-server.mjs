import { createServer } from "node:http";
import { shareDigest, tokenPattern } from "./share-store.mjs";

export const shareGatewayHeader = "x-iphone-agent-file-gateway";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
};
const page = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shared file</title>
<style>
body{margin:0;background:#f5f5ee;color:#222720;font:1rem/1.5 system-ui,sans-serif}
p{margin:2rem auto;max-width:30rem;padding:1rem}
iframe{display:block;width:100%;height:100vh;border:0}
iframe[hidden]{display:none}
</style>
<p id="status" role="status">Opening the shared file…</p>
<noscript><p>Open this link in a browser with JavaScript enabled.</p></noscript>
<iframe id="file" title="Shared file" sandbox="allow-scripts" hidden></iframe>
<script>
const status = document.querySelector("#status");
const frame = document.querySelector("#file");
let opening;
async function openLink() {
  const token = location.hash.slice(1);
  history.replaceState(null, "", "/share");
  opening?.abort();
  const controller = new AbortController();
  opening = controller;
  frame.hidden = true;
  frame.removeAttribute("srcdoc");
  status.hidden = false;
  status.textContent = "Opening the shared file…";
  const unavailable = () => {
    if (!controller.signal.aborted) status.textContent = "This link is unavailable. Ask the owner for a new link.";
  };
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) { unavailable(); return; }
  try {
    const result = await fetch("/file", { headers: { Authorization: "Bearer " + token },
      credentials: "omit", cache: "no-store", redirect: "error", signal: controller.signal });
    if (!result.ok) { unavailable(); return; }
    const html = await result.text();
    if (controller.signal.aborted) return;
    frame.srcdoc = html;
    frame.hidden = false;
    status.hidden = true;
  } catch { unavailable(); }
}
addEventListener("hashchange", openLink);
openLink();
</script></html>`;

function reply(res, status, type, body, rules = headers) {
  res.writeHead(status, { ...rules, "Content-Type": type });
  res.end(body);
}

export function createShareServer(store) {
  return createServer((req, res) => {
    if (req.method === "GET" && req.url === "/share") {
      reply(res, 200, "text/html; charset=utf-8", page, { ...headers, [shareGatewayHeader]: "1" });
      return;
    }
    if ((req.method === "GET" || req.method === "HEAD") && req.url === "/file") {
      const authorization = req.headers.authorization;
      const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
      if (tokenPattern.test(token)) {
        let body;
        try { body = store.guestRead(token); } catch {
          reply(res, 503, "text/plain; charset=utf-8", "File temporarily unavailable.");
          return;
        }
        if (body !== undefined) {
          if (req.method === "HEAD") {
            reply(res, 200, "text/html; charset=utf-8", "", { ...headers, "ETag": `"${shareDigest(body)}"` });
            return;
          }
          reply(res, 200, "text/html; charset=utf-8", body, {
            ...headers,
            "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          });
          return;
        }
      }
    }
    reply(res, 404, "text/plain; charset=utf-8", "File unavailable.");
  });
}
