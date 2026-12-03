import { z } from "zod";

const person = z.object({ login: z.string() }).nullable().optional();
const text = z.string().nullable().optional();

const repoRow = z.object({
  name: z.string(), owner: z.object({ login: z.string() }), url: z.string(), description: text,
  isPrivate: z.boolean(), isArchived: z.boolean().optional(), isFork: z.boolean().optional(), updatedAt: z.string(),
});
const pullRow = z.object({ number: z.number(), title: z.string(), author: person, updatedAt: z.string(), url: z.string(), isDraft: z.boolean().optional() });
const issueRow = z.object({ number: z.number(), title: z.string(), author: person, updatedAt: z.string(), url: z.string(), labels: z.array(z.object({ name: z.string() })).optional() });
const runRow = z.object({
  databaseId: z.number(), displayTitle: z.string(), status: z.string(), conclusion: text, workflowName: text,
  headBranch: text, createdAt: z.string(), url: z.string(),
});
const searchRow = z.object({ repository: z.object({ nameWithOwner: z.string() }), number: z.number(), title: z.string(), url: z.string(), updatedAt: z.string() });

const rowShapes = { repos: repoRow, pull_requests: pullRow, issues: issueRow, runs: runRow, my_pull_requests: searchRow, review_requests: searchRow };

export function parseGithubRows(kind, raw) {
  const shape = rowShapes[kind];
  let payload;
  try { payload = JSON.parse(raw); } catch { return { error: "GitHub's answer could not be read." }; }
  const parsed = z.array(shape).safeParse(payload);
  if (!parsed.success) return { error: "GitHub's answer was not in the expected shape." };
  return { rows: parsed.data };
}

export function parseOrganisations(raw) {
  try {
    const parsed = z.array(z.string()).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch { return []; }
}
