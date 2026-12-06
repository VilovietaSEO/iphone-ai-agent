import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createAssistant } from "../assistant/create-assistant.mjs";
import { createNullMcpClient } from "../adapters/create-null-mcp-client.mjs";
import { createWorker } from "../worker/create-worker.mjs";
import { createGoogleSignIn } from "./google-sign-in.mjs";
import { createMicrosoftSignIn } from "./microsoft-sign-in.mjs";
import { readWebConfig } from "./web-config.mjs";
import { decodeWebMedia, prepareWebMedia } from "./web-media.mjs";
import { createReminderPush, generatePushKeys, validPushKeys } from "./web-push.mjs";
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
  const server = createWebServer({ config: { ...config, push: generatePushKeys() }, store, google,
    microsoft: google, media: { photo: true, voice: false }, wake: () => wakes++, connectGmail: async () => consent });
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

  const [crossProviderFlow] = hostCookie(await post("/auth/google/start", { code }));
  const cross = await request("/auth/microsoft/callback?code=owner&state=" + fixture.state, { headers: { cookie: crossProviderFlow } });
  assert.equal(cross.headers.get("location"), "/?sign-in=expired");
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
  assert.equal((await post("/api/messages", { id: randomUUID(), text: "", media: { kind: "voice", data: "QUJD" } }, session)).status, 403);
  assert.equal((await post("/api/messages", { id: randomUUID(), text: "", media: { kind: "photo", data: "QUJD" } }, session)).status, 400);
  const subscription = makeSubscription();
  const invalidSubscription = { ...subscription, endpoint: "https://unapproved.example/fcm/send/t" };
  assert.equal((await post("/api/push/subscribe", invalidSubscription, session)).status, 400);
  assert.equal((await post("/api/push/subscribe", subscription, session)).status, 202);
  assert.deepEqual(await (await post("/api/push/status", { endpoint: subscription.endpoint }, session)).json(), { subscribed: true });
  assert.deepEqual(await (await post("/api/gmail/connect", {}, session)).json(), { url: consent });
  const reminder = { id: randomUUID(), text: "Take lunch", dueAt: clock + 3000 };
  assert.equal((await post("/api/reminders", reminder, session)).status, 202);
  const canceled = { id: randomUUID(), text: "Cancel this", dueAt: clock + 1 };
  assert.equal((await post("/api/reminders", canceled, session)).status, 202);
  assert.equal((await post("/api/reminders/change", { id: canceled.id, revision: 0, action: "cancel" }, session)).status, 202);
  assert.equal((await post("/api/reminders/change", { ...reminder, revision: 0, action: "edit", text: "Take a break" }, session)).status, 202);
  assert.equal((await post("/api/reminders/change", { id: reminder.id, revision: 0, action: "snooze" }, session)).status, 409);
  clock += 3500;
  store.deliverReminders({ push: true });
  store.deliverReminders({ push: true });
  const push = store.nextPush();
  assert.equal(push.subscription.endpoint, subscription.endpoint);
  store.settlePush(push, "sent");
  assert.equal(store.nextPush(), undefined);
  const history = await request("/api/messages", { headers: { cookie: session } });
  assert.equal(history.headers.get("cache-control"), "no-store");
  const entries = (await history.json()).entries;
  assert.deepEqual(entries.map(entry => entry.role), ["user", "reminder"]);
  assert.equal(entries[1].text, "Take a break");
  assert.equal((await post("/api/reminders/change", { id: reminder.id, revision: entries[1].reminder_revision, action: "snooze" }, session)).status, 202);
  assert.equal(store.reminders()[0].dueAt, clock + 600_000);
  const upcoming = store.reminders()[0];
  assert.equal((await post("/api/reminders/change", { id: upcoming.id, revision: upcoming.revision, action: "snooze" }, session)).status, 202);
  assert.equal(store.reminders()[0].dueAt, upcoming.dueAt + 600_000);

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
  assert.equal(store.pushRegistered(session.split("=")[1], subscription.endpoint), false);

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
  const outlook = { ...allowed, name: "outlook_list_events", description: "Read Outlook events" };
  const slack = { ...allowed, name: "slack_search_messages", description: "Find Slack messages" };
  const denied = { name: "gmail_send_email", kind: "write", description: "Send mail", inputSchema: { type: "object" } };
  const mcp = { ...createNullMcpClient(), catalog: [allowed, outlook, slack, denied],
    call: async name => { connectorCalls.push(name); return { text: "Fixture email" }; },
  };
  const toolCall = name => ({ id: name, type: "function", function: { name, arguments: "{}" } });
  const assistant = createAssistant({ mcp, toolAllowed: webToolAllowed, statePath: "worker-state",
    async complete(messages, tools) {
      assert.ok(!tools.some(tool => tool.function.name === denied.name));
      assert.ok(!tools.some(tool => tool.function.name === "scheduled_task_create"));
      if (calls++ === 0) {
        const discovery = toolCall("search_tools");
        discovery.function.arguments = '{"query":"select:gmail_get_message,outlook_list_events,slack_search_messages,gmail_send_email"}';
        return { tool_calls: [discovery] };
      }
      if (calls === 2) {
        assert.ok(tools.some(tool => tool.function.name === allowed.name));
        return { tool_calls: [toolCall(allowed.name), toolCall(outlook.name), toolCall(slack.name), toolCall(denied.name)] };
      }
      assert.match(messages.find(item => item.role === "tool" && item.tool_call_id === allowed.name).content, /Fixture email/);
      assert.ok(JSON.parse(messages.find(item => item.role === "tool" && item.tool_call_id === denied.name).content).error);
      return { content: "Read complete." };
    },
  });
  assert.equal(await assistant.reply({ owner: "owner", zone: "UTC", tasks: [], history: [] }, "Read a message."), "Read complete.");
  assert.deepEqual(connectorCalls.sort(), [allowed.name, outlook.name, slack.name].sort());
});

