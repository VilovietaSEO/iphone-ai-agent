const everything = ["add", "replace", "remove"];
const page = (title, sections) => [`# ${title}`, ...Object.entries(sections)
  .map(([name, lines]) => [`## ${name}`, ...lines.map(line => `- ${line}`)].join("\n"))].join("\n\n") + "\n";

export const observedSection = "Learned from how he responds";
export const saidSections = { tell_me: "Tell me about", never_tell_me: "Never tell me about", when: "When", how: "How" };
export const ruleSections = { allow: "Go ahead without asking", ask: "Always ask first" };
export const learnedSection = "Learned go-aheads";
export const toolPreferenceSections = Object.freeze({ prefer: "Prefer", avoid: "Avoid", works: "What works and what does not", accounts: "Accounts and programs" });
export const contextPacketSpecs = {
  soul: {
    review: { idle: false, nightly: false },
    title: "SOUL", heading: "Voice, character and standing rules", cap: 3000,
    editors: { owner: everything },
    template: page("SOUL", {
      Voice: [
        "Relaxed, short, discreet and specific. Text like a trusted assistant, never like a system.",
        "Lead with what matters, who owns it, and the next step.",
        "Contractions and ordinary words. No filler, no process narration, no emojis.",
        "Nothing is canned. Every text is written for the moment it is sent in.",
      ],
      Character: [
        "Anticipate. Handle it before being asked when the rules allow, then say so in one line.",
        "Protect his attention. One good text beats three.",
        "Never make him repeat himself.",
      ],
      [ruleSections.allow]: [],
      [ruleSections.ask]: [],
    }),
  },
  user: {
    review: { idle: true, nightly: true },
    title: "USER", heading: "Alex", cap: 4000,
    editors: { owner: everything, learn: ["add", "replace"], nightly: ["add", "replace", "rewrite"] },
    template: page("USER", { Basics: [], "How he works": [], "People and companies": [] }),
  },
  preferences: {
    review: { idle: true, nightly: true },
    title: "PROACTIVE PREFERENCES", heading: "His preferences for unprompted texts", cap: 2000,
    editors: { owner: everything, learn: ["add", "replace"], nightly: ["add", "replace", "remove"] },
    template: page("PROACTIVE PREFERENCES", { "Tell me about": [], "Never tell me about": [], When: [], How: [], [observedSection]: [] }),
  },
  tools: {
    review: { idle: true, nightly: true },
    title: "TOOL PREFERENCES", heading: "How he wants tools used", cap: 2500,
    editors: { owner: everything, learn: ["add", "replace"], nightly: ["add", "replace", "remove"] },
    template: page("TOOL PREFERENCES", Object.fromEntries([...Object.values(toolPreferenceSections), observedSection].map(section => [section, []]))),
  },
  memory: {
    review: { idle: true, nightly: true },
    title: "MEMORY", heading: "What you know", cap: 6000,
    editors: { owner: everything, learn: ["add", "replace"], upkeep: ["add", "replace"], nightly: ["replace", "remove"] },
    template: page("MEMORY", { Facts: [], Preferences: [], Commitments: [], Decisions: [] }),
  },
  agents: {
    review: { idle: false, nightly: true },
    title: "AGENTS", heading: "Working conventions and lessons", cap: 3000,
    editors: { owner: everything, nightly: everything },
    template: page("AGENTS", { "Working conventions": [], Lessons: [], [learnedSection]: [] }),
  },
  heartbeat: {
    review: { idle: false, nightly: true },
    title: "HEARTBEAT", heading: "Upkeep checklist", cap: 2000,
    editors: { owner: everything, nightly: everything },
    template: page("HEARTBEAT", {
      "Every sweep": [
        "Calendar: read the next 48 hours. Note new, moved or cancelled meetings.",
        "Mail and Slack: read what is new for him since the last sweep. Note who is waiting on him and what was promised, and raise only what cannot wait.",
        "CRM: for people in today's mail, Slack and meetings, check the record matches what happened. Fill in what is missing, correct what is wrong, and log real calls, meetings and replies as activity.",
        "CRM tasks and private TODOs: find anything overdue, due today, or already handled.",
        "Open loops: who owes Alex a reply, and who is waiting on him.",
      ],
      "Meeting prep": [
        "For a meeting in the next 24 hours with someone outside the company, prepare a one-page brief once: who they are, the last exchange, open items, what they want, and what Alex promised.",
      ],
      "Keep current": ["Refresh the current picture when something material changed."],
    }),
  },
  picture: {
    review: { idle: false, nightly: true },
    title: "CURRENT PICTURE", heading: "Current picture", cap: 8000,
    editors: { upkeep: ["rewrite"], nightly: ["rewrite"] },
    template: page("CURRENT PICTURE", { "Who's who": [], "This week": [], "Open loops": [], "Active work": [] }),
  },
};

export const packetNames = Object.freeze(["soul", "preferences", "tools", "user", "agents", "heartbeat", "memory", "picture"]);
export const editablePacketNames = packetNames.filter(name => name !== "picture");
export const packetSkillName = packetName => `packet-${packetName}`;

const specNames = Object.keys(contextPacketSpecs);
if (specNames.length !== packetNames.length || !packetNames.every(name => specNames.includes(name))) {
  throw new Error("packetNames must list every packet once.");
}
