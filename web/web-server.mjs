import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { z } from "zod";
import { createGoogleSignIn } from "./google-sign-in.mjs";

const flowCookie = "__Host-agent-flow";
const sessionCookie = "__Host-agent-session";
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
const expired = name => cookie(name, "", 0);
const cookieValue = (request, name) => {
  const prefix = name + "=";
  const value = request.headers.cookie?.split(/; */).find(item => item.startsWith(prefix))?.slice(prefix.length);
  return /^[A-Za-z0-9_-]{43}$/.test(value ?? "") ? value : null;
};

const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/app.css", ["app.css", "text/css; charset=utf-8"]],
  ["/manifest.webmanifest", ["manifest.webmanifest", "application/manifest+json"]],
  ["/sw.js", ["sw.js", "text/javascript; charset=utf-8"]],
  ["/offline.html", ["offline.html", "text/html; charset=utf-8"]],
  ["/icon-192.png", ["icon-192.png", "image/png"]],
  ["/icon-512.png", ["../../docs/media/iphone-agent-mark.png", "image/png"]],
]);

const signIn = z.strictObject({ code: z.string().regex(/^[A-Za-z0-9_-]{24}$/).optional() });
const message = z.strictObject({ id: z.uuid(), text: z.string().trim().min(1).max(4000) });
const reminder = z.strictObject({ id: z.uuid(), text: z.string().trim().min(1).max(500), dueAt: z.number().int() });

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request, schema) {
  if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    throw new RequestError(415, "Send a JSON request.");
  }
  const limit = 20_000;
  if (Number(request.headers["content-length"]) > limit) throw new RequestError(413, "That request is too large.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      throw new RequestError(413, "That request is too large.");
    }
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* Fall through to validation. */ }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new RequestError(400, "Check the fields and try again.");
  return parsed.data;
}

function secureHeaders(response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Strict-Transport-Security", "max-age=31536000");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  response.setHeader("X-Frame-Options", "DENY");
}

function json(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

function redirect(response, location, cookies) {
  response.writeHead(303, { Location: location, "Set-Cookie": cookies });
  response.end();
}

export function createWebServer({ config, store, google = createGoogleSignIn(config), wake, connectGmail, log = () => {} }) {
  const sendConflict = (response, result) => result.conflict ? json(response, 409, { error: "That request ID has already been used." })
    : result.full ? json(response, 429, { error: "The queue is full. Try again shortly." }) : json(response, 202, result);

  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, maxHeaderSize: 8192 }, async (request, response) => {
    secureHeaders(response);
    try {
      if (!request.url?.startsWith("/") || request.url.startsWith("//")) throw new RequestError(400, "Invalid request URL.");
      const url = new URL(request.url, config.origin);
      if (url.origin !== config.origin) throw new RequestError(400, "Invalid request URL.");
      const { pathname } = url;
      const { method } = request;
      const asset = method === "GET" && assets.get(pathname);
      if (asset) {
        const [name, type] = asset;
        const content = await readFile(new URL(`./public/${name}`, import.meta.url));
        response.writeHead(200, { "Content-Type": type });
        response.end(content);
        return;
      }
      if (method === "POST" && request.headers.origin !== config.origin) throw new RequestError(403, "That request came from a different site.");

      const browserSession = cookieValue(request, sessionCookie);
      const current = store.session(browserSession);
      if (method === "GET" && pathname === "/api/session") {
        return json(response, 200, {
          signedIn: Boolean(current), setupRequired: !store.hasOwner(),
          ...(current ? { email: current.email, gmailEnabled: Boolean(connectGmail) } : {}),
        });
      }
      if (method === "POST" && pathname === "/auth/google/start") {
        const { code } = await readJson(request, signIn);
        const flow = await google.begin();
        const result = store.beginFlow(flow, code);
        if (result.error) return json(response, 403, { error: result.error });
        const previous = cookieValue(request, flowCookie);
        if (previous) store.takeFlow(previous);
        response.setHeader("Set-Cookie", cookie(flowCookie, result.handle, result.lifetime));
        return json(response, 200, { url: flow.url });
      }
      if (method === "GET" && pathname === "/auth/google/callback") {
        const flow = store.takeFlow(cookieValue(request, flowCookie));
        const clearFlow = expired(flowCookie);
        if (!flow || url.searchParams.get("state") !== flow.state) return redirect(response, "/?sign-in=expired", clearFlow);
        let identity;
        try {
          identity = await google.finish(url, flow);
        } catch {
          return redirect(response, "/?sign-in=failed", clearFlow);
        }
        const session = store.createSession(identity, flow);
        if (!session) return redirect(response, "/?sign-in=owner", clearFlow);
        store.logout(browserSession);
        return redirect(response, "/", [clearFlow, cookie(sessionCookie, session.session, session.lifetime)]);
      }
      if (method === "POST" && pathname === "/api/logout") {
        store.logout(browserSession);
        response.setHeader("Set-Cookie", [expired(sessionCookie), expired(flowCookie)]);
        store.takeFlow(cookieValue(request, flowCookie));
        return json(response, 200, { signedIn: false });
      }
      if (!pathname.startsWith("/api/")) throw new RequestError(404, "Page not found.");
      if (!current) throw new RequestError(401, "Sign in to continue.");
      if (method === "GET" && pathname === "/api/messages") {
        const cursor = url.searchParams.get("after");
        const after = cursor === null ? null : Number(cursor);
        if (after !== null && (!/^\d+$/.test(cursor) || !Number.isSafeInteger(after))) throw new RequestError(400, "Invalid message cursor.");
        return json(response, 200, store.timeline(after));
      }
      if (method === "POST" && pathname === "/api/messages") {
        const { id, text } = await readJson(request, message);
        if (!store.session(browserSession)) throw new RequestError(401, "Sign in to continue.");
        const result = store.enqueue(id, text);
        if (result.id) wake?.();
        return sendConflict(response, result);
      }
      if (method === "GET" && pathname === "/api/reminders") return json(response, 200, { reminders: store.reminders() });
      if (method === "POST" && pathname === "/api/reminders") {
        const { id, text, dueAt } = await readJson(request, reminder);
        if (!store.session(browserSession)) throw new RequestError(401, "Sign in to continue.");
        const result = store.addReminder(id, text, dueAt);
        if (result.invalid) throw new RequestError(400, "Choose a future time within the next year.");
        if (result.id) wake?.();
        return sendConflict(response, result);
      }
      if (method === "POST" && pathname === "/api/gmail/connect" && connectGmail) {
        try {
          return json(response, 200, { url: await connectGmail() });
        } catch {
          return json(response, 200, { url: "https://mcpscraper.dev/dashboard/integrations/google-mail" });
        }
      }
      throw new RequestError(404, "Page not found.");
    } catch (error) {
      if (!(error instanceof RequestError)) log("The web app could not complete a request.");
      if (!response.headersSent && !response.destroyed) {
        json(response, error instanceof RequestError ? error.status : 500,
          { error: error instanceof RequestError ? error.message : "The web app could not complete that request." });
      } else response.destroy();
    }
  });

  return server;
}
