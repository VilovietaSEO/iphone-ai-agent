import { z } from "zod";
import { accountNote, connectionService } from "./connection.mjs";
import { githubWorkKinds } from "./build-github-command.mjs";
import { vercelReadKinds } from "./build-vercel-read.mjs";
import { describeConnection } from "./describe-connection.mjs";
import { discoverPrograms } from "./discover-programs.mjs";
import { pickServiceAccounts } from "./pick-service-accounts.mjs";
import { readGithubRepos, readGithubWork } from "./read-github.mjs";
import { readProgramFacts } from "./read-program-facts.mjs";
import { readVercel } from "./read-vercel.mjs";

const failed = { error: "That could not be read right now." };
const safely = run => async args => {
  try { return await run(args); } catch { return failed; }
};

export function connectionTools({ find, run, enabled, tokenRoutes, userFolders, listFolder, isProgram, readAccounts, tokenRun }) {
  const runGithub = async (program, args, seconds) => {
    const first = await run(program, args, seconds);
    if (program !== "gh" || first.exitCode === 0 || !tokenRun) return first;
    try { return { exitCode: 0, stdout: await tokenRun("github", args, seconds * 1000), stderr: "" }; } catch { return first; }
  };
  return [
    { name: "connections_overview", schema: z.strictObject({}),
      description: "Show what is connected for Alex: GitHub, Vercel and Netlify, each with its open routes (the program on this Mac, a saved token, a connected account), whether the program is installed and signed in, which account, what you can see through each route, and the one next step. Use it first whenever he asks what you can see or reach, before you say a service is or is not connected, and whenever a program seems to be missing.",
      run: safely(async () => {
        const inventory = readAccounts ? await readAccounts().catch(() => null) : null;
        const rows = [];
        for (const service of Object.values(connectionService)) {
          const accounts = inventory ? pickServiceAccounts(inventory, service) : [];
          rows.push(describeConnection(await readProgramFacts({ service, find, run, enabled, tokenRoutes, accounts, accountsRead: Boolean(inventory) || !readAccounts })));
        }
        return { connections: rows, note: accountNote };
      }) },
    { name: "github_repos_list", schema: z.strictObject({
        owner: z.string().max(39).optional().describe("A user or organisation name. Leave it out to list the signed-in account's repositories and the organisations it belongs to."),
        limit: z.number().int().min(1).max(100).optional().describe("How many to list. The default is 30.") }),
      description: "List Alex's own GitHub repositories, with whether each is private, when it last changed and the organisations he belongs to. Use it when he asks what is on his GitHub, not github_search, which searches all of GitHub.",
      run: safely(request => readGithubRepos({ request, run: runGithub })) },
    { name: "github_work_list", schema: z.strictObject({
        kind: z.enum(githubWorkKinds).describe("pull_requests, issues or runs for one repository; my_pull_requests for the ones he opened; review_requests for the ones waiting on him."),
        repo: z.string().max(201).optional().describe("owner/name. Needed for pull_requests, issues and runs."),
        state: z.enum(["open", "closed", "merged", "all"]).optional().describe("The default is open. It does not apply to runs."),
        limit: z.number().int().min(1).max(50).optional().describe("How many to list. The default is 30.") }),
      description: "List pull requests, issues or recent Actions runs in a GitHub repository, or the pull requests Alex opened or has been asked to review. It reads and changes nothing.",
      run: safely(request => readGithubWork({ request, run: runGithub })) },
    { name: "vercel_read", schema: z.strictObject({
        what: z.enum(vercelReadKinds).describe("projects, deployments, domains, inspect for one deployment's details, or build_logs for its build output."),
        project: z.string().max(100).optional().describe("A project name, to list only its deployments."),
        scope: z.string().max(64).optional().describe("A Vercel team name, when it is not the account's default."),
        deployment: z.string().max(220).optional().describe("A deployment's address ending in .vercel.app. Needed for inspect and build_logs.") }),
      description: "Read what is in Alex's Vercel through the Vercel program on this Mac: projects, deployments and their status, domains, and one deployment's details or build log. It reads and changes nothing. If the program is missing or not signed in, connections_overview says what to do.",
      run: safely(request => readVercel({ request, run })) },
    { name: "site_program_discover", schema: z.strictObject({}),
      description: "List the command-line programs already on this Mac for the account you run as that are not yet switched on for the site tools, such as ones installed with npm, bun or Homebrew. Use it when Alex asks what you could use, or says he has a program installed.",
      run: safely(() => discoverPrograms({ folders: userFolders, enabled: enabled(), listFolder, isProgram, run })) },
  ];
}
