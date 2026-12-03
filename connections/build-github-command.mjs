export const githubWorkKinds = Object.freeze(["pull_requests", "issues", "runs", "my_pull_requests", "review_requests"]);

const ownerName = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const repoName = /^[A-Za-z0-9][\w.-]{0,99}\/(?!\.{1,2}$)[\w.-]{1,100}$/;
const states = ["open", "closed", "merged", "all"];

export const repoFields = "name,owner,url,description,isPrivate,isArchived,isFork,updatedAt";
const pullFields = "number,title,author,updatedAt,url,isDraft";
const issueFields = "number,title,author,updatedAt,url,labels";
const runFields = "databaseId,displayTitle,status,conclusion,workflowName,headBranch,createdAt,url";
const searchFields = "repository,number,title,url,updatedAt";

export const clampLimit = (value, most) => Math.min(most, Math.max(1, Number.isInteger(value) ? value : 30));

export function buildRepoList({ owner, limit }) {
  if (owner !== undefined && !ownerName.test(owner)) return { error: "An owner is a GitHub user or organisation name." };
  return { args: ["repo", "list", ...(owner ? [owner] : []), "--limit", String(clampLimit(limit, 100)), "--json", repoFields] };
}

export const orgListArguments = ["api", "user/orgs", "--jq", "[.[].login]"];

export function buildWorkList({ kind, repo, state = "open", limit }) {
  if (!githubWorkKinds.includes(kind)) return { error: `Choose one of: ${githubWorkKinds.join(", ")}.` };
  const count = String(clampLimit(limit, 50));
  if (kind === "my_pull_requests" || kind === "review_requests") {
    const who = kind === "my_pull_requests" ? ["--author", "@me"] : ["--review-requested", "@me"];
    return { args: ["search", "prs", ...who, "--state", "open", "--limit", count, "--json", searchFields] };
  }
  if (typeof repo !== "string" || !repoName.test(repo)) return { error: "Give the repository as owner/name." };
  if (!states.includes(state)) return { error: `A state is one of: ${states.join(", ")}.` };
  if (kind === "runs") return { args: ["run", "list", "--repo", repo, "--limit", count, "--json", runFields] };
  const noun = kind === "pull_requests" ? "pr" : "issue";
  return { args: [noun, "list", "--repo", repo, "--state", state, "--limit", count, "--json", kind === "pull_requests" ? pullFields : issueFields] };
}
