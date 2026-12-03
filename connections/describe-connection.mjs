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
  github: "your repositories, pull requests, issues and runs through the saved token (github_repos_list, github_work_list), and keyword search (github_search)",
  vercel: "project names, with how many there are (vercel_search)",
};

const seenThroughAccount = "what the connected account allows: accounts_list with the service name lists what can be read and done, and read_service_connection and export_connected_service_data read it";

function programStep(facts) {
  if (!facts.switchedOn) return "Switch the program on with site_program_add, then check again.";
  if (!facts.installed) return installLine[facts.service];
  if (facts.signedIn === false) return "Start the sign-in with site_connect and send the owner the link.";
  return null;
}

function nextStep(facts, routes) {
  const step = programStep(facts);
  if (!step) return "Nothing to do.";
  if (routes.includes(connectionRoute.account)) return `Reading works through the connected account. To run commands and deploy as well: ${step}`;
  if (routes.includes(connectionRoute.token)) return `Reading works through the saved token. To run commands and deploy as well: ${step}`;
  return step;
}

export function describeConnection(given) {
  const facts = programFactsSchema.parse(given);
  const usable = facts.installed && facts.signedIn === true;
  const working = facts.accounts.some(account => account.working);
  const routes = [
    ...(usable ? [connectionRoute.program] : []),
    ...(facts.tokenRoute && seenThroughToken[facts.service] ? [connectionRoute.token] : []),
    ...(working ? [connectionRoute.account] : []),
  ];
  const sees = [
    ...(usable ? [seenThroughProgram[facts.service]] : []),
    ...(routes.includes(connectionRoute.token) ? [seenThroughToken[facts.service]] : []),
    ...(working ? [seenThroughAccount] : []),
  ];
  return connectionSchema.parse({
    service: facts.service, routes, installed: facts.installed, signedIn: facts.signedIn,
    ...(facts.account ? { account: facts.account } : {}),
    ...(facts.folder ? { folder: facts.folder } : {}),
    connectedAccounts: facts.accounts, sees, next: nextStep(facts, routes),
    ...(!facts.accountsRead ? { note: "The list of connected accounts could not be read, so that route is not shown." } : {}),
  });
}
