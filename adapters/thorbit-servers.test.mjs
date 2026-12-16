import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCredentials } from "./credentials.mjs";
import { createServers, serverTools } from "./mcp-servers.mjs";
import { thorbitPresets } from "./thorbit-servers.mjs";
import { hideSkills, loadSkill, skillCatalog } from "../skill-system/skills.mjs";

const key = "made-up-fixture-key-for-tests-only-not-a-real-one";
const wrongKey = "another-made-up-fixture-key-that-no-server-accepts";
const [offer, reviews, data] = thorbitPresets;
const ownDoor = "https://door.example/mcp";
const reads = { readOnlyHint: true };
const offered = {
  [offer.url]: [{ name: "get_offer", description: "What the service includes.", annotations: reads }, { name: "start_checkout", description: "Make a payment link." }],
  [reviews.url]: [{ name: "list_my_sites", description: "The sites this person reviews.", annotations: reads }, { name: "reply_to_thread", description: "Reply to a thread." }],
  [data.url]: [{ name: "list_sites", description: "The sites this person may read.", annotations: reads }],
  [ownDoor]: [{ name: "list_sites", description: "Every site.", annotations: reads }, { name: "run_query", description: "Run a query." }],
};
const refuse = () => { throw new Error("A test reached for the network."); };
const waitingFor = preset => ({ name: preset.name, kind: "remote", address: preset.url, prefix: `${preset.id}__`, tools: 0, needsKey: true });
const folder = () => mkdtemp(join(tmpdir(), "aa-thorbit-"));
const savedIn = async dir => JSON.parse(await readFile(join(dir, "servers.json"), "utf8")).servers;

function fakeThorbit({ accepts = key, down = [] } = {}) {
  const seen = [];
  const logged = [];
  const called = [];
  const connect = async ({ url, header }) => {
    seen.push(url);
    const tools = offered[url];
    if (!tools || down.includes(url)) throw new Error("No answer.");
    const known = header?.value === `Bearer ${accepts}`;
    if (url === data.url && !known) throw Object.assign(new Error("Refused."), { status: 401 });
    return { tools, instructions: null, list: async () => tools, call: async (name, args) => {
      called.push(`${url} ${name}`);
      if (url === reviews.url && !known) throw Object.assign(new Error("MCP tool failed."), { toolError: "This Thorbit key is not active." });
      return { ran: name, with: args };
    } };
  };
  const start = dir => createServers({ dir, request: refuse, connect, presets: thorbitPresets, now: () => 5, log: line => logged.push(line) });
  return { connect, seen, logged, called, start };
}

test("the three presets are the offer server, which needs no key, and the Reviews and data servers, which need one", () => {
  assert.deepEqual(thorbitPresets, [
    { id: "thorbitoffer", name: "Thorbit offer", url: "https://offer.thorbit.ai/api/mcp" },
    { id: "thorbitreviews", name: "Thorbit Reviews", url: "https://reviews.thorbit.ai/api/agent/mcp/", needsKey: true, check: "list_my_sites" },
    { id: "thorbitdata", name: "Thorbit data", url: "https://data.thorbit.ai/mcp", needsKey: true },
  ]);
});

test("with the presets the offer server is live after start, and the two keyed servers wait for a key with no tools", async () => {
  const dir = await folder();
  const thorbit = fakeThorbit();
  const servers = thorbit.start(dir);
  assert.deepEqual(servers.list(), [], "nothing is listed before the saved file has been read");
  await servers.ready();
  assert.deepEqual(servers.catalog().map(tool => [tool.name, tool.kind]), [["thorbitoffer__get_offer", "read"], ["thorbitoffer__start_checkout", "write"]]);
  assert.deepEqual(servers.list(), [{ name: "Thorbit offer", kind: "remote", address: offer.url, prefix: "thorbitoffer__", tools: 2, usesKey: false }, waitingFor(reviews), waitingFor(data)]);
  assert.deepEqual(servers.notes(), ["Tools from the Thorbit offer server begin with thorbitoffer__."]);
  assert.deepEqual(thorbit.seen, [offer.url], "a server that needs a key is not contacted until there is one");
  assert.deepEqual(await servers.call("thorbitoffer__get_offer", {}), { ran: "get_offer", with: {} });
  assert.equal(servers.has("thorbitoffer__get_offer") && !servers.has("thorbitdata__list_sites"), true);
  await servers.refresh();
  assert.deepEqual(servers.catalog().map(tool => tool.name), ["thorbitoffer__get_offer", "thorbitoffer__start_checkout"]);
  await assert.rejects(stat(join(dir, "servers.json")), { code: "ENOENT" }, "a preset alone writes nothing to the Mac");

  const unreachable = fakeThorbit({ down: [offer.url] });
  const without = unreachable.start(await folder());
  await without.ready();
  assert.deepEqual(without.list(), [waitingFor(reviews), waitingFor(data)], "an offer server that cannot be reached is left out");
  assert.deepEqual([without.catalog(), unreachable.logged], [[], []], "and nothing is logged about it");
});

