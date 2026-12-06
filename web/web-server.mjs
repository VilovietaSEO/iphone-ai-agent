import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { z } from "zod";
import { createGoogleSignIn } from "./google-sign-in.mjs";
import { createMicrosoftSignIn } from "./microsoft-sign-in.mjs";
import { decodeWebMedia, maxMediaBase64 } from "./web-media.mjs";
import { validPushSubscription } from "./web-push.mjs";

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
  ["/media.js", ["media.js", "text/javascript; charset=utf-8"]],
  ["/app.css", ["app.css", "text/css; charset=utf-8"]],
  ["/manifest.webmanifest", ["manifest.webmanifest", "application/manifest+json"]],
  ["/sw.js", ["sw.js", "text/javascript; charset=utf-8"]],
  ["/offline.html", ["offline.html", "text/html; charset=utf-8"]],
  ["/icon-192.png", ["icon-192.png", "image/png"]],
  ["/icon-512.png", ["../../docs/media/iphone-agent-mark.png", "image/png"]],
]);

const signIn = z.strictObject({ code: z.string().regex(/^[A-Za-z0-9_-]{24}$/).optional() });
const message = z.strictObject({
  id: z.uuid(), text: z.string().trim().max(4000),
  media: z.strictObject({ kind: z.enum(["photo", "voice"]), data: z.string().min(1).max(maxMediaBase64) }).optional(),
}).refine(value => value.text || value.media);
const reminderText = z.string().trim().min(1).max(500);
const reminder = z.strictObject({ id: z.uuid(), text: reminderText, dueAt: z.number().int() });
const revision = z.number().int().nonnegative();
const reminderChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("edit"), id: z.uuid(), revision, text: reminderText, dueAt: z.number().int() }),
  z.strictObject({ action: z.enum(["cancel", "snooze"]), id: z.uuid(), revision }),
]);
const endpointSchema = z.string().min(1).max(4096);
const pushSubscription = z.strictObject({
  endpoint: endpointSchema,
  keys: z.strictObject({ p256dh: z.string().max(100), auth: z.string().max(30) }),
});

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request, schema, limit = 20_000) {
  if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    throw new RequestError(415, "Send a JSON request.");
  }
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

export function createWebServer({ config, store, google, microsoft, wake, connectGmail, media = {}, log = () => {} }) {
  const providers = new Map();
  if (google || config.clientId) providers.set("google", google ?? createGoogleSignIn(config));
  if (microsoft || config.microsoft) providers.set("microsoft", microsoft ?? createMicrosoftSignIn({ origin: config.origin, ...config.microsoft }));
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
      const requireSession = () => {
        if (!store.session(browserSession)) throw new RequestError(401, "Sign in to continue.");
      };
      if (method === "GET" && pathname === "/api/session") {
        return json(response, 200, {
          signedIn: Boolean(current), setupRequired: !store.hasOwner(), providers: [...providers.keys()],
          ...(current ? { email: current.email, gmailEnabled: Boolean(connectGmail), media,
            ...(config.push ? { pushPublicKey: config.push.publicKey } : {}) } : {}),
        });
      }
      const auth = /^\/auth\/(google|microsoft)\/(start|callback)$/.exec(pathname);
      const provider = auth && providers.get(auth[1]);
      if (method === "POST" && provider && auth[2] === "start") {
        const { code } = await readJson(request, signIn);
        const flow = await provider.begin();
        const result = store.beginFlow(flow, code, auth[1]);
        if (result.error) return json(response, 403, { error: result.error });
        const previous = cookieValue(request, flowCookie);
        if (previous) store.takeFlow(previous);
        response.setHeader("Set-Cookie", cookie(flowCookie, result.handle, result.lifetime));
        return json(response, 200, { url: flow.url });
      }
      if (method === "GET" && provider && auth[2] === "callback") {
        const flow = store.takeFlow(cookieValue(request, flowCookie));
        const clearFlow = expired(flowCookie);
        if (!flow || (flow.provider ?? "google") !== auth[1] || url.searchParams.get("state") !== flow.state) {
          return redirect(response, "/?sign-in=expired", clearFlow);
        }
        let identity;
        try {
          identity = await provider.finish(url, flow);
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
        const { id, text, media: upload } = await readJson(request, message, maxMediaBase64 + 20_000);
        requireSession();
        if (upload && !media[upload.kind]) throw new RequestError(403, "That media type is disabled on the agent host.");
        const attachment = upload && decodeWebMedia(upload);
        if (upload && !attachment) throw new RequestError(400, "The attachment is invalid or exceeds the upload limit.");
        const result = store.enqueue(id, text, attachment);
        if (result.id) wake?.();
        return sendConflict(response, result);
      }
      if (method === "GET" && pathname === "/api/reminders") return json(response, 200, { reminders: store.reminders() });
      if (method === "POST" && pathname === "/api/reminders") {
        const { id, text, dueAt } = await readJson(request, reminder);
        requireSession();
        const result = store.addReminder(id, text, dueAt);
        if (result.invalid) throw new RequestError(400, "Choose a future time within the next year.");
        if (result.id) wake?.();
        return sendConflict(response, result);
      }
      if (method === "POST" && pathname === "/api/reminders/change") {
        const { id, ...change } = await readJson(request, reminderChange);
        requireSession();
        const result = store.changeReminder(id, change);
        if (result.missing) throw new RequestError(404, "That reminder was removed.");
        if (result.conflict) throw new RequestError(409, "That reminder changed. Refresh and try again.");
        if (result.invalid) throw new RequestError(400, "Choose a future time within the next year.");
        return sendConflict(response, result);
      }
      if (method === "POST" && pathname === "/api/push/subscribe" && config.push) {
        const subscription = await readJson(request, pushSubscription);
        requireSession();
        if (!validPushSubscription(subscription)) throw new RequestError(400, "Use a supported Chrome push subscription.");
        const result = store.subscribePush(browserSession, subscription);
        if (result.unauthorized) throw new RequestError(401, "Sign in to continue.");
        return sendConflict(response, result);
      }
      if (method === "POST" && pathname === "/api/push/unsubscribe" && config.push) {
        const { endpoint } = await readJson(request, z.strictObject({ endpoint: endpointSchema }));
        requireSession();
        store.unsubscribePush(browserSession, endpoint);
        return json(response, 200, { subscribed: false });
      }
      if (method === "POST" && pathname === "/api/push/status" && config.push) {
        const { endpoint } = await readJson(request, z.strictObject({ endpoint: endpointSchema }));
        requireSession();
        return json(response, 200, { subscribed: store.pushRegistered(browserSession, endpoint) });
      }
      if (method === "POST" && pathname === "/api/gmail/connect" && connectGmail) {
        const url = await connectGmail().catch(() => "https://mcpscraper.dev/dashboard/integrations/google-mail");
        requireSession();
        return json(response, 200, { url });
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
