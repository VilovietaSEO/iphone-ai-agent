export const vercelReadKinds = Object.freeze(["projects", "deployments", "domains", "inspect", "build_logs"]);

const projectName = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const teamName = /^[a-z0-9][a-z0-9-]{0,63}$/;
const deploymentAddress = /^(?:https:\/\/)?[a-z0-9][a-z0-9.-]{0,200}\.vercel\.app\/?$/i;

export function buildVercelRead({ what, project, scope, deployment }) {
  if (!vercelReadKinds.includes(what)) return { error: `Choose one of: ${vercelReadKinds.join(", ")}.` };
  if (project !== undefined && !projectName.test(project)) return { error: "A project name is lower-case letters, digits, dots, hyphens and underscores." };
  if (scope !== undefined && !teamName.test(scope)) return { error: "A team scope is lower-case letters, digits and hyphens." };
  const where = scope ? ["--scope", scope] : [];
  if (what === "projects") return { args: [...where, "project", "ls"] };
  if (what === "domains") return { args: [...where, "domains", "ls"] };
  if (what === "deployments") return { args: [...where, "ls", ...(project ? [project] : [])] };
  if (!deployment || !deploymentAddress.test(deployment)) return { error: "Give the deployment's address, which ends in .vercel.app. Find it with what set to deployments." };
  const address = deployment.replace(/\/$/, "");
  return { args: [...where, "inspect", address, ...(what === "build_logs" ? ["--logs"] : [])] };
}
