import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const escapeXml = value => value.replace(/[&<>]/g, mark => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[mark]);

export function fillSettings(template, values) {
  const quoted = value => (/^[A-Za-z0-9_+./:@-]*$/.test(value) ? value : `"${value.replace(/["\\\n\r]/g, " ").trim()}"`);
  const pending = new Map(Object.entries(values).filter(([, value]) => typeof value === "string" && value.trim()).map(([key, value]) => [key, value.trim()]));
  const lines = template.split("\n").map(line => {
    const match = /^(?:# )?([A-Z_]+)=/.exec(line);
    if (!match || !pending.has(match[1])) return line;
    const value = pending.get(match[1]);
    pending.delete(match[1]);
    return `${match[1]}=${quoted(value)}`;
  });
  for (const [key, value] of pending) lines.push(`${key}=${quoted(value)}`);
  return lines.join("\n");
}

export const launchAgent = (label, command) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${escapeXml(label)}</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/open</string><string>-a</string><string>Terminal</string><string>${escapeXml(command)}</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`;

const names = ["EA_OWNER_NUMBER", "EA_OWNER_NAME", "EA_OWNER_ABOUT", "EA_PROVIDER", "OPENROUTER_API_KEY", "VENICE_API_KEY", "XFIELD_API_KEY", "MCP_SCRAPER_API_KEY", "FAL_KEY", "EA_AGENTS", "EA_MEMORY", "EA_STATE_VAULT", "EA_TIME_ZONE", "IMSG_BIN"];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--launch-agent") {
    const [, , , file, label, command] = process.argv;
    await writeFile(file, launchAgent(label, command), { mode: 0o644 });
  } else {
    const file = process.argv[2];
    const values = Object.fromEntries(names.map(name => [name, process.env[name] ?? ""]));
    if (values.IMSG_BIN === "/opt/homebrew/bin/imsg") values.IMSG_BIN = "";
    await writeFile(file, fillSettings(await readFile(file, "utf8"), values), { mode: 0o600 });
  }
}
