import { execFile } from "node:child_process";
import { homedir, networkInterfaces } from "node:os";
import { z } from "zod";

export const tailscalePlaces = ["/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/usr/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];
export const tailscaleAddress = /^100\.(?:6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$/;

const mostDevices = 50;
const dnsName = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const signInLink = /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9/_.~%?=&-]{1,300}$/;
const next = {
  missing: "Alex installs Tailscale on this Mac from tailscale.com/download or the Mac App Store and signs in, and then you check again.",
  stopped: "Alex opens the Tailscale app on this Mac and switches it on, and then you check again.",
  unseen: "Tailscale is carrying traffic on this Mac, and this address is right, but its program does not answer the login you run under; that happens when Tailscale is signed in under another user of this Mac. For the list of devices Alex looks in the Tailscale app or its admin page.",
  signIn: "Alex signs in to Tailscale on this Mac, with the same account his other computers use, and then you check again.",
  starting: "Tailscale is still starting on this Mac, so check again in a minute.",
};

const runProgram = (file, args, { env, timeout = 10_000 } = {}) => new Promise(resolve => {
  execFile(file, args, { env, timeout, maxBuffer: 8_000_000, windowsHide: true }, (error, stdout, stderr) => resolve({
    code: !error ? 0 : typeof error.code === "number" ? error.code : null, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), ...(error?.code === "ENOENT" ? { missing: true } : {}) }));
});

const plain = (text, most) => String(text ?? "").replace(/[^\x20-\x7e]/g, "").trim().slice(0, most);
const named = text => (dnsName.test(String(text ?? "").replace(/\.$/, "")) ? String(text).replace(/\.$/, "") : null);
const addressOf = device => (Array.isArray(device?.TailscaleIPs) ? device.TailscaleIPs.find(address => typeof address === "string" && tailscaleAddress.test(address)) : null) ?? null;
const seenAt = text => {
  const at = Date.parse(String(text ?? ""));
  return Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null;
};

export function createTailscale({ execute = runProgram, home = homedir(), env = process.env, interfaces = execute === runProgram ? networkInterfaces : () => ({}) } = {}) {
  const carried = ["USER", "LOGNAME", "LANG", "TMPDIR"].filter(name => env[name]);
  const childEnv = { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", ...Object.fromEntries(carried.map(name => [name, env[name]])) };

  async function read() {
    for (const place of tailscalePlaces) {
      const result = await Promise.resolve().then(() => execute(place, ["status", "--json"], { env: childEnv, timeout: 10_000 })).catch(() => ({ code: null, missing: true }));
      if (result?.missing) continue;
      try {
        const found = JSON.parse(result?.stdout ?? "");
        return found && typeof found === "object" && !Array.isArray(found) ? { found } : { found: null };
      } catch {
        return { found: null };
      }
    }
    return { absent: true };
  }

  const interfaceAddress = () => {
    try {
      return Object.values(interfaces() ?? {}).flat().find(entry => entry && (entry.family === "IPv4" || entry.family === 4) && tailscaleAddress.test(entry.address ?? ""))?.address ?? null;
    } catch {
      return null;
    }
  };
  const unseen = address => ({ installed: true, running: true, needsSignIn: false, state: "connected, details not visible from this login", limited: true, next: next.unseen,
    thisMac: { name: null, dnsName: null, address }, devices: [] });

  async function status() {
    const { absent, found } = await read();
    if (absent) return { installed: false, running: false, needsSignIn: false, state: "not installed", next: next.missing };
    const backendState = found ? plain(found.BackendState, 30) : "";
    const running = backendState === "Running";
    const needsSignIn = backendState === "NeedsLogin" || backendState === "NeedsMachineAuth";
    if (!running && !needsSignIn && backendState !== "Starting") {
      const address = interfaceAddress();
      if (address) return unseen(address);
    }
    if (!found) return { installed: true, running: false, needsSignIn: false, state: "stopped", next: next.stopped };
    const link = typeof found.AuthURL === "string" && signInLink.test(found.AuthURL) ? found.AuthURL : null;
    const self = found.Self && typeof found.Self === "object" ? found.Self : {};
    const account = plain(found.User?.[self.UserID]?.LoginName, 120);
    const others = Object.values(found.Peer && typeof found.Peer === "object" ? found.Peer : {}).filter(device => device && typeof device === "object").map(device => ({
      name: plain(device.HostName, 80) || null, dnsName: named(device.DNSName), address: addressOf(device), system: plain(device.OS, 30) || null,
      online: device.Online === true, lastSeen: device.Online === true ? null : seenAt(device.LastSeen) }))
      .sort((a, b) => Number(b.online) - Number(a.online) || String(a.name).localeCompare(String(b.name)));
    return { installed: true, running, backendState: backendState || "unknown", needsSignIn, ...(link ? { signInLink: link } : {}),
      state: running ? "connected" : needsSignIn ? "needs sign-in" : backendState === "Starting" ? "starting" : "stopped",
      ...(running ? {} : { next: needsSignIn ? next.signIn : backendState === "Starting" ? next.starting : next.stopped }),
      thisMac: { name: plain(self.HostName, 80) || null, dnsName: named(self.DNSName), address: addressOf(self), ...(account ? { account } : {}) },
      magicDns: found.CurrentTailnet?.MagicDNSEnabled === true,
      devices: others.slice(0, mostDevices), ...(others.length > mostDevices ? { devicesNotShown: others.length - mostDevices } : {}) };
  }

  const address = async () => {
    const found = await status().catch(() => null);
    return found?.running && tailscaleAddress.test(found.thisMac?.address ?? "") ? found.thisMac.address : null;
  };

  return {
    status, address,
    tools: () => [{ name: "tailscale_status", schema: z.strictObject({}),
      description: "Read Tailscale, the private network between Alex's own computers, on this Mac: whether it is installed, running and signed in, this Mac's name and 100.x address, whether MagicDNS names are in use, and up to 50 other devices with their addresses and whether each is online. Use it before connecting another computer, and when a connected computer cannot be reached. It only reads and changes nothing.",
      run: async () => {
        try { return await status(); } catch { return { error: "Tailscale could not be read on this Mac." }; }
      } }],
  };
}
