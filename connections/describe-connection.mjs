import { connectionRoute, connectionSchema, programFactsSchema } from "./connection.mjs";

const installLine = {
  github: "Install it with brew install gh.",
  vercel: "Install it with npm install -g vercel, which goes to the assistant's own folder.",
  netlify: "Install it with npm install -g netlify-cli, which goes to the assistant's own folder.",
};

const seenThroughProgram = {
  github: "your repositories and organisations (github_repos_list), and pull requests, issues and Actions runs (github_work_list)",
  vercel: "projects, deployments, domains and build logs (vercel_read)",
  netlify: "sites and deploys, by running Netlify's reading commands with site_command",
};

const seenThroughToken = {
  github: "repositories found by keyword (github_search)",
  vercel: "project names, with how many there are (vercel_search)",
};

function routeOf(usable, tokenRoute) {
  if (usable && tokenRoute) return connectionRoute.both;
  if (usable) return connectionRoute.program;
  return tokenRoute ? connectionRoute.token : connectionRoute.none;
}

function nextStep(facts) {
  if (!facts.switchedOn) return `Switch the program on with site_program_add, then check again.`;
  if (!facts.installed) return installLine[facts.service];
  if (facts.signedIn === false) return "Start the sign-in with site_connect and send the owner the link.";
  return "Nothing to do.";
}

export function describeConnection(given) {
  const facts = programFactsSchema.parse(given);
  const usable = facts.installed && facts.signedIn === true;
  const sees = [
    ...(usable ? [seenThroughProgram[facts.service]] : []),
    ...(facts.tokenRoute && seenThroughToken[facts.service] ? [seenThroughToken[facts.service]] : []),
  ];
  return connectionSchema.parse({
    service: facts.service,
    route: routeOf(usable, facts.tokenRoute),
    installed: facts.installed,
    signedIn: facts.signedIn,
    ...(facts.account ? { account: facts.account } : {}),
    ...(facts.folder ? { folder: facts.folder } : {}),
    sees,
    next: nextStep(facts),
  });
}
