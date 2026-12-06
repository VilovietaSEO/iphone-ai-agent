# Android web app and maintainer handoff

This change adds an installable web app to the self-hosted agent. An Android owner can pair a Google or Microsoft Entra account, open the assistant from the home screen, and use chat, media, and reminders. The Node process can serve the web app alongside iMessage or run in web-only mode.

## What changed

| Area | Behavior |
| --- | --- |
| Worker | A shared worker handles assistant work and state. The iMessage adapter handles Apple-specific formatting, reactions, and presence. Web inference runs outside the shared state queue. Web reply staging and cursor saves use the serialized state path. |
| Startup | The web server listens on `127.0.0.1`. When both channels are configured, a web configuration, listener, or database startup error leaves iMessage available. Web-only startup reports the web failure. |
| Web chat | The host persists an inbox, accepts retried submissions by request ID, and resumes queued work after restart. Web history and the web cursor are separate from iMessage history and its cursor. |
| Owner sign-in | Google and optional single-tenant Microsoft Entra use OpenID Connect with authorization code flow, PKCE, state, and nonce. A local setup code binds one owner identity by issuer and subject. |
| Owner recovery | The host can revoke all web sessions or re-pair an owner with an explicit decision to keep or archive the prior web inbox. |
| Reminders | Create, edit, cancel, and snooze reminders. Due reminders appear in the web inbox. Optional Chrome push can display generic lock-screen alerts. |
| Media | Attach a photo, record a voice note, or upload audio. Photos use a vision-capable configured model. Voice uses the host's configured OpenRouter transcription path. |
| Connected services | Web chat has a read-only allowlist for connected Gmail, Google Calendar, Outlook mail and calendar, and Slack. Gmail authorization uses the existing MCP Scraper flow. The host uses its usual model API keys. |

## Before setting up a pilot

- Use a review checkout with Node.js 24 or newer and run `npm ci`.
- Choose an HTTPS hostname and reverse proxy controlled by the pilot operator. The Android phone needs network access to that hostname, including when returning from the identity provider.
- Use a pilot owner account, test data, and a separate host data directory or backed-up installation. Use test connected accounts for connector and recovery exercises.
- For dual mode, start with a working iMessage installation. Use its existing owner number, Messages environment, and data directory to exercise coexistence. Stop the existing process before starting the review checkout against that state.
- Use the usual model provider settings. Add an MCP Scraper key if the pilot includes connected-account reads. Writability of the agent data directory is required for the web SQLite database.

## HTTPS and host configuration

Use the host's usual private settings file, normally `~/.config/aa-personal-assistant/env`. Replace the sample hostname with the exact origin the phone will open. Restrict the file to the host user.

```dotenv
EA_WEB_ORIGIN=https://agent.example.com
EA_WEB_PORT=4177
```

1. Make the hostname resolve on the phone's network. Terminate TLS with a certificate trusted by Android Chrome.
2. Forward the HTTPS origin to `http://127.0.0.1:4177` on the agent host, or the configured port. Forward callback path and query intact and preserve the browser's `Origin` header for API requests. Configure the proxy to omit callback query strings and cookies from logs.
3. Configure at least one of the sign-in providers below, then start or restart the candidate. The expected host log is `iPhone AI Agent web app is ready on its loopback port.`
4. Check both paths. Replace the default port or hostname in these commands when needed. Before pairing, the HTTPS status should report `signedIn: false`, `setupRequired: true`, and the configured provider choices.

```sh
curl -fsS http://127.0.0.1:4177/api/session
curl -fsS https://agent.example.com/api/session
```

### Google OpenID Connect

