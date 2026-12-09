import assert from "node:assert/strict";
import { test } from "node:test";
import { linkWalletHelp } from "./link-wallet-help.mjs";

test("Jev receives payment mentions only, and relevance grants no spending action", async () => {
  let checked = 0;
  const irrelevant = async (kind, text) => {
    assert.equal(kind, "payment_relevance");
    assert.equal(text, "Summarize the payment terms in this invoice.");
    checked++;
    return "irrelevant";
  };
  assert.equal(await linkWalletHelp("Check the weather.", irrelevant), undefined);
  assert.equal(await linkWalletHelp("Credit card: 4242 4242 4242 4242", irrelevant), undefined);
  assert.equal(checked, 0);
  assert.equal(await linkWalletHelp("Summarize the payment terms in this invoice.", irrelevant), undefined);
  assert.equal(checked, 1);
  assert.equal(await linkWalletHelp("Help me pay the invoice.", async () => { throw new Error("offline"); }), undefined);
  const setup = await linkWalletHelp("Add a credit card.", async () => "wallet_setup");
  assert.equal(setup.readOnly, true);
  assert.equal(setup.run().walletUrl, "https://app.link.com/");
  assert.match(setup.run().steps[0], /Inspect Link checkout/);
});

test("checkout hands off to Familiar with a fresh confirmation and manual Pay", async () => {
  const url = "https://checkout.stripe.com/c/pay/cs_fixture#opaque-session";
  const checkout = await linkWalletHelp(`Help me pay at ${url}`, async (kind, text) => {
    assert.equal(kind, "payment_relevance");
    assert.equal(text, "Help me pay at [link]");
    return "checkout";
  });
  assert.equal(checkout.readOnly, true);
  const result = checkout.run();
  assert.equal(result.status, "owner_handoff_required");
  assert.equal(result.app, "Familiar for Mac");
  assert.equal(result.recommended, "checkout");
  assert.match(result.steps[1], /approve the purchase in Link/);
  assert.match(result.steps[2], /Hand approved payment to checkout and confirm/);
  assert.match(result.steps[3], /click Pay yourself/);
  assert.match(result.confirmation, /Every payment/);
  assert.doesNotMatch(JSON.stringify(result), /opaque-session/);
});
