import { isIP } from "node:net";

export function readWebConfig(env) {
  const setting = env.EA_WEB_ORIGIN?.trim();
  if (!setting) return;
  let url;
  try { url = new URL(setting); } catch { /* Report a safe configuration error below. */ }
  if (!url || url.protocol !== "https:" || setting !== url.origin ||
      !url.hostname.includes(".") || isIP(url.hostname)) {
    throw new Error("EA_WEB_ORIGIN must be an HTTPS origin on a DNS hostname, without a path or trailing slash.");
  }
  const port = Number(env.EA_WEB_PORT || 4177);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("EA_WEB_PORT must be an integer between 1024 and 65535.");
  }
  const clientId = env.EA_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.EA_GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error("Set EA_GOOGLE_CLIENT_ID and EA_GOOGLE_CLIENT_SECRET to enable the web app.");
  return { origin: url.origin, port, clientId, clientSecret };
}