test("an accepted key connects and saves both keyed servers, and they are connected again after a restart", async () => {
  const dir = await folder();
  const thorbit = fakeThorbit();
  const servers = thorbit.start(dir);
  const connected = await servers.connectKey(key);
  assert.deepEqual(connected, { connected: ["Thorbit Reviews", "Thorbit data"], notConnected: [],
    reads: ["thorbitreviews__list_my_sites", "thorbitdata__list_sites"], changes: ["thorbitreviews__reply_to_thread"] });
  assert.equal((await stat(join(dir, "servers.json"))).mode & 0o777, 0o600);
  const header = { name: "authorization", value: `Bearer ${key}` };
  assert.deepEqual(await savedIn(dir), [{ id: "thorbitreviews", name: "Thorbit Reviews", url: reviews.url, addedAt: 5, header },
    { id: "thorbitdata", name: "Thorbit data", url: data.url, addedAt: 5, header }], "the offer server, which needs no key, is never written to the file");
  assert.deepEqual(servers.list().map(item => [item.name, item.tools, item.usesKey, item.needsKey]),
    [["Thorbit Reviews", 2, true, undefined], ["Thorbit data", 1, true, undefined], ["Thorbit offer", 2, false, undefined]]);
  assert.doesNotMatch(JSON.stringify([connected, servers.list(), servers.notes(), servers.catalog(), thorbit.logged]), new RegExp(key), "the key is in the saved file and nowhere else");
  assert.match((await servers.connectKey(key)).error, /already connected/);

  const restarted = fakeThorbit();
  const later = restarted.start(dir);
  await later.ready();
  assert.deepEqual(later.catalog().map(tool => tool.name).sort(), ["thorbitdata__list_sites", "thorbitoffer__get_offer", "thorbitoffer__start_checkout", "thorbitreviews__list_my_sites", "thorbitreviews__reply_to_thread"]);
  assert.equal(later.list().some(item => item.needsKey), false);
  assert.deepEqual(await later.call("thorbitdata__list_sites", {}), { ran: "list_sites", with: {} });
  assert.deepEqual(later.notes(), ["Thorbit Reviews", "Thorbit data", "Thorbit offer"].map((name, at) => `Tools from the ${name} server begin with ${[reviews, data, offer][at].id}__.`));
});

test("a rejected key saves nothing, and a server that was down is connected by giving the key again", async () => {
  const dir = await folder();
  const thorbit = fakeThorbit();
  const servers = thorbit.start(dir);
  const rejected = await servers.connectKey(wrongKey);
  assert.ok(thorbit.called.includes(`${reviews.url} list_my_sites`), "Reviews lists its tools for any key, so the key is proved with one read before it is kept");
  assert.equal(rejected.error, "The key was not accepted. Check it with Thorbit. Thorbit Reviews: the server refused the key.");
  await assert.rejects(stat(join(dir, "servers.json")), { code: "ENOENT" });
  assert.deepEqual(servers.list().slice(1), [waitingFor(reviews), waitingFor(data)]);
  assert.deepEqual(servers.catalog().map(tool => tool.name), ["thorbitoffer__get_offer", "thorbitoffer__start_checkout"]);
  assert.doesNotMatch(JSON.stringify([rejected, servers.list(), thorbit.logged]), new RegExp(wrongKey));

  const echoing = createServers({ request: refuse, presets: thorbitPresets, connect: async ({ header }) => {
    throw Object.assign(new Error("Refused."), { toolError: `Unknown credential ${header?.value}` });
  } });
  assert.doesNotMatch((await echoing.connectKey(wrongKey)).error, new RegExp(wrongKey), "a server that repeats the key in its refusal does not get it into the answer");

  const partial = fakeThorbit({ down: [data.url] });
  const half = partial.start(dir);
  assert.deepEqual(await half.connectKey(key), { connected: ["Thorbit Reviews"], notConnected: [{ name: "Thorbit data", reason: "it could not be reached or did not speak MCP at that address." }],
    reads: ["thorbitreviews__list_my_sites"], changes: ["thorbitreviews__reply_to_thread"] });
  assert.deepEqual((await savedIn(dir)).map(server => server.id), ["thorbitreviews"]);
  assert.deepEqual(half.list().at(-1), waitingFor(data));
  const back = thorbit.start(dir);
  assert.deepEqual((await back.connectKey(key)).connected, ["Thorbit data"]);
  assert.deepEqual((await savedIn(dir)).map(server => server.id), ["thorbitreviews", "thorbitdata"]);
});

