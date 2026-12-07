const normalName = name => name.replaceAll("-", "_");
const approvedReads = new Set([
  "memory_search", "memory_get", "list_service_connections",
  "describe_service_connection_tool", "read_service_connection",
  "gmail_list_messages", "gmail_get_message", "gmail_get_thread", "gmail_search_messages",
  "gmail_list_threads", "google_calendar_list_events", "google_calendar_get_event",
  "google_calendar_list_calendars", "slack_search_messages", "slack_get_thread",
  "outlook_list_messages", "outlook_get_message", "outlook_list_events",
  "crm_person_get", "crm_person_search", "crm_organization_get", "crm_organization_search",
  "crm_work_search", "crm_pipeline_list", "crm_quality_list", "crm_duplicate_search",
  "gmail_search_contacts", "gmail_get_attachment",
  "temporal_recall", "fact_history", "memory_list", "memory_backlinks",
  "research_person_search", "research_person_get", "research_organization_search", "research_organization_get",
  "search_serp", "search_serp_status", "extract_url", "extract_url_status", "youtube_harvest", "youtube_transcribe", "report_artifact_read", "artifact_read",
  "facebook_video_transcribe", "tiktok_video_transcribe",
]);
const skillReads = new Set([
  "maps_search", "maps_place_intel", "maps_place_status", "maps_place_resume", "g2_reviews", "trustpilot_reviews",
  "facebook_ad_search", "facebook_page_intel", "facebook_ad_transcribe", "facebook_video_transcribe",
  "google_ads_search", "google_ads_page_intel", "google_ads_transcribe", "linkedin_ads_search",
  "harvest_paa_start", "harvest_paa_status", "news_search", "video_frame_analysis", "video_frame_analysis_status", "credits_info",
  "map_site_urls", "location_markets", "reddit_thread", "reddit_trending",
]);

const builtInActions = new Set(["gmail_create_reply_draft", "gmail_send_message", "google_calendar_create_event", "zoom_create_meeting", "slack_send_message"]);
const plumbing = new Set(["artifact_read", "report_artifact_read"]);
const accountControls = new Set(["add_vault", "create_secure_vault", "provision_defaults", "set_agent_identity", "get_chat_link", "revoke_chat_link",
  "get_vault_app_link", "revoke_vault_app_link", "create_webhook", "remove_channel_member"]);

const protocol = "2026-07-28";
const metadata = {
  "io.modelcontextprotocol/protocolVersion": protocol,
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "executive-text", version: "0.1.0" },
};

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const nonblank = value => typeof value === "string" && value.trim().length > 0;
const optionalType = (value, type) => value === undefined || typeof value === type;
const mcpFailure = (reason, message = "MCP Scraper request failed.") => Object.assign(new Error(message), { reason });
const discoveryFailure = reason => mcpFailure(reason, "MCP tool discovery incomplete.");

function decodeDiscoveredTool(tool) {
  if (!isRecord(tool) || !nonblank(tool.name)) throw discoveryFailure("tools");
  const { title, description, inputSchema, annotations } = tool;
  if (!optionalType(title, "string") || !optionalType(description, "string") ||
      (inputSchema !== undefined && !isRecord(inputSchema)) ||
      (annotations !== undefined && (!isRecord(annotations) || !optionalType(annotations.title, "string") ||
        !optionalType(annotations.readOnlyHint, "boolean") || !optionalType(annotations.destructiveHint, "boolean")))) {
    throw discoveryFailure("metadata");
  }
  return tool;
}

function unwrap(raw) {
  if (Array.isArray(raw) && raw.length === 1 && raw[0]?.type === "text" && typeof raw[0].text === "string") {
    const { text } = raw[0];
    try { return JSON.parse(text); } catch { return text; }
  }
  return raw;
}

function unwrapToolResult(result) {
  const { isError, content, structuredContent } = result;
  if (!optionalType(isError, "boolean") ||
      (content !== undefined && (!Array.isArray(content) || !content.every(item =>
        isRecord(item) && nonblank(item.type) && (item.type !== "text" || typeof item.text === "string"))))) {
    throw mcpFailure("protocol", "MCP tool result is invalid.");
  }
  if (isError) {
    const said = content?.filter(item => item.type === "text").map(item => item.text).join("\n") ?? "";
    const failure = new Error("MCP tool failed.");
    failure.toolError = (said.trim() || "The tool reported an error and did not say why.").slice(0, 2000);
    throw failure;
  }
  // Structured payload schemas belong to the individual tool owners.
  const payload = structuredContent ?? content;
  if (payload !== undefined) return unwrap(payload);
  if (structuredContent === null) return null;
  throw mcpFailure("protocol", "MCP tool result is invalid.");
}

