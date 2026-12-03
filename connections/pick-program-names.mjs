import { programName } from "../cloud/site-command-rules.mjs";

export const mostNamesPerPlace = 120;

export function pickProgramNames({ names, enabled }) {
  const taken = new Set(enabled);
  const fit = [...new Set(names)].filter(name => programName.test(name) && !taken.has(name)).sort();
  return { names: fit.slice(0, mostNamesPerPlace), more: fit.length > mostNamesPerPlace };
}