1. In Google Auth Platform, select or create a project and complete its OAuth branding and audience configuration.
2. Create a **Web application** OAuth client. Add `https://agent.example.com/auth/google/callback` as an authorized redirect URI, using the real origin. It must match the configured origin and callback path exactly.
3. Store the client ID and secret on the host as `EA_GOOGLE_CLIENT_ID` and `EA_GOOGLE_CLIENT_SECRET`. Confirm the pilot Google account can use the app under the project's audience settings. The app requests `openid email`. Keep Gmail consent in MCP Scraper. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect) · [Google audience settings](https://support.google.com/cloud/answer/15549945)

### Microsoft Entra OpenID Connect

1. Register a single-tenant application in the pilot directory. Add the **Web** redirect URI `https://agent.example.com/auth/microsoft/callback`, using the real origin.
2. Store the directory tenant ID, application client ID, and client secret value as `EA_ENTRA_TENANT_ID`, `EA_ENTRA_CLIENT_ID`, and `EA_ENTRA_CLIENT_SECRET`. Restart the host. The app requests `openid email` and checks the configured tenant.
3. Entra can be the only provider. When Google and Entra are both enabled, the account used for pairing owns the installation. Use host recovery to change the paired identity. [Microsoft authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow)

## Start, pair, and install

For an existing dual-channel installation, keep its current owner and iMessage settings. Its normal service can start the candidate checkout. To start the review checkout directly:

```sh
node --env-file="$HOME/.config/aa-personal-assistant/env" main.mjs run
```

For a **new web-only installation**, set `EA_IMESSAGE=0`, add the web settings and at least one sign-in provider, and set the owner name and model API key. Use the existing owner number if converting an installation that already has saved state. Provision the new installation once, then run the same start command.

```sh
node --env-file="$HOME/.config/aa-personal-assistant/env" main.mjs provision
```

1. On the host, run `iphone-ai-agent web-pair`. For a source checkout, use the equivalent command below. The setup code expires after ten minutes.
2. Open the HTTPS address in Android Chrome, enter the setup code, and choose the intended owner account in the configured provider. Verify that a later sign-in with that account works after the setup code has been used.
3. Choose **Install** in the app or use Chrome's install option in its menu. Launch the app from the home screen. The phone uses the same HTTPS origin for the installed app. [Install a web app on Android](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)

```sh
node --env-file="$HOME/.config/aa-personal-assistant/env" main.mjs web-pair
```

## Feature setup and expected behavior

### Reminders and optional Chrome notifications

