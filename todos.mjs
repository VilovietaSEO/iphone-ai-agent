import { randomUUID } from "node:crypto";
import { z } from "zod";

const instant = z.number().int().nonnegative();
const date = z.iso.date();
const title = z.string().trim().min(1).max(150);
const note = z.string().trim().min(1).max(220);
const day = 86_400_000;
const maxTodos = 60;
const key = text => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export const todoSchema = z.strictObject({
  id: z.uuid(), title, note: note.optional(), due: date.optional(),
  source: z.string().max(64).optional(), updatedAt: instant, doneAt: instant.optional(),
});

export const activitySchema = z.strictObject({
  at: instant, summary: z.string().max(180),
});

export function recordActivity(state, at, summary) {
  state.activity = [...(state.activity ?? []).filter(item => item.at >= at - 2 * day), {
    at, summary: summary.slice(0, 180),
  }].slice(-12);
}

export function openTodos(state) {
  return (state.todos ?? []).filter(item => !item.doneAt)
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.updatedAt - a.updatedAt);
}

export function workingContext(state, now, { maxItems = 10 } = {}) {
  const pending = openTodos(state);
  const todoWorkingContext = {
    openCount: pending.length,
    open: pending.slice(0, maxItems).map(({ id, title, due, note }) => ({
      id, title, due, note: note?.slice(0, 130),
    })),
    recent: (state.activity ?? []).filter(item => item.at >= now - 2 * day).slice(-5),
  };
  return todoWorkingContext.openCount || todoWorkingContext.recent.length ? todoWorkingContext : null;
}

export function saveTodo(state, todoChanges, now) {
  state.todos = (state.todos ?? []).filter(item => !item.doneAt || item.doneAt >= now - 7 * day);
  const { id, title: nextTitle, note: nextNote, due, source } = todoChanges;
  const existing = id ? state.todos.find(item => item.id === id) :
    state.todos.find(item => (source && item.source === source) || key(item.title) === key(nextTitle));
  if (id && (!existing || existing.doneAt)) return { error: "Open task not found." };
  if (existing?.doneAt) return { item: existing, duplicate: true };
  if (existing && source && existing.source !== source) return { item: existing, duplicate: true };
  const candidateTodo = existing ? { ...existing } : { id: randomUUID(), title: nextTitle };
  if (!existing && state.todos.length >= maxTodos) return { error: "The TODO list is full." };
  if (!source && nextTitle) candidateTodo.title = nextTitle;
  if (typeof nextNote === "string") candidateTodo.note = nextNote;
  if (nextNote === null) delete candidateTodo.note;
  if (typeof due === "string") candidateTodo.due = due;
  if (due === null) delete candidateTodo.due;
  if (source) candidateTodo.source = source;
  if (existing && JSON.stringify(candidateTodo) === JSON.stringify(existing)) return { item: existing, duplicate: true };
  candidateTodo.updatedAt = now;
  const nextTodoList = existing
    ? state.todos.map(item => item.id === candidateTodo.id ? candidateTodo : item)
    : [...state.todos, candidateTodo];
  if (Buffer.byteLength(JSON.stringify(nextTodoList)) > 15_000) return { error: "The TODO list is full." };
  state.todos = nextTodoList;
  recordActivity(state, now, `${existing ? "Updated TODO" : "Added TODO"} — ${candidateTodo.title}`);
  return { item: candidateTodo, updated: !!existing };
}

export function todoTools(state, now, allowChanges) {
  const read = { name: "todo_list", schema: z.strictObject({}),
    description: "List the assistant's private open TODO items, including IDs and recorded due dates.",
    run: () => ({ items: openTodos(state) }) };
  if (!allowChanges) return [read];
  return [read,
    { name: "todo_add", schema: z.strictObject({ title, note: note.optional(), due: date.optional() }),
      description: "Save an explicitly requested owner TODO. Check for duplicates first. Set due only if known.",
      run: args => saveTodo(state, args, now()) },
    { name: "todo_update", schema: z.strictObject({ id: z.uuid(), title: title.optional(),
      note: note.nullable().optional(), due: date.nullable().optional() }),
      description: "Change an explicitly requested existing TODO by its exact ID. Null clears note or due date.",
      run: args => saveTodo(state, args, now()) },
    { name: "todo_complete", schema: z.strictObject({ id: z.uuid() }),
      description: "Mark the exact TODO complete when Alex explicitly confirms it is done.",
      run: ({ id }) => {
        const todoToComplete = state.todos?.find(row => row.id === id && !row.doneAt);
        if (!todoToComplete) return { error: "Open task not found." };
        todoToComplete.doneAt = now();
        todoToComplete.updatedAt = todoToComplete.doneAt;
        recordActivity(state, todoToComplete.doneAt, `Completed TODO — ${todoToComplete.title}`);
        return { item: todoToComplete, completed: true };
      } },
  ];
}
