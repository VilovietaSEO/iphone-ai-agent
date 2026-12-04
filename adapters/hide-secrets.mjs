export const shortestHidableSecret = 4;

export function createSecretHider(values) {
  const secrets = values.filter(value => typeof value === "string" && value.length >= shortestHidableSecret);
  const longest = secrets.reduce((most, secret) => Math.max(most, secret.length), 0);
  const hide = text => secrets.reduce((shown, secret) => shown.split(secret).join("***"), String(text));
  return { hide, longest };
}
