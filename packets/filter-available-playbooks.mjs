export const playbookRequirements = Object.freeze({
  mail: ["gmail_search_messages"],
  crm: ["crm_person_get"],
  research: ["search_serp"],
});

export function filterAvailablePlaybooks(playbooks, hasTool) {
  return Object.fromEntries(Object.entries(playbooks).filter(([name]) => (playbookRequirements[name] ?? []).every(hasTool)));
}
