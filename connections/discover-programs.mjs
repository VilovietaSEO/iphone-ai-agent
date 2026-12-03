import { pickProgramNames } from "./pick-program-names.mjs";

export async function discoverPrograms({ folders, enabled, listFolder, isProgram, run }) {
  const places = [];
  for (const folder of folders) {
    const entries = await listFolder(folder).catch(() => []);
    const found = [];
    for (const name of entries) if (await isProgram(folder, name)) found.push(name);
    const picked = pickProgramNames({ names: found, enabled });
    if (picked.names.length) places.push({ folder, programs: picked.names, ...(picked.more ? { more: true } : {}) });
  }
  const brewed = await run("brew", ["leaves"], 30);
  const homebrew = brewed.missing || brewed.exitCode !== 0 ? undefined : pickProgramNames({ names: brewed.stdout.split(/\s+/).filter(Boolean), enabled });
  return {
    folders: places,
    ...(homebrew?.names.length ? { homebrew: homebrew.names, ...(homebrew.more ? { homebrewMore: true } : {}) } : {}),
    note: "These are programs found for the account the assistant runs as, not yet switched on for the site tools. Homebrew package names can differ from a program's own name. Switch one on with site_program_add when the owner asks to use it.",
  };
}