- Use **Reminders** to create, edit, cancel, or snooze an upcoming reminder. A delivered reminder has a snooze action in its conversation entry. Snoozing delays an upcoming reminder by ten minutes, or schedules a delivered reminder ten minutes from now.
- Due reminders enter the inbox while the host is running. The phone can retrieve them after reconnecting. To try lock-screen delivery, generate a VAPID key pair once on the host and copy the resulting `EA_WEB_PUSH_PUBLIC_KEY` and `EA_WEB_PUSH_PRIVATE_KEY` settings into the private host configuration. Keep the private key on the host.
- Restart, then choose **Enable reminder notifications** under Reminders in Android Chrome. Grant the permission on the device. Each device opts in individually. Notification text is generic. Open the signed-in inbox for the reminder details. [Web Push overview](https://web.dev/articles/push-notifications-overview)

```sh
node main.mjs web-push-keys
```

An installed CLI can use `iphone-ai-agent web-push-keys` instead. If the browser has a subscription tied to a revoked or expired session, sign in and opt in again.

### Connected accounts, photos, and voice

- Use **Connect Gmail** in the app with the host's `MCP_SCRAPER_API_KEY` configured. Use the MCP Scraper dashboard for Google Calendar, Outlook mail and calendar, and Slack. Ask the assistant a specific question about a known test message, event, or thread to verify the read. Keep the web tool allowlist narrow and test that send, publish, and host command actions are unavailable from web chat.
- Use **Add photo** with a vision-capable model. The browser converts and resizes the image before upload. Use **Record voice** or **Upload audio** for a clip up to 45 seconds. Web voice requires the OpenRouter key and enabled settings for `EA_VOICE` and `EA_VOICE_TRANSCRIBE`. Photos follow `EA_MEDIA`; `EA_VOICE_MODEL` selects the transcription model.
- The app sends media for inference after the owner presses **Send**. The local queue validates the upload and keeps the raw bytes until it settles the reply. Conversation entries retain the label or caption and the reply. The service worker stores the offline help page. Private inbox contents are fetched from the authenticated host.

### Owner recovery

| Host command | When to use it |
| --- | --- |
| `iphone-ai-agent web-pair` | Generate a ten-minute setup code for an installation awaiting its first owner. |
| `iphone-ai-agent web-revoke` | Sign out all web sessions and revoke outstanding sign-in attempts and web push subscriptions. Use the same paired account to sign in again. |
| `iphone-ai-agent web-recover --keep-history` | Revoke prior web access and generate a new pairing code. The replacement identity inherits the existing web inbox. |
| `iphone-ai-agent web-recover --archive-history` | Revoke prior web access, move the old web inbox and reminders into local archive tables, and generate a pairing code for a clean inbox. |

For a source checkout, pass the same subcommand to `node --env-file="$HOME/.config/aa-personal-assistant/env" main.mjs`. Use a disposable installation to test owner changes. A replacement owner can use the accounts configured on the host, so review those connections before transferring the installation.

## Data, rollback, and troubleshooting

- **Back up together.** The web database is `EA_DATA_DIR/web-app/web.sqlite`. The main worker state holds the matching web inbox ID and cursor. Stop the agent for a consistent local backup of the data directory, and capture the corresponding worker state if the configured backend keeps it in a vault. Restore the matching pair. Back up before enabling web chat on an installation that may be rolled back.
- **Disable web on a dual-channel installation.** Remove `EA_WEB_ORIGIN` and restart this version. For a binary rollback to an older release, restore the pre-pilot worker state. Older builds use a strict state schema and cannot read state containing the web cursor.
- **Web app disabled in the host log.** Check the origin, complete provider settings, the availability of `EA_WEB_PORT`, and the pairing between the web database and saved worker state. iMessage can continue in dual mode while those settings are corrected.
- **OAuth redirect rejected.** Compare scheme, hostname, port, and callback path in the provider registration against the exact `EA_WEB_ORIGIN`. For Entra, check the tenant and use the client secret value. For a lost owner account, use the host commands above.
- **Photo or voice is missing or fails.** Verify feature settings and browser permissions. Check that the selected model supports image input or that OpenRouter transcription is configured. Use synthetic files before testing personal media.
- **A reminder is in the inbox without a push alert.** Check that Chrome and Android permit notifications, the device opted in after its current sign-in, and the host has a matching VAPID pair and outbound access to Chrome's push service.

## Verification already completed

| Check | Result |
| --- | --- |
| Full offline suite on Node.js 24.23.0 | 992 passed, 0 failed, 0 skipped. The coverage run measured every Git-tracked production module. |
| OAuth fixtures | Valid and invalid signed-token paths, identity binding, provider-specific callback state, and Entra tenant checks. The fixtures cover session revocation and owner recovery. |
| Worker and connector fixtures | Web replay, iMessage response during a slow web turn, fallback when web startup fails, web-only restart, read-only Outlook and Slack, and web write rejection. |
| Media and reminders | Media normalization and queue privacy, reminder mutations, session-bound push subscriptions, and generic notification payload routing with fixture endpoints. |
| Desktop Chrome with Pixel 7 emulation | Zero installability errors and an activated service worker. Synthetic Microsoft sign-in, photo and audio uploads, and reminder creation, editing, and cancellation were exercised. |

Rerun the offline tests from the candidate checkout. The GitHub **Offline tests** workflow uses Node 24 and the same coverage command.

```sh
npm ci
npm test
npm run test:coverage
```

## Physical Android acceptance before merge

Record the candidate SHA, phone model, Android version, Chrome version, host mode, identity providers exercised, and pass or fail for each item. Use test data and keep secrets, account contents, and setup codes out of the issue and PR.

- [ ] **Network and install.** Open the actual HTTPS hostname on Android, install the app, launch it from the home screen, close it, and reopen. Verify the signed-in app reaches the host after a network interruption and that the offline help appears while disconnected.
- [ ] **Google owner sign-in.** First check that an expired setup code is rejected. Pair the real test owner, sign out, and sign in again through the installed app. Verify a different Google account cannot gain access, including with the previously used setup code. Exercise lost-device revocation from the host.
- [ ] **Entra owner sign-in.** On a separate test installation or after deliberate re-pairing, repeat with a real single-tenant client. Confirm a different account or tenant cannot access the paired inbox.
- [ ] **Chat, restart, and coexistence.** Send a web message while iMessage is active. Verify an iMessage reply during a slow web turn, the web reply after restarting the host, and the correct history and scheduled delivery in both channels. Confirm web-only mode on the pilot host if it is part of the intended deployment.
- [ ] **Reminder controls and actual push.** Edit, cancel, and snooze test reminders. Enable notifications, close the app and lock the phone, then confirm a due reminder generates one generic alert. Open the alert and confirm the details in the inbox. Disable or revoke notifications and confirm the next test reminder stays in the inbox without an alert.
- [ ] **Microphone, upload, and camera.** Record and send a short synthetic voice note, upload a sample clip, and attach a camera photo. Check permission denial and retry on the device. Verify responses with the configured live transcription and vision providers.
- [ ] **Connected account reads.** Run a read against known test records from each enabled service. Check the Gmail consent flow separately from app sign-in, and verify web requests for send or other mutations cannot perform them.
- [ ] **Recovery and rollback.** On a disposable pilot installation, exercise both recovery choices and verify old sessions are revoked. Confirm archived history is absent from the replacement owner's active inbox. Verify iMessage runs after disabling web, and confirm the matching backup restores as expected.

The maintainer reviews the code and CI result. The pilot operator supplies HTTPS, any enabled OAuth registrations, a model key, and connected test accounts. The Android tester attaches the completed checklist to the draft PR so the maintainer can evaluate it before merging.

## Implementation map

| File | Responsibility |
| --- | --- |
| [`main.mjs`](../main.mjs) | Host configuration, channel selection, startup and shutdown, and host web commands. |
| [`worker/create-worker.mjs`](../worker/create-worker.mjs) | Shared worker, iMessage settlement, web queue replay, and serialized state commits. |
| [`imessage/create-messages-worker.mjs`](../imessage/create-messages-worker.mjs) | iMessage formatting, reactions, presence, and delivery adapter. |
| [`web-config.mjs`](web-config.mjs), [`web-channel.mjs`](web-channel.mjs) | HTTPS settings, loopback listener lifecycle, web queue intake, reminders, and push delivery. |
| [`oidc-sign-in.mjs`](oidc-sign-in.mjs), [`google-sign-in.mjs`](google-sign-in.mjs), [`microsoft-sign-in.mjs`](microsoft-sign-in.mjs) | Shared OIDC flow and provider-specific identity checks. |
| [`web-server.mjs`](web-server.mjs), [`web-store.mjs`](web-store.mjs) | Static assets, authenticated API, owner binding, session and queue persistence, reminders, and recovery. |
| [`web-tools.mjs`](web-tools.mjs), [`web-media.mjs`](web-media.mjs), [`web-push.mjs`](web-push.mjs) | Web tool access, validation and model input for attachments, and Chrome notification routing. |
| [`public/`](public/) | Install manifest, service worker, mobile chat, media preparation, and reminder controls. |
| [`web.test.mjs`](web.test.mjs), [`main.e2e.test.mjs`](../main.e2e.test.mjs) | Offline HTTP, sign-in, worker, notification, and CLI startup coverage. |
