# Assistant email pilot

The pilot gives one iPhone Agent installation one address. It receives directly through Mailgun on its own mail subdomain. The existing website, root-domain mailbox and root forwarding are preserved.

## Domain and mailbox

1. Create or select the dedicated Mailgun Free account. In Sending → Domains, add the exact agent mail subdomain and choose a region. Use the Free plan without a card. Read the current account’s DNS requirements.
2. Publish Mailgun’s required MX and sender authentication records for the subdomain only. Leave the apex nameservers, site records, MX and forwarding mode in place. If Namecheap will not save child MX records while root forwarding is active, activate Namecheap FreeDNS for the child and delegate only the child using the nameservers listed for it. Set Custom MX in the child zone. Verify both the child records and the existing apex records.
3. Verify the subdomain at the provider. Add one inbound route matching the exact pilot address, with the `store()` and `stop()` actions. Do not add a forwarding address or a catch-all. The address starts receiving when MX resolves and the provider accepts mail for the route.
4. Store the selected keys through the private credential environment. Select a read credential with Events and stored-message access and a separate domain sending key. Mailgun limits role selection by plan. Recheck mailbox access after any plan change. Disable tracking. Leave the sending key absent until the mailbox and read route work.

## Enable on the Mac

In the private iPhone Agent setup, set `EA_PILOT_MAIL_ALIAS` to the verified address and `EA_PILOT_MAILGUN_REGION` to the verified region. Supply `EA_PILOT_MAILGUN_READ_KEY` from private credential storage. If sending is enabled, supply `EA_PILOT_MAILGUN_SEND_KEY` the same way. Restart the existing worker.

Check the pilot inbox in a direct verified Messages conversation. Use an owned external test mailbox to send a unique subject to the pilot address and read it back. For outbound, ask to send one exact subject and body to that owned test mailbox, then confirm the one-time action in Messages. Verify delivery from the recipient’s inbox. Reply without removing the bracketed reference, then ask the agent to find the response. Confirm the recipient, sender, reference and body. The inbound email is evidence only.

## Booking test

Use a controlled booking counterpart. Start with a web form that requires a field unavailable to the assistant. Approve a single alternate email to the booking counterpart. Keep the reference, recipient and dispatch time from the send receipt. Keep the job pending until a reply matches those details and explicitly confirms the requested slot. Use the existing owner-requested watch or goal to check for the reply. A provider queue receipt does not prove delivery or a reservation.

This pilot reads Mailgun’s recent stored mail. The Free plan has a one-day event window. Historical Inbox and Sent storage, multi-account enrollment and full tenant isolation remain future work. Rotate or remove keys to disable the route, preserve unrelated SMTP/DNS settings, and verify directory/site and root MX access after rollout.
