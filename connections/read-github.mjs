import { buildRepoList, buildWorkList, orgListArguments } from "./build-github-command.mjs";
import { parseGithubRows, parseOrganisations } from "./parse-github-output.mjs";

const missing = { error: "GitHub's program is not installed for this assistant. Check connections_overview for how to install it." };
const notSignedIn = "The command did not succeed. If it says not signed in, start the sign-in with site_connect.";

const shown = (rows, limit) => ({ count: rows.length, more: rows.length >= limit });

export async function readGithubRepos({ request, run }) {
  const built = buildRepoList(request);
  if (built.error) return { error: built.error };
  const done = await run("gh", built.args, 60);
  if (done.missing) return missing;
  if (done.exitCode !== 0) return { error: notSignedIn };
  const parsed = parseGithubRows("repos", done.stdout);
  if (parsed.error) return { error: parsed.error };
  const limit = Number(built.args[built.args.indexOf("--limit") + 1]);
  const orgs = request.owner ? undefined : parseOrganisations((await run("gh", orgListArguments, 30)).stdout);
  return {
    ...shown(parsed.rows, limit),
    repos: parsed.rows.map(({ owner, ...row }) => ({ ...row, owner: owner.login })),
    ...(orgs ? { organisations: orgs } : {}),
    ...(shown(parsed.rows, limit).more ? { note: "There may be more. Ask for another owner, or a larger limit up to 100." } : {}),
  };
}

export async function readGithubWork({ request, run }) {
  const built = buildWorkList(request);
  if (built.error) return { error: built.error };
  const done = await run("gh", built.args, 60);
  if (done.missing) return missing;
  if (done.exitCode !== 0) return { error: notSignedIn };
  const parsed = parseGithubRows(request.kind, done.stdout);
  if (parsed.error) return { error: parsed.error };
  const limit = Number(built.args[built.args.indexOf("--limit") + 1]);
  return { kind: request.kind, ...shown(parsed.rows, limit), items: parsed.rows };
}
