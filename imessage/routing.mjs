export const executiveReplyPrefix = "Assistant · ";
export const explicitReviewsRoute = /^(?:\/thbt|thorbit|\/tbt|\/tt)(?=\s|$)/i;
export const executiveTextPrefix = /^\/ea(?=\s|$)/i;
export const imessagePhonePattern = /^\+[1-9][0-9]{7,14}$/;

export function directSendArgs(handle, body) {
  if (!imessagePhonePattern.test(handle)) throw new Error("Invalid direct iMessage handle.");
  return ["send", "--to", handle, "--text=" + body, "--service", "imessage", "--no-sms-fallback", "--json"];
}
