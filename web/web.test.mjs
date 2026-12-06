import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createNullMcpClient } from "../adapters/create-null-mcp-client.mjs";
import { createWorker } from "../worker/create-worker.mjs";
import { createGoogleSignIn } from "./google-sign-in.mjs";
import { readWebConfig } from "./web-config.mjs";
import { createWebServer } from "./web-server.mjs";
import { openWebStore } from "./web-store.mjs";
import { webToolAllowed } from "./web-tools.mjs";

const origin = "https://agent.example.com";
const issuer = "https://accounts.google.com";
const config = { origin, port: 4177, clientId: "web-client", clientSecret: "test-client-secret" };
const owner = { issuer, subject: "pilot-owner", email: "owner@example.com" };
const fixture = { state: "test-state", nonce: "test-nonce", verifier: "test-verifier" };

async function database(t, now) {
  const dir = await mkdtemp(join(tmpdir(), "agent-web-test-"));
  const store = openWebStore(dir, now);
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  return store;
}

const hostCookie = response => response.headers.getSetCookie().map(value => value.split(";")[0]).filter(value => !value.endsWith("="));

test("Google discovery, PKCE, callback checks and signed ID tokens use the registered origin", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicJwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
  const endpoint = "https://oauth2.googleapis.com/token";
  const keys = "https://www.googleapis.com/oauth2/v3/certs";
  let nonce;
  let verifier;
  let overrides = {};
  let breakSignature = false;
  let requests = 0;
  let signatures = 0;
  const request = async (input, init) => {
    const url = String(input);
    if (url === issuer + "/.well-known/openid-configuration") {
      return Response.json({
        issuer, jwks_uri: keys, token_endpoint: endpoint, authorization_endpoint: issuer + "/o/oauth2/v2/auth",
        token_endpoint_auth_methods_supported: ["client_secret_post"],
        id_token_signing_alg_values_supported: ["RS256"], response_types_supported: ["code"],
      });
    }
    if (url === keys) {
      signatures++;
      return Response.json({ keys: [publicJwk] });
    }
    assert.equal(url, endpoint);
    requests++;
    const fields = new URLSearchParams(init.body);
    assert.equal(fields.get("code_verifier"), verifier);
    assert.equal(fields.get("redirect_uri"), origin + "/auth/google/callback");
    assert.equal(fields.get("client_secret"), config.clientSecret);
    const iat = Math.floor(Date.now() / 1000);
    const claims = { iss: issuer, sub: owner.subject, aud: config.clientId, iat, exp: iat + 900,
      nonce, email: owner.email, email_verified: true, ...overrides };
    const head = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-key" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const message = head + "." + payload;
    const signature = breakSignature ? Buffer.from("wrong") : sign("sha256", Buffer.from(message), privateKey);
    return Response.json({ access_token: "synthetic", token_type: "Bearer", id_token: message + "." + signature.toString("base64url") });
  };

  const google = createGoogleSignIn(config, { request });
  const flow = await google.begin();
  const url = new URL(flow.url);
  nonce = flow.nonce;
  verifier = flow.verifier;
  assert.equal(url.origin, issuer);
  assert.equal(url.searchParams.get("scope"), "openid email");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update(verifier).digest("base64url"));
  const callback = state => new URL("/auth/google/callback?code=fixture&state=" + state, origin);
  await assert.rejects(google.finish(callback("wrong"), flow));
  assert.equal(requests, 0);
  assert.deepEqual(await google.finish(callback(flow.state), flow), owner);
  assert.equal(signatures, 1);
  overrides = { nonce: "wrong" };
  await assert.rejects(google.finish(callback(flow.state), flow));
  overrides = { aud: "different-client" };
  await assert.rejects(google.finish(callback(flow.state), flow));
  overrides = {};
  breakSignature = true;
  await assert.rejects(google.finish(callback(flow.state), flow));
});

