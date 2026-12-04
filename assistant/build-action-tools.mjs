import { createHash } from "node:crypto";
import { z } from "zod";

const address = z.email().max(254);
const line = max => z.string().trim().min(1).max(max).regex(/^[^\r\n]*$/, "One line only.");
const connection = z.string().trim().min(1).max(200).describe("The connectionId of the account to act in, from list_service_connections or the read that found the thread or event.");
const moment = z.string().trim().min(10).max(40).describe("ISO 8601 with offset, for example 2026-12-03T14:00:00-07:00.");
const id = z.string().regex(/^[A-Za-z0-9_-]{1,256}$/);

const keyFor = (name, args) => `ea-${createHash("sha256").update(`${name}\n${JSON.stringify(args)}`).digest("hex").slice(0, 40)}`;
const header = value => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString("base64")}?=`);

export function mime({ to, cc = [], subject, body }) {
  return Buffer.from([
    `To: ${to.join(", ")}`, ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []), `Subject: ${header(subject)}`,
    "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "",
    Buffer.from(body).toString("base64").replace(/(.{76})/g, "$1\r\n"),
  ].join("\r\n")).toString("base64url");
}

const filing = Object.freeze({
  archive: { removeLabelIds: ["INBOX"] }, to_inbox: { addLabelIds: ["INBOX"] },
  mark_read: { removeLabelIds: ["UNREAD"] }, mark_unread: { addLabelIds: ["UNREAD"] },
  star: { addLabelIds: ["STARRED"] }, unstar: { removeLabelIds: ["STARRED"] },
});

const unknownReceipt = { outcome: "unknown" };
const rejectedReceipt = { outcome: "rejected" };
const confirmedReceipt = identifiers => ({ outcome: "confirmed", identifiers });
const actionErrors = {
  rejected: "This connected action was rejected. Nothing was sent or changed.",
  unknown: "The connected action's outcome is unknown. Do not repeat it. Tell Alex and check with the provider before trying again.",
};

const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const negativeStatus = new Set(["outcome_unknown", "unknown", "pending", "in_progress", "failed", "error", "rejected", "denied", "draft_not_created"]);
const validReceipt = value => record(value) && !value.error &&
  (!Object.hasOwn(value, "ok") || value.ok === true) &&
  (!Object.hasOwn(value, "success") || value.success === true) &&
  (!Object.hasOwn(value, "isError") || value.isError === false);

const effectFlags = {
  gmail_create_reply_draft: ["sent", false],
  "create-draft": ["sent", false],
  gmail_send_message: ["sent", true],
  "send-draft": ["sent", true],
  "modify-message": ["modified", true],
  google_calendar_create_event: ["created", true],
  "patch-event": ["changed", true],
  zoom_create_meeting: ["created", true],
  slack_send_message: ["sent", true],
};

function matchesEffectFlag(value, operation) {
  const [key, expected] = effectFlags[operation];
  return !Object.hasOwn(value, key) || value[key] === expected;
}

function unwrapActionReceipt(value, operation) {
  for (let depth = 0; depth < 5; depth++) {
    if (!validReceipt(value) || !matchesEffectFlag(value, operation)) return null;
    if (Object.hasOwn(value, "result")) {
      if (value.ok !== true || negativeStatus.has(value.status)) return null;
      value = value.result;
    } else if (Object.hasOwn(value, "structuredContent")) {
      if (negativeStatus.has(value.status)) return null;
      value = value.structuredContent;
    } else if (Object.hasOwn(value, "content")) {
      if (negativeStatus.has(value.status) || !Array.isArray(value.content) || value.content.length !== 1) return null;
      const [item] = value.content;
      if (item?.type !== "text" || typeof item.text !== "string") return null;
      try {
        value = JSON.parse(item.text);
      } catch {
        return null;
      }
    } else {
      return value;
    }
  }
  return null;
}

function httpsUrl(value) {
  if (!nonempty(value) || !/^https:\/\//i.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function classifyActionReceipt(operation, response, request) {
  if (!Object.hasOwn(effectFlags, operation)) return unknownReceipt;
  const receipt = unwrapActionReceipt(response, operation);
  if (!receipt) return unknownReceipt;

  if (operation === "gmail_create_reply_draft") {
    const draft = receipt.draft ?? receipt.data ?? receipt;
    if (!validReceipt(draft) || !matchesEffectFlag(draft, operation)) return unknownReceipt;
    if (draft.status === "draft_not_created" && draft.sent === false && draft.replay === true &&
        nonempty(draft.actionId) && nonempty(draft.code) && draft.draftId == null && draft.id == null &&
        receipt.draftId == null && receipt.id == null &&
        (receipt === draft || receipt.status === undefined || receipt.status === draft.status)) return rejectedReceipt;
    if (negativeStatus.has(receipt.status) || negativeStatus.has(draft.status)) return unknownReceipt;
    const draftId = draft.status === "draft_created" ? draft.draftId
      : draft.status === undefined ? draft.draftId ?? draft.id : undefined;
    return nonempty(draftId) ? confirmedReceipt({ draftId }) : unknownReceipt;
  }

  if (negativeStatus.has(receipt.status)) return unknownReceipt;
  switch (operation) {
    case "gmail_send_message":
      return receipt.status === "complete" && nonempty(receipt.messageId)
        ? confirmedReceipt({ messageId: receipt.messageId }) : unknownReceipt;
    case "create-draft": {
      const draft = receipt.draft ?? receipt.data ?? receipt;
      if (!validReceipt(draft) || negativeStatus.has(draft.status) || !matchesEffectFlag(draft, operation)) return unknownReceipt;
      const draftId = draft.draftId ?? draft.id;
      return nonempty(draftId) ? confirmedReceipt({ draftId }) : unknownReceipt;
    }
    case "send-draft":
    case "modify-message": {
      const messageId = receipt.messageId ?? receipt.id;
      if (!nonempty(messageId) || (operation === "modify-message" && messageId !== request.args.id)) return unknownReceipt;
      return confirmedReceipt({ messageId });
    }
    case "google_calendar_create_event":
    case "patch-event": {
      const event = receipt.event ?? receipt;
      if (!validReceipt(event) || negativeStatus.has(event.status) || !matchesEffectFlag(event, operation)) return unknownReceipt;
      const eventId = event.id ?? event.eventId;
      if (!nonempty(eventId) || (operation === "patch-event" && eventId !== request.args.eventId)) return unknownReceipt;
      return confirmedReceipt({ eventId, link: event.htmlLink ?? receipt.htmlLink });
    }
    case "zoom_create_meeting": {
      const meeting = receipt.meeting ?? receipt;
      if (!validReceipt(meeting) || negativeStatus.has(meeting.status) || !matchesEffectFlag(meeting, operation)) return unknownReceipt;
      const meetingId = meeting.id ?? meeting.meetingId;
      const joinUrl = meeting.join_url ?? meeting.joinUrl ?? receipt.joinUrl ?? receipt.join_url;
      return (nonempty(meetingId) || (Number.isSafeInteger(meetingId) && meetingId > 0)) && httpsUrl(joinUrl)
        ? confirmedReceipt({ meetingId, joinUrl }) : unknownReceipt;
    }
    case "slack_send_message": {
      const ts = receipt.ts ?? receipt.message?.ts;
      const channel = receipt.channel;
      if (receipt.message !== undefined && (!validReceipt(receipt.message) || negativeStatus.has(receipt.message.status) ||
          !matchesEffectFlag(receipt.message, operation) || (receipt.message.channel !== undefined && receipt.message.channel !== channel))) return unknownReceipt;
      return nonempty(ts) && /^\d+\.\d+$/.test(ts) && channel === request.channel
        ? confirmedReceipt({ ts, channel }) : unknownReceipt;
    }
    default:
      return unknownReceipt;
  }
}

export function actionTools({ mcp, unattended = false }) {
  const has = name => mcp.has?.(name) ?? false;
  const unresolvedKeys = new Set();
  const attempt = async (name, args, done, identity = args) => {
    const idempotencyKey = keyFor(name, identity);
    if (unresolvedKeys.has(idempotencyKey)) return { error: actionErrors.unknown };
    if (!has(name)) return { error: actionErrors.rejected };

    unresolvedKeys.add(idempotencyKey);
    let receipt = unknownReceipt;
    try {
      const result = await mcp.call(name, { ...args, confirmed: true, idempotencyKey });
      const operation = name === "call_service_connection_action" ? args.tool : name;
      receipt = classifyActionReceipt(operation, result, args);
    } catch {
      // A transport failure cannot prove whether the provider applied the action.
    }
    if (receipt.outcome !== "unknown") unresolvedKeys.delete(idempotencyKey);
    return receipt.outcome === "confirmed" ? done(receipt.identifiers) : { error: actionErrors[receipt.outcome] };
  };
  const provider = (connectionId, tool, args, done) => attempt("call_service_connection_action", { connectionId, tool, args }, done);

  const tools = [
    { name: "email_draft_reply", needs: "gmail_create_reply_draft", draft: true, reply: true,
      schema: z.strictObject({ connectionId: connection, threadId: id, parentMessageId: id.describe("The message being answered, from the thread read."),
        body: z.string().trim().min(1).max(20_000) }),
      description: "Save an unsent reply in Alex's Gmail drafts, inside the thread it answers. Nothing is sent.",
      run: args => attempt("gmail_create_reply_draft", args, ({ draftId }) => ({ saved: "draft", draftId, did: "Saved a reply draft in Gmail" }),
        unattended ? { connectionId: args.connectionId, threadId: args.threadId, parentMessageId: args.parentMessageId } : args) },
    { name: "email_draft_new", needs: "call_service_connection_action", draft: true,
      schema: z.strictObject({ connectionId: connection, to: z.array(address).min(1).max(20), cc: z.array(address).max(20).optional(),
        subject: line(300), body: z.string().trim().min(1).max(20_000) }),
      description: "Save a new, unsent email in Alex's Gmail drafts. Nothing is sent.",
      run: ({ connectionId, ...message }) => provider(connectionId, "create-draft", { raw: mime(message) },
        ({ draftId }) => ({ saved: "draft", draftId, did: `Saved a draft to ${message.to.join(", ")}: ${message.subject}` })) },
    { name: "email_send_new", needs: "gmail_send_message", outward: true,
      schema: z.strictObject({ connectionId: connection, to: address, subject: line(300), body: z.string().trim().min(1).max(20_000) }),
      description: "Send a new email from Alex's account to one person. Only when Alex asked for this exact email to be sent. For several recipients or a copy line, save a draft and send that.",
      run: args => attempt("gmail_send_message", args, () => ({ sent: true, to: args.to, did: `Sent an email to ${args.to}: ${args.subject}` })) },
    { name: "email_send_draft", needs: "call_service_connection_action", outward: true,
      schema: z.strictObject({ connectionId: connection, draftId: id, about: line(300).describe("Who the draft is to and what it says, in one line.") }),
      description: "Send a draft that is already saved in Alex's Gmail, such as a reply draft. Only when Alex asked for it to be sent.",
      describe: async ({ connectionId, draftId: wanted, about }) => {
        const draft = await mcp.call("read_service_connection", { connectionId, tool: "get-draft", args: { id: wanted } }).catch(() => null);
        return `Send the saved email draft described as: ${about}${draft ? `\nThe draft as stored:\n${JSON.stringify(draft).slice(0, 3000)}` : ""}`;
      },
      run: ({ connectionId, draftId: wanted, about }) => provider(connectionId, "send-draft", { id: wanted }, () => ({ sent: true, did: `Sent the draft: ${about}` })) },
    { name: "email_file", needs: "call_service_connection_action",
      schema: z.strictObject({ connectionId: connection, messageId: id, action: z.enum(Object.keys(filing)) }),
      description: "File one message in Alex's Gmail: archive it, return it to the inbox, mark it read or unread, or star it. Every one of these can be undone. Nothing is deleted.",
      async run({ connectionId, messageId, action }) {
        if (typeof action !== "string" || !Object.hasOwn(filing, action)) return { error: "Invalid filing action." };
        return provider(connectionId, "modify-message", { id: messageId, ...filing[action] },
          () => ({ done: action, did: `Filed a message (${action.replace("_", " ")})` }));
      } },
    { name: "calendar_event_create", needs: "google_calendar_create_event", outward: true,
      schema: z.strictObject({ connectionId: connection, summary: line(300), description: z.string().trim().min(1).max(5000).describe("The purpose or agenda, and the meeting link when there is one."),
        startDateTime: moment, endDateTime: moment, timeZone: line(100).optional(), location: line(500).optional(), calendarId: line(200).optional(),
        attendees: z.array(z.strictObject({ email: address, displayName: line(200).optional() })).max(50).describe("Everyone Alex asked to invite. They are sent an invitation. Empty when it is only for him.") }),
      description: "Put an event on Alex's calendar and invite the people he named. Only when Alex asked for this event.",
      run: args => attempt("google_calendar_create_event", args, ({ eventId, link }) => ({ created: true, eventId, link,
        did: `Created the event “${args.summary}”${args.attendees.length ? ` and invited ${args.attendees.map(person => person.email).join(", ")}` : ""}` })) },
    { name: "calendar_event_change", needs: "call_service_connection_action", outward: true,
      schema: z.strictObject({ connectionId: connection, eventId: z.string().trim().min(1).max(300), calendarId: line(200).optional(), summary: line(300).optional(),
        description: z.string().trim().min(1).max(5000).optional(), location: line(500).optional(), startDateTime: moment.optional(), endDateTime: moment.optional(),
        timeZone: line(100).optional() }),
      description: "Change an existing event on Alex's calendar: its time, title, place or description. Only when Alex asked for this change. Anyone invited is told.",
      run: ({ connectionId, startDateTime, endDateTime, timeZone, ...rest }) => provider(connectionId, "patch-event", { ...rest,
        ...(startDateTime ? { start: { dateTime: startDateTime, ...(timeZone ? { timeZone } : {}) } } : {}),
        ...(endDateTime ? { end: { dateTime: endDateTime, ...(timeZone ? { timeZone } : {}) } } : {}) },
      () => ({ changed: true, did: `Changed the calendar event ${rest.summary ? `“${rest.summary}”` : rest.eventId}` })) },
    { name: "zoom_meeting_create", needs: "zoom_create_meeting", outward: true,
      schema: z.strictObject({ connectionId: connection, topic: line(200), agenda: z.string().trim().min(1).max(2000), startDateTime: moment,
        durationMinutes: z.number().int().min(5).max(480).optional(), timezone: line(100).optional() }),
      description: "Create a Zoom meeting on Alex's account and get its join link. Only when Alex asked for a meeting. Put the link in the calendar event you create next.",
      run: args => attempt("zoom_create_meeting", args, ({ joinUrl, meetingId }) => ({ created: true, joinUrl, meetingId,
        did: `Created the Zoom meeting “${args.topic}”` })) },
    { name: "slack_message_send", needs: "slack_send_message", outward: true,
      schema: z.strictObject({ connectionId: connection, channel: z.string().regex(/^[A-Z0-9]{6,20}$/).describe("The channel ID, from a Slack read."), text: z.string().trim().min(1).max(4000) }),
      description: "Send a message to a Slack channel as Alex. Only when Alex asked for this exact message to be sent.",
      run: args => attempt("slack_send_message", args, () => ({ sent: true, did: `Sent a Slack message to ${args.channel}` })) },
  ];
  return tools.filter(tool => has(tool.needs));
}
