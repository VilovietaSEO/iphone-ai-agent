import { loadSkill } from "../skill-system/skills.mjs";

export const skillToolCallId = (skill, resource) =>
  resource === "SKILL.md" ? `skill-${skill}` : `skill-${skill}-${resource}`;

export const buildSkillToolMessages = loadedSkills => {
  if (!loadedSkills.length) return [];
  const sorted = [...loadedSkills].sort((a, b) => a.skill.localeCompare(b.skill));
  const calls = sorted.map(({ skill, resource }) => ({
    id: skillToolCallId(skill, resource),
    type: "function",
    function: { name: loadSkill.name, arguments: JSON.stringify({ skill }) },
  }));
  return [
    { role: "assistant", content: null, tool_calls: calls },
    ...sorted.map((loaded, at) => ({ role: "tool", tool_call_id: calls[at].id, content: JSON.stringify(loaded) })),
  ];
};
