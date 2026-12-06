import { createECDH, ECDH } from "node:crypto";
import { generateVAPIDKeys, sendNotification } from "web-push";

const keyBytes = (value, length) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return;
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length === length && bytes.toString("base64url") === value) return bytes;
};

export function generatePushKeys() {
  return generateVAPIDKeys();
}

export function validPushKeys(publicKey, privateKey) {
  const secret = keyBytes(privateKey, 32);
  if (!secret || !keyBytes(publicKey, 65)) return false;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(secret);
    return ecdh.getPublicKey().toString("base64url") === publicKey;
  } catch {
    return false;
  }
}

export function pushEndpointAllowed(endpoint) {
  let url;
  try { url = new URL(endpoint); } catch { return false; }
  return url.origin === "https://fcm.googleapis.com" &&
    /^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:-]+$/.test(url.pathname) &&
    url.href === endpoint && !url.username && !url.password && !url.search && !url.hash;
}

export function validPushSubscription(subscription) {
  const point = keyBytes(subscription?.keys?.p256dh, 65);
  if (!pushEndpointAllowed(subscription?.endpoint) || point?.[0] !== 4 || !keyBytes(subscription?.keys?.auth, 16)) return false;
  try {
    ECDH.convertKey(point, "prime256v1");
    return true;
  } catch {
    return false;
  }
}

export function createReminderPush({ origin, publicKey, privateKey }, send = sendNotification) {
  return async (subscription, id) => {
    if (!validPushSubscription(subscription)) return "gone";
    try {
      const topic = `reminder-${id}`;
      await send(subscription, JSON.stringify({ type: "reminder", tag: topic }), {
        vapidDetails: { subject: origin, publicKey, privateKey },
        TTL: 3600, urgency: "high", topic, timeout: 4000,
      });
      return "sent";
    } catch (error) {
      if (error?.statusCode === 404 || error?.statusCode === 410) return "gone";
      return "retry";
    }
  };
}