test("web configuration requires the HTTPS origin and both Google settings", () => {
  assert.equal(readWebConfig({}), undefined);
  assert.throws(() => readWebConfig({ EA_WEB_ORIGIN: "http://agent.example.com" }), /HTTPS origin/);
  assert.throws(() => readWebConfig({ EA_WEB_ORIGIN: origin }), /EA_GOOGLE_CLIENT_ID/);
  assert.deepEqual(readWebConfig({ EA_WEB_ORIGIN: origin, EA_GOOGLE_CLIENT_ID: config.clientId,
    EA_GOOGLE_CLIENT_SECRET: config.clientSecret }), config);
});

function makeSubscription(token = "fixture-token") {
  return {
    endpoint: "https://fcm.googleapis.com/wp/" + token,
    keys: { p256dh: generatePushKeys().publicKey, auth: randomBytes(16).toString("base64url") },
  };
}

function signInOwner(store, identity, code) {
  const { handle } = store.beginFlow(fixture, code);
  return store.createSession(identity, store.takeFlow(handle));
}

test("owner recovery revokes prior sessions and gives an explicit archive or keep choice", async t => {
  const dir = await mkdtemp(join(tmpdir(), "agent-web-owner-"));
  const store = openWebStore(dir);
  t.after(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const old = signInOwner(store, owner, store.createPairing());
  const previous = store.enqueue(randomUUID(), "Prior private web message");
  store.subscribePush(old.session, makeSubscription());
  const first = store.recoverOwner({ archive: false });
  assert.equal(store.session(old.session), undefined);
  assert.equal(store.timeline(null).entries.length, 1);
  const replacement = { ...owner, subject: "replacement", email: owner.email };
  const kept = signInOwner(store, replacement, first.code);
  assert.ok(kept.session);
  assert.equal(signInOwner(store, owner), null);

  const archived = store.recoverOwner({ archive: true });
  assert.match(archived.archived, /^archive_[a-f0-9]+$/);
  assert.equal(store.session(kept.session), undefined);
  assert.deepEqual(store.timeline(null).entries, []);
  assert.equal(store.jobPending(previous.id), false);
  assert.doesNotThrow(() => store.finish(previous.id));
  assert.ok(signInOwner(store, { ...owner, subject: "new-owner" }, archived.code).session);
  const fresh = store.enqueue(randomUUID(), "Fresh inbox");
  assert.ok(fresh.id > previous.id);
  const verification = new DatabaseSync(join(dir, "web-app", "web.sqlite"), { readOnly: true });
  try {
    assert.equal(verification.prepare(`SELECT text FROM ${archived.archived}_timeline`).get().text, "Prior private web message");
    assert.equal(verification.prepare("SELECT count(*) AS total FROM push_devices").get().total, 0);
  } finally { verification.close(); }
});

test("push delivery uses generic data and sends only to Chrome push endpoints", async () => {
  const keys = generatePushKeys();
  assert.equal(validPushKeys(keys.publicKey, keys.privateKey), true);
  assert.equal(validPushKeys(keys.publicKey, generatePushKeys().privateKey), false);
  const sub = makeSubscription();
  const calls = [];
  const push = createReminderPush({ origin, ...keys }, async (...args) => { calls.push(args); });
  assert.equal(await push({ ...sub, endpoint: "https://other.example/wp/token" }, 2), "gone");
  assert.equal(await push({ ...sub, endpoint: "https://fcm.googleapis.com/fcm/send/token?redirect=other" }, 2), "gone");
  assert.equal(await push(sub, 3), "sent");
  assert.equal(calls.length, 1);
  const [target, payload, options] = calls[0];
  assert.equal(target.endpoint, sub.endpoint);
  assert.deepEqual(JSON.parse(payload), { type: "reminder", tag: "reminder-3" });
  assert.equal(options.topic, "reminder-3");
  const expired = createReminderPush({ origin, ...keys }, async () => { throw { statusCode: 410 }; });
  assert.equal(await expired(sub, 4), "gone");
});

test("web media remains private in the queue and forwards only the prepared image or transcription", async t => {
  const store = await database(t);
  const wave = Buffer.alloc(46);
  wave.write("RIFF", 0);
  wave.writeUInt32LE(38, 4);
  wave.write("WAVEfmt ", 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(16_000, 24);
  wave.writeUInt32LE(32_000, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write("data", 36);
  wave.writeUInt32LE(2, 40);
  const decoded = decodeWebMedia({ kind: "voice", data: wave.toString("base64") });
  assert.equal(decodeWebMedia({ kind: "photo", data: wave.toString("base64") }), undefined);
  const key = randomUUID();
  const job = store.enqueue(key, "Summarize.", decoded);
  assert.deepEqual(store.enqueue(key, "Summarize.", decoded), job);
  assert.deepEqual(store.enqueue(key, "Summarize."), { conflict: true });
  assert.equal(store.timeline(null).entries[0].text, "Voice note · Summarize.");
  assert.equal(store.timeline(null).entries[0].media, undefined);
  assert.deepEqual(await prepareWebMedia({ bytes: async (bytes, format) => {
    assert.deepEqual(Buffer.from(bytes), wave);
    assert.equal(format, "wav");
    return "Transcript";
  } })(store.nextJob(), new AbortController().signal), {
    text: "Summarize.\nVoice note transcription (may contain errors):\nTranscript",
  });
  const photo = Buffer.from([255, 216, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 217]);
  const image = decodeWebMedia({ kind: "photo", data: photo.toString("base64") });
  assert.deepEqual(image, { kind: "photo", bytes: photo });
  assert.equal((await prepareWebMedia()({ text: "What is it?", mediaKind: "photo", mediaData: image.bytes })).imageData,
    "data:image/jpeg;base64," + photo.toString("base64"));
  store.stage(job.id, "Answered.");
  store.finish(job.id);
  assert.equal(store.nextJob(), undefined);
  assert.equal(store.history()[0].assistant, "Answered.");
});

test("a slow web inference leaves iMessage free to reply and serializes only the web state commit", async t => {
  const inbox = await database(t);
  inbox.enqueue(randomUUID(), "Slow web turn");
  let state = { owner: "owner", zone: "UTC", cursor: 0, tasks: [], history: [] };
  let revision = 1;
  const store = {
    load: async () => ({ state: structuredClone(state), revision }),
    async save(next, expected) {
      assert.equal(expected, revision++);
      state = structuredClone(next);
      return store.load();
    },
  };
  const held = Promise.withResolvers();
  const started = Promise.withResolvers();
  const sends = [];
  const worker = createWorker({
    store, assistant: { reply: async () => "iMessage reply" }, transport: { send: async value => sends.push(value) },
    queuedInbox: {
      ...inbox, scrub: text => text,
      assistant: { async reply() { started.resolve(); return held.promise; } },
    },
  });
  const webTurn = worker.receiveQueued(inbox.nextJob());
  await started.promise;
  try {
    await worker.receive(1, "Phone message");
    assert.equal(sends[0]?.text, "iMessage reply");
    assert.equal(state.cursor, 1);
  } finally { held.resolve("Web reply"); }
  await webTurn;
  assert.equal(state.cursor, 1);
  assert.equal(state.webInbox.cursor, 1);
});

test("Microsoft OpenID Connect requires the configured tenant on a signed token", async () => {
  const tenantId = "2afae359-cacc-4f14-9cbf-5dcbd868f033";
  const base = "https://login.microsoftonline.com/" + tenantId;
  const microsoftIssuer = base + "/v2.0";
  const metadata = microsoftIssuer + "/.well-known/openid-configuration";
  const keys = base + "/discovery/v2.0/keys";
  const endpoint = base + "/oauth2/v2.0/token";
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  let flow;
  let tid = tenantId;
  const microsoft = createMicrosoftSignIn({ ...config, tenantId }, { request: async (input, init) => {
    const url = String(input);
    if (url === metadata) return Response.json({
      issuer: microsoftIssuer, jwks_uri: keys, token_endpoint: endpoint, authorization_endpoint: base + "/oauth2/v2.0/authorize",
      token_endpoint_auth_methods_supported: ["client_secret_post"], id_token_signing_alg_values_supported: ["RS256"],
    });
    if (url === keys) return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "tenant", alg: "RS256" }] });
    assert.equal(url, endpoint);
    const params = new URLSearchParams(init.body);
    assert.equal(params.get("redirect_uri"), origin + "/auth/microsoft/callback");
    assert.equal(params.get("code_verifier"), flow.verifier);
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
    const data = encode({ alg: "RS256", kid: "tenant" }) + "." + encode({
      iss: microsoftIssuer, sub: "work-owner", tid, aud: config.clientId, nonce: flow.nonce, iat: now, exp: now + 60,
    });
    return Response.json({ access_token: "fixture", token_type: "Bearer",
      id_token: data + "." + sign("sha256", Buffer.from(data), privateKey).toString("base64url") });
  } });
  flow = await microsoft.begin();
  const callback = new URL("/auth/microsoft/callback?code=fixture&state=" + flow.state, origin);
  assert.deepEqual(await microsoft.finish(callback, flow), { issuer: microsoftIssuer, subject: "work-owner", email: null });
  tid = randomUUID();
  await assert.rejects(microsoft.finish(callback, flow), /did not confirm the account identity/);
});