export async function connectScraper(key, request = fetch, { onDiscoveryFailure } = {}) {
  let id = 0;
  const inventory = () => fetchConnectionInventory(key, request, 20_000, "Connections are unavailable.");
  async function rpc(method, params, timeoutMs = 24_000, callerSignal) {
    const requestId = ++id;
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal ? AbortSignal.any([deadline, callerSignal]) : deadline;
    signal.throwIfAborted();
    const timedOut = error => signal.aborted || error?.name === "TimeoutError" || error?.name === "AbortError";
    let response;
    try {
      response = await request("https://mcpscraper.dev/mcp", {
        method: "POST", redirect: "error", signal,
        headers: {
          "content-type": "application/json", accept: "application/json",
          "x-api-key": key, "mcp-method": method, "mcp-protocol-version": protocol,
          ...(params.name ? { "mcp-name": params.name } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params: { ...params, _meta: metadata } }),
      });
    } catch (error) {
      throw mcpFailure(timedOut(error) ? "timeout" : "unavailable");
    }
    if (!isRecord(response) || typeof response.ok !== "boolean") throw mcpFailure("unavailable");
    if (!response.ok) {
      const status = Number.isInteger(response.status) ? ` (HTTP ${response.status})` : "";
      throw Object.assign(mcpFailure("http", `MCP Scraper rejected the request${status}.`), { httpStatus: response.status });
    }
    let envelope;
    try {
      envelope = await response.json();
    } catch (error) {
      throw mcpFailure(timedOut(error) ? "timeout" : "protocol");
    }
    if (!isRecord(envelope) || !Object.hasOwn(envelope, "jsonrpc") || envelope.jsonrpc !== "2.0" ||
        !Object.hasOwn(envelope, "id") || envelope.id !== requestId) throw mcpFailure("protocol");
    if (Object.hasOwn(envelope, "error")) {
      const { error } = envelope;
      if (Object.hasOwn(envelope, "result") || !isRecord(error) ||
          !Object.hasOwn(error, "code") || !Number.isInteger(error.code) ||
          !Object.hasOwn(error, "message") || typeof error.message !== "string") throw mcpFailure("protocol");
      const failure = mcpFailure("protocol");
      failure.toolError = error.message.slice(0, 500);
      throw failure;
    }
    if (!Object.hasOwn(envelope, "result") || !isRecord(envelope.result)) throw mcpFailure("protocol");
    return envelope.result;
  }

  let tools = new Map();
  let views = null;
  let listedAt = 0;
  let freshFor = 3_600_000;
  let relisting = null;
  let lastDiscoveryFailure;
  async function list() {
    const found = new Map();
    let candidateTtl = freshFor;
    let cursor;
    for (let page = 0; page < 25; page++) {
      const result = await rpc("tools/list", cursor ? { cursor } : {});
      if (!Array.isArray(result.tools)) throw discoveryFailure("tools");
      for (const row of result.tools) {
        const tool = decodeDiscoveredTool(row);
        found.set(normalName(tool.name), tool);
      }
      if (result.ttlMs !== undefined) {
        if (!Number.isFinite(result.ttlMs)) throw discoveryFailure("metadata");
        candidateTtl = Math.min(6 * 3_600_000, Math.max(60_000, result.ttlMs));
      }
      cursor = result.nextCursor;
      if (cursor === undefined || cursor === null || cursor === "") break;
      if (!nonblank(cursor)) throw discoveryFailure("cursor");
    }
    if (cursor) throw discoveryFailure("cursor");
    if (!found.has("memory_get") || !found.has("memory_put")) throw discoveryFailure("tools");
    tools = found;
    views = null;
    freshFor = candidateTtl;
    listedAt = Date.now();
    lastDiscoveryFailure = undefined;
  }
  try {
    await list();
  } catch (error) {
    // Discovery diagnostics only need the classification, including for RPC errors.
    throw discoveryFailure(error?.reason ?? "unavailable");
  }
  let instructions = null;
  try {
    const about = await rpc("server/discover", {});
    if (typeof about.instructions === "string" && about.instructions.trim()) instructions = about.instructions.trim().slice(0, 4096);
  } catch {
    instructions = null;
  }

  const described = allowed => [...tools].filter(([name]) => allowed.has(name)).map(([name, tool]) => ({
    name, description: tool.description?.split("\n\n")[0] ?? name, inputSchema: tool.inputSchema,
  }));
  async function whole(result) {
    const file = result?.delivery?.mode === "artifact" && Array.isArray(result.delivery.artifacts)
      ? result.delivery.artifacts.find(item => typeof item?.artifactId === "string" && String(item.contentType).includes("json")) : null;
    if (!file) return result;
    const reader = tools.get("artifact_read");
    if (!reader) throw new Error("MCP result was stored as a file and cannot be read back.");
    let text = "";
    let offset = 0;
    for (let part = 0; part < 80 && offset !== null; part++) {
      const answer = await rpc("tools/call", { name: reader.name, arguments: { artifactId: file.artifactId, offset, maxBytes: 100_000 } });
      const piece = unwrapToolResult(answer);
      if (typeof piece?.text !== "string" || (piece.nextOffset !== null && piece.nextOffset !== undefined && !(piece.nextOffset > offset))) {
        throw new Error("MCP stored result could not be read.");
      }
      text += piece.text;
      offset = piece.nextOffset ?? null;
    }
    if (offset !== null) throw new Error("MCP stored result is too large.");
    let stored;
    try { stored = JSON.parse(text); } catch { throw mcpFailure("protocol", "MCP stored result could not be read."); }
    return isRecord(stored) && ["structuredContent", "content", "isError"].some(field => Object.hasOwn(stored, field))
      ? unwrapToolResult(stored) : unwrap(stored);
  }
  const kindOf = (name, tool) => (name.startsWith("access_") || accountControls.has(name) || builtInActions.has(name) ? null
    : tool.annotations?.readOnlyHint === true || approvedReads.has(name) || skillReads.has(name) ? "read"
      : tool.annotations?.destructiveHint === false ? "write" : null);
  const view = () => {
    views ??= {
      reads: described(approvedReads), granted: described(skillReads),
      catalog: [...tools].flatMap(([name, tool]) => {
        const kind = kindOf(name, tool);
        return kind ? [{ name, kind, title: tool.title ?? tool.annotations?.title, description: String(tool.description ?? name).slice(0, 6000), inputSchema: tool.inputSchema,
          ...(approvedReads.has(name) ? { everyday: true } : {}), ...(plumbing.has(name) ? { plumbing: true } : {}) }] : [];
      }),
    };
    return views;
  };
  const slow = name => skillReads.has(name) || name === "facebook_video_transcribe" || name === "tiktok_video_transcribe" ||
    (!approvedReads.has(name) && !name.startsWith("access_") && tools.get(name)?.annotations?.readOnlyHint === true);
  return {
    get reads() { return view().reads; },
    get granted() { return view().granted; },
    get catalog() { return view().catalog; },
    instructions,
    labels: () => [...tools].map(([name, tool]) => ({ name, readOnly: tool.annotations?.readOnlyHint ?? null, destructive: tool.annotations?.destructiveHint ?? null, kind: kindOf(name, tool) })),
    refresh(maxAgeMs = freshFor) {
      if (Date.now() - listedAt < maxAgeMs || relisting) return relisting ?? Promise.resolve(false);
      relisting = list().then(() => true, error => {
        const reason = error?.reason ?? "unavailable";
        if (reason !== lastDiscoveryFailure) {
          lastDiscoveryFailure = reason;
          try { Promise.resolve(onDiscoveryFailure?.(reason)).catch(() => {}); } catch { /* Diagnostics are advisory. */ }
        }
        return false;
      }).finally(() => { relisting = null; });
      return relisting;
    },
    async callWhole(name, args) {
      return whole(await this.call(name, args));
    },
    has: name => tools.has(name),
    connectionInventory: inventory,
    connections: async () => (await inventory()).connections,
    async call(name, args, timeoutMs, signal) {
      const tool = tools.get(name);
      if (!tool) throw new Error("MCP tool unavailable.");
      const result = await rpc("tools/call", { name: tool.name, arguments: args },
        timeoutMs ?? (slow(name) ? 290_000 : name === "youtube_transcribe" ? 100_000 : name === "gmail_search_messages" ? 48_000
          : name === "youtube_harvest" || name === "search_serp" ? 45_000 : 24_000), signal);
      return unwrapToolResult(result);
    },
  };
}