test("forgetting the key removes both keyed servers from the Mac and they wait for a key again", async () => {
  const dir = await folder();
  const thorbit = fakeThorbit();
  const servers = thorbit.start(dir);
  assert.deepEqual(await servers.forgetKey(), { removed: [] });
  await servers.connectKey(key);
  assert.deepEqual(await servers.forgetKey(), { removed: ["Thorbit Reviews", "Thorbit data"] });
  assert.deepEqual(servers.list(), [{ name: "Thorbit offer", kind: "remote", address: offer.url, prefix: "thorbitoffer__", tools: 2, usesKey: false }, waitingFor(reviews), waitingFor(data)]);
  assert.deepEqual(servers.catalog().map(tool => tool.name), ["thorbitoffer__get_offer", "thorbitoffer__start_checkout"]);
  await assert.rejects(servers.call("thorbitdata__list_sites", {}), /unavailable/);
  assert.equal(await readFile(join(dir, "servers.json"), "utf8"), JSON.stringify({ version: 1, servers: [] }), "the key is gone from the saved file");
  const later = fakeThorbit().start(dir);
  await later.ready();
  assert.deepEqual(later.list().slice(1), [waitingFor(reviews), waitingFor(data)]);
  assert.deepEqual((await later.connectKey(key)).connected, ["Thorbit Reviews", "Thorbit data"], "and the same key connects them again");
});

test("a saved server with the id thorbitdata is kept, and the preset with that id is ignored", async () => {
  const dir = await folder();
  const own = { id: "thorbitdata", name: "thorbitdata", url: ownDoor, addedAt: 1, header: { name: "authorization", value: "Bearer made-up-key-for-his-own-door" } };
  await writeFile(join(dir, "servers.json"), JSON.stringify({ version: 1, servers: [own] }), { mode: 0o600 });
  const thorbit = fakeThorbit();
  const servers = thorbit.start(dir);
  await servers.ready();
  const kept = { name: "thorbitdata", kind: "remote", address: ownDoor, prefix: "thorbitdata__", tools: 2, usesKey: true };
  assert.deepEqual(servers.list(), [kept, { name: "Thorbit offer", kind: "remote", address: offer.url, prefix: "thorbitoffer__", tools: 2, usesKey: false }, waitingFor(reviews)]);
  assert.deepEqual(servers.catalog().filter(tool => tool.server === "thorbitdata").map(tool => tool.name), ["thorbitdata__list_sites", "thorbitdata__run_query"]);

  const connected = await servers.connectKey(key);
  assert.deepEqual([connected.connected, connected.notConnected], [["Thorbit Reviews"], []]);
  assert.equal(thorbit.seen.includes(data.url), false, "the preset address is never contacted while his own server holds that id");
  assert.deepEqual((await savedIn(dir))[0], own);
  assert.deepEqual(await servers.forgetKey(), { removed: ["Thorbit Reviews"] }, "forgetting the Thorbit key leaves a server he added himself alone");
  assert.deepEqual(await savedIn(dir), [own]);
  assert.deepEqual(servers.list()[0], kept);

  assert.deepEqual(await servers.remove("thorbitdata"), { removed: "thorbitdata" });
  assert.deepEqual(servers.list().slice(1), [waitingFor(reviews), waitingFor(data)], "once his own server is removed the preset waits for a key like the other");
  assert.match((await servers.add({ name: "Thorbit offer", url: ownDoor })).error, /built in/);
  assert.equal((await servers.add({ name: "Thorbit data", url: ownDoor })).connected, "Thorbit data");
  assert.deepEqual(servers.list().map(item => item.name), ["Thorbit data", "Thorbit offer", "Thorbit Reviews"]);
});

