const segmentPattern = /^[A-Za-z0-9._-]{1,80}$/;
const invalid = Object.freeze({ ok: false, error: "invalid path" });

export function validateMemoryPath(path) {
  if (typeof path !== "string" || path.length === 0 || path.length > 200) return invalid;
  const segments = path.split("/");
  if (segments.length > 6) return invalid;
  const sound = segments.every(segment => segmentPattern.test(segment) && segment !== "." && segment !== "..");
  return sound ? { ok: true } : invalid;
}