export function connectionIsReady(connection) {
  return isRecord(connection) && nonblank(connection.connectionId) && connection.status === "connected" &&
    optionalType(connection.reconnectRequired, "boolean") && connection.reconnectRequired !== true;
}

function projectConnection(row) {
  if (!isRecord(row) || !nonblank(row.connectionId) || typeof row.status !== "string" ||
      !(nonblank(row.provider) || nonblank(row.providerConfigKey)) || !optionalType(row.reconnectRequired, "boolean")) return null;
  const connection = { connectionId: row.connectionId, status: row.status };
  for (const field of ["provider", "providerConfigKey", "providerAccountId", "providerAccountEmail", "providerAccountName", "label"]) {
    if (nonblank(row[field])) connection[field] = row[field];
  }
  for (const field of ["actionsEnabled", "reconnectRequired"]) {
    if (typeof row[field] === "boolean") connection[field] = row[field];
  }
  for (const field of ["readTools", "actionTools"]) {
    if (!Array.isArray(row[field])) continue;
    connection[field] = row[field].flatMap(tool => {
      if (nonblank(tool)) return [tool];
      return isRecord(tool) && nonblank(tool.name) ? [{ name: tool.name }] : [];
    });
  }
  return connection;
}

export async function fetchConnectionInventory(key, request, timeoutMs, unavailable) {
  let response;
  try {
    response = await request("https://mcpscraper.dev/connections", {
      redirect: "error", signal: AbortSignal.timeout(timeoutMs), headers: { "x-api-key": key },
    });
  } catch {
    throw new Error(unavailable);
  }
  if (response?.ok !== true) throw new Error(unavailable);
  let result;
  try { result = await response.json(); } catch { throw new Error("Invalid connection list."); }
  if (!isRecord(result) || result.ok !== true || !Array.isArray(result.connections)) throw new Error("Invalid connection list.");
  const connections = result.connections.map(projectConnection).filter(Boolean);
  return { connections, omittedConnections: result.connections.length - connections.length };
}
