# Android web app

The web app adds an installable chat interface to the same self-hosted Node process. Android Chrome can install it from the browser menu. Sign in with Google or an optional Microsoft Entra account. Gmail access uses the MCP Scraper consent screen, and model requests use the model API keys configured on the host.

## Set up Google and HTTPS

1. Choose a DNS hostname and serve it over HTTPS on a network the phone can reach. Route that hostname to the agent host's `127.0.0.1:4177` with a private HTTPS reverse proxy. Keep OAuth callback queries and cookies out of proxy logs. Choose a hostname that Google accepts for your OAuth client.
2. In Google Auth Platform, configure the consent screen and create a Web application OAuth client. Register `https://<your-hostname>/auth/google/callback` as an authorized redirect URI. For a project in testing, add the owner's Google account to the permitted test audience if required. The app requests `openid email`. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect)
3. Edit the agent's existing private settings file, normally `~/.config/aa-personal-assistant/env`. Add `EA_WEB_ORIGIN` with the exact HTTPS origin and set `EA_GOOGLE_CLIENT_ID` and `EA_GOOGLE_CLIENT_SECRET` from the web OAuth client. Set `EA_WEB_PORT` if the reverse proxy uses a different local port. Restart the agent.
4. On the host, run `iphone-ai-agent web-pair` to generate a ten-minute setup code. From a source checkout use `node --env-file="$HOME/.config/aa-personal-assistant/env" main.mjs web-pair`. Open the HTTPS address in Android Chrome, enter the code, and sign in to the Google account that will own the installation. The next sign-in uses that account alone.
5. Use **Install** in the app or **Add to Home screen** in Chrome. Chat history and reminders are available whenever the phone can reach the host. A due reminder appears in the conversation after the phone reconnects.

## Optional Microsoft sign-in

Register a single-tenant Web application in Microsoft Entra and add the exact redirect URI `https://<your-hostname>/auth/microsoft/callback`. Set `EA_ENTRA_TENANT_ID`, `EA_ENTRA_CLIENT_ID`, and `EA_ENTRA_CLIENT_SECRET` in the private host settings and restart. The sign-in flow uses `openid email`. Entra can be the only configured sign-in provider. If both providers are enabled, the account used for pairing owns the installation. To switch that account, use host recovery. [Microsoft authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow)

## Reminders and account recovery

Open **Reminders** to add, edit, cancel, or snooze a reminder. A delivered reminder can be snoozed from its conversation entry. To enable optional lock-screen notifications, run `iphone-ai-agent web-push-keys` on the host, copy the two lines to the private settings file, and restart. In Chrome, choose **Enable reminder notifications** under Reminders and allow the permission. Alerts use generic text. The details remain in the signed-in inbox. Each device opts in individually.

To sign a lost device out, run `iphone-ai-agent web-revoke`. This revokes all web sessions, outstanding sign-in attempts, and web push subscriptions. The browser also offers **Sign out** for the current session.

If you lose the paired Google or Microsoft account, run `iphone-ai-agent web-recover --keep-history` to let the replacement account access the existing web inbox, or use `iphone-ai-agent web-recover --archive-history` to start a clean inbox while retaining the prior web data in local archive tables. Both commands revoke the previous sessions and print a ten-minute setup code. Use host recovery for the owner of this installation. A replacement sign-in can access accounts connected on the host, so review those connections before handing the installation to another person.

## Run alongside iMessage or as web-only

When the web settings are enabled on an iMessage installation, both channels run in the same process. Keep the normal `EA_OWNER_NUMBER` and Messages settings. Existing iMessage schedules continue to deliver through Messages. The web app has its own chat history and reminders.

For a new web-only setup, use Node 24 or newer and the same settings file. Set `EA_IMESSAGE=0`, the web settings above, your owner name, and the key for the model provider you chose. Run `node --env-file="$HOME/.config/aa-personal-assistant/env" main.mjs provision` once and start the agent. Keep the configured owner number when switching an existing installation into web-only mode so it can load its saved state.

Connect Gmail from the app when `MCP_SCRAPER_API_KEY` is configured. Use the MCP Scraper dashboard to connect Google Calendar, Outlook mail and calendar, and Slack. Web chat uses a server-enforced read-only allowlist for these tools and keeps its history outside the iMessage transcript.

Use **Add photo** for a vision-capable configured model. Use **Record voice** or **Upload audio** for a clip up to 45 seconds. Voice transcription uses the host's OpenRouter key and follows the existing voice settings. Photos follow the existing media setting. Attachments go to the configured inference provider when you send them. The web queue removes raw attachment data when it settles the reply.

Before the pilot, back up the worker state and any existing web database at `EA_DATA_DIR/web-app/web.sqlite`. Keep the web database and its corresponding worker state together on restore. Browser storage is used only for the offline help page and the server-issued session cookie.

To turn off the web app on an iMessage installation, remove `EA_WEB_ORIGIN` from the settings and restart on this version. An older build requires the pre-pilot worker state because web turns add a cursor to the saved state.

## Code

- [`web-config.mjs`](web-config.mjs) reads the opt-in HTTPS origin and host settings.
- [`google-sign-in.mjs`](google-sign-in.mjs) handles Google OpenID Connect.
- [`microsoft-sign-in.mjs`](microsoft-sign-in.mjs) handles Microsoft Entra sign-in through the shared OpenID Connect flow.
- [`web-store.mjs`](web-store.mjs) holds web sessions, queued turns, reminders, and the inbox.
- [`web-server.mjs`](web-server.mjs) authenticates HTTP requests and serves the app.
- [`web-channel.mjs`](web-channel.mjs) drains the web queue through the shared worker and delivers due reminders.
- [`web-tools.mjs`](web-tools.mjs) limits which connected tools the web assistant can use.
- [`web-media.mjs`](web-media.mjs) validates photo and audio submissions and prepares them for the configured model.
- [`web-push.mjs`](web-push.mjs) sends optional generic reminder alerts to Chrome.
