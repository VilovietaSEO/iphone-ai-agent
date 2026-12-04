import { credentialFree } from "../packets/check-packet-usable.mjs";

const credentialValue = /\b(?:login(?: key| token)?|password|passcode|(?:access|auth|refresh|personal access|bearer) token|api[ _-]?key|verification code|one.time code|(?:credit |debit )?card number|account number|government (?:id|identification)(?: number)?|passport number|social security number|ssn)\s*(?:is\s+|[:=]\s*)\S/i;
const redaction = /\[(?:credential-bearing text omitted|saved as [A-Z0-9_]+)\]/i;

export const durableTextIsSafe = value => credentialFree(value) && !credentialValue.test(value) && !redaction.test(value);
