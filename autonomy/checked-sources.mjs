const sources = [[/^gmail_|^outlook_.*message/, "your mail"], [/calendar|_events?$/, "your calendar"], [/^crm_/, "the CRM"],
  [/^slack_/, "Slack"], [/^memory_|^standing_|^self_|^todo_|^scheduled_task_/, "my notes"], [/search_serp|youtube|extract_url/, "the web"]];

export const checkedSources = names => [...new Set(names.flatMap(name =>
  sources.find(([pattern]) => pattern.test(name))?.[1] ?? []))];
