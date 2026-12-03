import { dirname } from "node:path";
import { signIn } from "../cloud/site-command-rules.mjs";
import { programFactsSchema } from "./connection.mjs";

const accountName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export async function readProgramFacts({ service, find, run, enabled, tokenRoutes, accounts = [], accountsRead = true }) {
  const { program, read, account } = signIn[service];
  const base = { service, program, switchedOn: enabled().includes(program), tokenRoute: tokenRoutes.includes(service), accounts, accountsRead };
  const file = base.switchedOn ? await find(program) : null;
  if (!file) return programFactsSchema.parse({ ...base, installed: false, signedIn: null });
  const signedIn = (await run(program, read, 30)).exitCode === 0;
  const named = signedIn && account ? await run(program, account, 30) : null;
  const last = named?.exitCode === 0 ? named.stdout.trim().split(/\s+/).at(-1) : undefined;
  return programFactsSchema.parse({ ...base, installed: true, folder: dirname(file), signedIn, ...(accountName.test(last ?? "") ? { account: last } : {}) });
}
