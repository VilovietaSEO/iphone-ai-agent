export const defaultOwnerName = "Alex";
const namePattern = /^[\p{L}][\p{L}\p{M}' .-]{0,39}$/u;

export function ownerNamer(name) {
  const chosen = String(name ?? "").trim() || defaultOwnerName;
  if (!namePattern.test(chosen)) throw new Error("The owner's name must be a plain first name of at most 40 letters.");
  if (chosen === defaultOwnerName) return { name: chosen, text: value => value, complete: complete => complete };
  const text = value => (typeof value === "string" ? value.replace(/\bAlex\b/g, chosen) : value);
  const deep = value => (typeof value === "string" ? text(value) : Array.isArray(value) ? value.map(deep)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, deep(inner)])) : value);
  const alias = `\n\nThe person you work for is ${chosen}. A few runtime notes and labels still carry the name this assistant was first written for, ${defaultOwnerName}; wherever that name labels your owner, it means ${chosen}.`;
  return { name: chosen, text,
    complete: complete => (messages, tools, ...rest) => {
      let told = false;
      const renamed = messages.map(message => {
        if (message.role !== "system") return message;
        const content = deep(message.content);
        if (told || typeof content !== "string") return { ...message, content };
        told = true;
        return { ...message, content: content + alias };
      });
      return complete(renamed, tools ? deep(tools) : tools, ...rest);
    } };
}