test("the web API binds a Google owner, protects private routes and serves installable assets", async t => {
  let clock = Date.now();
  const store = await database(t, () => clock);
  const code = store.createPairing();
  let finishes = 0;
  let wakes = 0;
  const google = {
    begin: async () => ({ ...fixture, url: issuer + "/o/oauth2/v2/auth" }),
    finish: async url => {
      finishes++;
      return url.searchParams.get("code") === "owner" ? owner : { ...owner, subject: "different-account" };
    },
  };
  const consent = issuer + "/o/oauth2/v2/auth?state=gmail-only";
  const server = createWebServer({ config, store, google, wake: () => wakes++, connectGmail: async () => consent });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const request = (path, options) => fetch("http://127.0.0.1:" + server.address().port + path, { redirect: "manual", ...options });
  const post = (path, body, cookie, from = origin) => request(path, {
    method: "POST", headers: { origin: from, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body),
  });
  const callback = (code, flow, state = fixture.state) => request("/auth/google/callback?code=" + code + "&state=" + state,
    { headers: flow ? { cookie: flow } : {} });
  assert.equal((await request("/api/messages")).status, 401);
  assert.equal((await post("/auth/google/start", { code }, null, "https://other.example")).status, 403);
  assert.equal((await post("/auth/google/start", {})).status, 403);
  const start = await post("/auth/google/start", { code });
  assert.equal(start.status, 200);
  assert.match(start.headers.get("set-cookie"), /__Host-agent-flow=.*HttpOnly; Secure; SameSite=Lax/);
  const [flow] = hostCookie(start);
  assert.equal((await callback("owner", null)).headers.get("location"), "/?sign-in=expired");
  assert.equal((await callback("owner", flow, "wrong")).headers.get("location"), "/?sign-in=expired");
  assert.equal((await callback("owner", flow)).headers.get("location"), "/?sign-in=expired");
  assert.equal(finishes, 0);

  const [goodFlow] = hostCookie(await post("/auth/google/start", { code }));
  const signed = await callback("owner", goodFlow);
  assert.equal(signed.headers.get("location"), "/");
  const [session] = hostCookie(signed);
  assert.match(session, /^__Host-agent-session=/);
  assert.equal(store.createPairing(), null);
  assert.equal((await callback("owner", goodFlow)).headers.get("location"), "/?sign-in=expired");
  const [otherFlow] = hostCookie(await post("/auth/google/start", {}));
  assert.equal((await callback("other", otherFlow)).headers.get("location"), "/?sign-in=owner");

  const hello = { id: randomUUID(), text: "hello" };
  assert.equal((await post("/api/messages", hello, session, "https://other.example")).status, 403);
  assert.equal((await post("/api/messages", hello, session)).status, 202);
  assert.equal((await post("/api/messages", hello, session)).status, 202);
  assert.equal((await post("/api/messages", { ...hello, text: "changed" }, session)).status, 409);
  assert.equal(wakes, 2);
  assert.equal(store.timeline(null).entries.length, 1);
  assert.deepEqual(await (await post("/api/gmail/connect", {}, session)).json(), { url: consent });
  const reminder = { id: randomUUID(), text: "Take lunch", dueAt: clock + 3000 };
  assert.equal((await post("/api/reminders", reminder, session)).status, 202);
  clock += 3500;
  store.deliverReminders();
  store.deliverReminders();
  assert.equal((await post("/api/reminders", reminder, session)).status, 202);
  const history = await request("/api/messages", { headers: { cookie: session } });
  assert.equal(history.headers.get("cache-control"), "no-store");
  assert.deepEqual((await history.json()).entries.map(entry => entry.role), ["user", "reminder"]);

  const manifest = await (await request("/manifest.webmanifest")).json();
  assert.equal(manifest.display, "standalone");
  for (const icon of manifest.icons) {
    const response = await request(icon.src);
    assert.equal(response.status, 200);
    const pixels = Buffer.from(await response.arrayBuffer());
    assert.equal(pixels.readUInt32BE(16) + "x" + pixels.readUInt32BE(20), icon.sizes);
  }
  assert.equal((await request("/sw.js")).status, 200);
  assert.equal((await post("/api/logout", {}, session)).status, 200);
  assert.equal((await request("/api/messages", { headers: { cookie: session } })).status, 401);

  const outstanding = store.beginFlow(fixture);
  const acceptedFlow = store.takeFlow(outstanding.handle);
  store.revokeAll();
  assert.equal(store.createSession(owner, acceptedFlow), null);
  const [expiredFlow] = hostCookie(await post("/auth/google/start", {}));
  clock += 600_001;
  assert.equal((await callback("owner", expiredFlow)).headers.get("location"), "/?sign-in=expired");
});

