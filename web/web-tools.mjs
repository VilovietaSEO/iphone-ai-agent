const reads = new Set([
  "accounts_list", "calendar_events", "search_tools",
  "gmail_get_message", "gmail_get_thread", "gmail_list_messages", "gmail_list_threads", "gmail_search_messages",
  "google_calendar_list_events", "google_calendar_get_event",
]);

export function webToolAllowed(tool) {
  return reads.has(tool.name) && tool.kind !== "write" && tool.write !== true;
}

export const webChatInstructions = "You are answering in the web chat. Read connected Gmail and Google Calendar using the offered tools. Only report actions you completed. Direct the owner to the Reminders panel to set a reminder and to Connect Gmail to authorize Gmail access.";
