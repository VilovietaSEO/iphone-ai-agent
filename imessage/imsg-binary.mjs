import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { readFileSync, realpathSync } from "node:fs";

export function configuredImsg(env, architecture = process.arch) {
  return env.IMSG_BIN || (architecture === "x64" ? "/usr/local/bin/imsg" : "/opt/homebrew/bin/imsg");
}

if (import.meta.main ?? (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)) {
  const file = process.argv[2];
  let settings = {};
  if (file) {
    try {
      settings = parseEnv(readFileSync(file, "utf8"));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  process.stdout.write(configuredImsg({ IMSG_BIN: process.env.IMSG_BIN || settings.IMSG_BIN }));
}