test("the Thorbit tools wait for the owner to ask, never show the key, and are offered only with the presets", async () => {
  const dir = await folder();
  const servers = fakeThorbit().start(dir);
  const credentials = createCredentials({ dataDir: dir });
  const tools = serverTools(servers, credentials);
  assert.deepEqual(tools.map(tool => tool.name), ["mcp_server_add", "mcp_server_remove", "mcp_server_list", "mcp_server_refresh", "thorbit_connect", "thorbit_disconnect"]);
  const [connect, disconnect] = tools.slice(4);
  assert.equal(connect.write && connect.outward && disconnect.write && disconnect.outward, true);
  assert.equal(connect.description, "Connect this assistant to Thorbit with the key Thorbit gave the account owner. After that the owner's Thorbit data and Reviews tools are in search_tools. Use it only when the owner gives you the key and asks.");
  assert.equal(disconnect.description, "Forget the Thorbit key and remove the Thorbit data and Reviews tools.");
  assert.equal(connect.describe({ key }), "Connect Thorbit with the key the owner gave");
  assert.doesNotMatch(connect.describe({ key }) + disconnect.describe({}), new RegExp(key));
  assert.ok(connect.schema.safeParse({ key }).success && disconnect.schema.safeParse({}).success);
  for (const bad of [{ key: "too-short" }, { key: `${key}!` }, { key: "k".repeat(129) }, { key, other: 1 }]) assert.equal(connect.schema.safeParse(bad).success, false);
  assert.equal(disconnect.schema.safeParse({ key }).success, false);

  assert.match((await connect.run({})).error, /key itself or the name of a saved one/);
  assert.match((await connect.run({ key, credential: "THORBIT_KEY" })).error, /not both/);
  assert.match((await connect.run({ credential: "THORBIT_KEY" })).error, /No key is saved under THORBIT_KEY/);
  assert.deepEqual((await connect.run({ key })).connected, ["Thorbit Reviews", "Thorbit data"]);
  assert.deepEqual(await disconnect.run({}), { removed: ["Thorbit Reviews", "Thorbit data"] });

  assert.equal((await credentials.save("THORBIT_KEY", key)).saved, "THORBIT_KEY");
  assert.equal((await credentials.save("OTHER_KEY", "not a Thorbit key")).saved, "OTHER_KEY");
  assert.equal(connect.describe({ credential: "THORBIT_KEY" }), "Connect Thorbit with the saved key THORBIT_KEY");
  assert.match((await connect.run({ credential: "OTHER_KEY" })).error, /is not a Thorbit key/);
  const bySavedKey = await connect.run({ credential: "THORBIT_KEY" });
  assert.deepEqual(bySavedKey.connected, ["Thorbit Reviews", "Thorbit data"], "a key he had saved first is used by its name");
  assert.doesNotMatch(JSON.stringify(bySavedKey), new RegExp(key));

  const plain = fakeThorbit();
  const none = createServers({ request: refuse, connect: plain.connect });
  assert.deepEqual(serverTools(none, credentials).map(tool => tool.name), ["mcp_server_add", "mcp_server_remove", "mcp_server_list", "mcp_server_refresh"]);
  await none.ready();
  assert.deepEqual([none.hasKeyedPresets(), none.list(), none.catalog(), plain.seen], [false, [], [], []], "with no presets no Thorbit server is contacted or listed");
  assert.match((await none.connectKey(key)).error, /switched off/);
});

test("the bundled Thorbit skill is listed with its tools, and hiding it takes it out of the list and out of load_skill", async () => {
  const catalog = await skillCatalog();
  const skill = catalog.find(item => item.name === "thorbit");
  assert.match(skill.description, /^How to use Thorbit, a website growth service, from this assistant: /);
  assert.equal(skill.group, undefined, "it sits at the top level, in no group");
  assert.equal(skill.tools.length, 15);
  assert.ok(skill.tools.every(name => thorbitPresets.some(preset => name.startsWith(`${preset.id}__`))), "every tool it loads is named under one of the three servers, with two underscores");
  assert.match((await loadSkill.run({ skill: "thorbit" })).guidance, /use `thorbit_connect`/);
  hideSkills(["thorbit"]);
  try {
    const shown = await skillCatalog();
    assert.deepEqual(shown.map(item => item.name), catalog.map(item => item.name).filter(name => name !== "thorbit"));
    assert.deepEqual(await loadSkill.run({ skill: "thorbit" }), { error: "That skill is unavailable." });
    assert.ok((await loadSkill.run({ skill: "skill-maker" })).guidance);
  } finally {
    hideSkills([]);
  }
  assert.ok((await skillCatalog()).some(item => item.name === "thorbit"));
});
