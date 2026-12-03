import { buildVercelRead } from "./build-vercel-read.mjs";

const mostCharacters = 12_000;

export async function readVercel({ request, run }) {
  const built = buildVercelRead(request);
  if (built.error) return { error: built.error };
  const done = await run("vercel", built.args, 60);
  if (done.missing) return { error: "Vercel is not installed for this assistant. Check connections_overview for how to install it." };
  const text = (done.stdout + (done.exitCode === 0 ? "" : "\n" + done.stderr)).trim();
  const shown = text.length > mostCharacters ? text.slice(-mostCharacters) : text;
  return {
    what: request.what, exitCode: done.exitCode, output: shown,
    ...(text.length > mostCharacters ? { note: `Only the last ${mostCharacters} characters are shown.` } : {}),
    ...(done.exitCode !== 0 ? { note: "The command did not succeed. If it says not signed in, start the sign-in with site_connect." } : {}),
  };
}