test("a queued web reply recovers after a state commit and keeps the independent iMessage cursor", async t => {
  const inbox = await database(t);
  const { id } = inbox.enqueue(randomUUID(), "Web turn");
  let state = { version: 1, owner: "local-owner", zone: "UTC", cursor: 24, tasks: [], history: [] };
  let revision = 1;
  const store = {
    load: async () => ({ state: structuredClone(state), revision }),
    async save(next, expected) {
      assert.equal(expected, revision);
      state = structuredClone(next);
      revision++;
      return store.load();
    },
  };
  let calls = 0;
  const delivered = [];
  const options = {
    store, assistant: { reply: async () => "iMessage answer" }, transport: { send: async item => delivered.push(item) },
    queuedInbox: {
      ...inbox, scrub: text => text, assistant: { reply: async () => { calls++; return "Web answer"; } },
    },
  };
  const first = createWorker({
    ...options, queuedInbox: { ...options.queuedInbox, finish: () => { throw new Error("Interrupted before reply was visible."); } },
  });
  await assert.rejects(first.receiveQueued(inbox.nextJob()), /Interrupted/);
  assert.deepEqual(state.webInbox, { id: inbox.id, cursor: id });
  assert.equal(state.cursor, 24);
  assert.equal(inbox.timeline(null).entries.length, 1);
  const resumed = createWorker(options);
  await resumed.receive(25, "iMessage turn");
  await resumed.receiveQueued(inbox.nextJob());
  assert.equal(calls, 1);
  assert.equal(state.cursor, 25);
  assert.equal(state.history.at(-1).user, "iMessage turn");
  assert.deepEqual(inbox.timeline(null).entries.map(entry => entry.text), ["Web turn", "Web answer"]);
  assert.equal(delivered[0].text, "iMessage answer");
});

test("web chat exposes connected reads and rejects a write requested by the model", async () => {
  let calls = 0;
  const connectorCalls = [];
  const allowed = { name: "gmail_get_message", kind: "read", description: "Read mail", inputSchema: { type: "object" } };
  const denied = { name: "gmail_send_email", kind: "write", description: "Send mail", inputSchema: { type: "object" } };
  const mcp = { ...createNullMcpClient(), catalog: [allowed, denied],
    call: async name => { connectorCalls.push(name); return { text: "Fixture email" }; },
  };
  const toolCall = name => ({ id: name, type: "function", function: { name, arguments: "{}" } });
  const assistant = createAssistant({ mcp, toolAllowed: webToolAllowed, statePath: "worker-state",
    async complete(messages, tools) {
      assert.ok(!tools.some(tool => tool.function.name === denied.name));
      assert.ok(!tools.some(tool => tool.function.name === "scheduled_task_create"));
      if (calls++ === 0) {
        const discovery = toolCall("search_tools");
        discovery.function.arguments = '{"query":"select:gmail_get_message,gmail_send_email"}';
        return { tool_calls: [discovery] };
      }
      if (calls === 2) {
        assert.ok(tools.some(tool => tool.function.name === allowed.name));
        return { tool_calls: [toolCall(allowed.name), toolCall(denied.name)] };
      }
      assert.match(messages.find(item => item.role === "tool" && item.tool_call_id === allowed.name).content, /Fixture email/);
      assert.ok(JSON.parse(messages.find(item => item.role === "tool" && item.tool_call_id === denied.name).content).error);
      return { content: "Read complete." };
    },
  });
  assert.equal(await assistant.reply({ owner: "owner", zone: "UTC", tasks: [], history: [] }, "Read a message."), "Read complete.");
  assert.deepEqual(connectorCalls, [allowed.name]);
});

test("web configuration requires the HTTPS origin and both Google settings", () => {
  assert.equal(readWebConfig({}), undefined);
  assert.throws(() => readWebConfig({ EA_WEB_ORIGIN: "http://agent.example.com" }), /HTTPS origin/);
  assert.throws(() => readWebConfig({ EA_WEB_ORIGIN: origin }), /EA_GOOGLE_CLIENT_ID/);
  assert.deepEqual(readWebConfig({ EA_WEB_ORIGIN: origin, EA_GOOGLE_CLIENT_ID: config.clientId,
    EA_GOOGLE_CLIENT_SECRET: config.clientSecret }), config);
});
