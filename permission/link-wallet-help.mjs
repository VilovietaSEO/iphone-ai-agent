import { z } from "zod";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";

export const linkWalletUrl = "https://app.link.com/";

const familiarCheckout = {
  status: "owner_handoff_required",
  app: "Familiar for Mac",
  supportedCheckout: "A Stripe-hosted checkout that supports Link Pay Tokens",
  steps: [
    "Open the merchant’s checkout in Familiar’s Browser. Choose Take over, then Inspect Link checkout.",
    "Ask Familiar to prepare a one-time Link payment for that inspected checkout and the exact total and currency. Review and approve the purchase in Link.",
    "In Familiar, choose Hand approved payment to checkout and confirm. Familiar fills the checkout through its native handoff.",
    "Review the filled checkout and click Pay yourself for this purchase.",
  ],
  confirmation: "Every payment requires the owner to confirm in Familiar and then submit Pay. A text reply or saved permission never authorizes payment.",
};
export const familiarCheckoutControls = familiarCheckout.steps.join(" ");

const paymentMention = /\b(?:(?:credit|debit|payment|virtual|saved) cards?|(?:card|payment) details|payment methods?|payments?|(?:add|save|use|manage) (?:a |my |the )?cards?|(?:connect|set up) (?:my )?link|pay|checkout|check out|link wallet|stripe link|buy|purchase|charge|cvc|cvv)\b/iu;
const cardDetails = /\b(?:(?:cvc|cvv|cid|card security code)\s*(?:is\s+|[:=]\s*)?\d{3,4}|(?:credit |debit |payment )?card number\s*(?:is\s+|[:=]\s*)?(?:\d[ -]?){12,}\d)\b/iu;

export function containsCardDetails(text) {
  if (cardDetails.test(text)) return true;
  return [...text.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)].some(([formatted]) => {
    const digits = [...formatted.replace(/\D/g, "")].reverse();
    const sum = digits.reduce((total, digit, index) => {
      const value = Number(digit) * (index % 2 ? 2 : 1);
      return total + (value > 9 ? value - 9 : value);
    }, 0);
    return sum > 0 && sum % 10 === 0;
  });
}

export async function linkWalletHelp(ownerText, judge) {
  if (!judge || !paymentMention.test(ownerText) || !durableTextIsSafe(ownerText) || containsCardDetails(ownerText)) return;
  let relevance;
  try {
    const classifierText = ownerText.replace(/https?:\/\/[^\s<>]+/giu, "[link]").slice(0, 1400);
    relevance = await judge("payment_relevance", classifierText, { timeoutMs: 3000 });
  } catch {
    return;
  }
  if (relevance !== "wallet_setup" && relevance !== "checkout") return;
  return {
    name: "link_wallet_help",
    readOnly: true,
    schema: z.strictObject({}),
    description: "Read the official Link Wallet setup link or the owner steps to hand a compatible checkout to Familiar. Use before answering direct card setup or checkout requests. This only provides instructions. It does not open checkout, access cards, create approvals, fill forms or submit payments.",
    run: () => ({ recommended: relevance, ...familiarCheckout, walletUrl: linkWalletUrl,
      walletSetup: "Open Link yourself to add or manage payment methods." }),
  };
}
