<p align="center">
  <a href="https://iphoneagent.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=iphoneagent_readme&amp;utm_content=readme_logo"><img src="docs/media/iphone-agent-mark.png" width="144" height="144" alt="iPhone Agent blue speech bubble"></a>
</p>

<h1 align="center">iPhone AI Agent</h1>

<p align="center"><strong>A self-hosted AI assistant you control through iMessage.</strong></p>

<p align="center">
  <a href="https://iphoneagent.ai/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=iphoneagent_readme&amp;utm_content=readme_website"><img src="docs/media/visit-iphone-agent.svg" width="152" height="34" alt="Visit iPhone Agent"></a>
  <a href="https://mcpscraper.dev/?utm_source=github&amp;utm_medium=referral&amp;utm_campaign=iphoneagent_readme&amp;utm_content=readme_mcp_scraper"><img src="docs/media/visit-mcp-scraper.svg" width="131" height="34" alt="Visit MCP Scraper"></a>
</p>

<p align="center">
  <a href="https://github.com/VilovietaSEO/iphone-ai-agent"><img src="docs/media/star-on-github.svg" width="132" height="34" alt="Star on GitHub"></a><br>
  On the repository page, click <strong>Star</strong> to save the project.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> · <a href="#see-it-in-imessage">Examples</a> · <a href="docs/reference.md">Reference</a> · <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="docs/t-mobile-prepaid.md#find-an-iphone-around-100">Find a used iPhone</a> · <a href="docs/spare-mac.md#give-the-agent-its-own-imessage-address">Set up iMessage</a>
</p>

iPhone AI Agent is a self-hosted AI agent and personal AI assistant for iPhone: an AI that texts you over iMessage. Text it from your iPhone to get a calendar and inbox rundown, set a reminder, or ask it to watch for a change and text you when it has an update. An always-on Mac runs the assistant and replies through Messages. OpenRouter supplies the model. MCP Scraper supplies connected tools and a private Memory vault that backs up the assistant's notes. The assistant also works with other tools you connect, as [MCP servers or command-line programs](docs/getting-started.md#using-other-tools).

<h2 align="center">Integrations</h2>

<p align="center">
  <img src="docs/media/integrations/gmail.svg" width="36" height="36" alt="Gmail" title="Gmail">
  <img src="docs/media/integrations/google-calendar.svg" width="36" height="36" alt="Google Calendar" title="Google Calendar">
  <img src="docs/media/integrations/microsoft-outlook.svg" width="36" height="36" alt="Microsoft Outlook" title="Microsoft Outlook">
  <img src="docs/media/integrations/slack.svg" width="36" height="36" alt="Slack" title="Slack">
  <img src="docs/media/integrations/zoom.svg" width="36" height="36" alt="Zoom" title="Zoom">
  <img src="docs/media/integrations/resend.svg" width="36" height="36" alt="Resend" title="Resend">
  <br>
  <img src="docs/media/integrations/google-drive.svg" width="36" height="36" alt="Google Drive" title="Google Drive">
  <img src="docs/media/integrations/google-analytics.svg" width="36" height="36" alt="Google Analytics" title="Google Analytics">
  <img src="docs/media/integrations/google-search-console.svg" width="36" height="36" alt="Google Search Console" title="Google Search Console">
  <img src="docs/media/integrations/bing.svg" width="36" height="36" alt="Bing Webmaster Tools" title="Bing Webmaster Tools">
  <img src="docs/media/integrations/github.svg" width="36" height="36" alt="GitHub" title="GitHub">
  <img src="docs/media/integrations/vercel.svg" width="36" height="36" alt="Vercel" title="Vercel">
  <br>
  <img src="docs/media/integrations/linkedin.svg" width="36" height="36" alt="LinkedIn" title="LinkedIn">
  <img src="docs/media/integrations/facebook.svg" width="36" height="36" alt="Facebook Pages" title="Facebook Pages">
  <img src="docs/media/integrations/meta.svg" width="36" height="36" alt="Meta Marketing API" title="Meta Marketing API">
  <img src="docs/media/integrations/x.svg" width="36" height="36" alt="X (Twitter)" title="X (Twitter)">
  <img src="docs/media/integrations/xero.svg" width="36" height="36" alt="Xero" title="Xero">
  <img src="docs/media/integrations/youtube.svg" width="36" height="36" alt="YouTube" title="YouTube">
</p>

<p align="center">
  <a href="docs/getting-started.md#before-you-install">Connect accounts through MCP Scraper</a> · <a href="docs/getting-started.md#building-and-deploying-sites">Set up GitHub and Vercel for deploys</a>
</p>

<h2 align="center">Harnesses You Can Control</h2>

<p align="center">
  <a href="docs/getting-started.md#running-codex-or-claude-code"><img src="docs/media/integrations/openai.svg" width="36" height="36" alt="OpenAI Codex" title="OpenAI Codex"></a>
  <a href="docs/getting-started.md#running-codex-or-claude-code"><img src="docs/media/integrations/claude.svg" width="36" height="36" alt="Claude Code" title="Claude Code"></a>
</p>

<p align="center"><a href="docs/getting-started.md#running-codex-or-claude-code">Set up coding runs you can start and follow by iMessage</a></p>

## See it in iMessage

<table>
  <tr>
    <td><strong>Morning rundown</strong></td>
    <td><strong>Meeting prep</strong></td>
  </tr>
  <tr>
    <td><a href="docs/media/morning-rundown.png"><img src="docs/media/morning-rundown.png" width="154" alt="An iMessage asking for a daily 8 a.m. rundown, followed by a confirmation and the next morning’s briefing"></a></td>
    <td><a href="docs/media/meeting-prep.png"><img src="docs/media/meeting-prep.png" width="154" alt="A meeting-prep request that uses Google Calendar and Gmail to return a product review brief"></a></td>
  </tr>
</table>

These are illustrative conversations. [Try the interactive iMessage demo](https://iphoneagent.ai/?utm_source=github&utm_medium=referral&utm_campaign=iphoneagent_readme&utm_content=readme_demo#routine-workflow).

## Quick start

Use a spare Mac as the host. It needs macOS 14 or newer, Node.js 24 or newer, and Messages signed in with a separate Apple Account. Any iPhone that can send and receive iMessages from your configured mobile number can control the agent. Have an API key for your [model provider](docs/getting-started.md#model-providers) ready. An MCP Scraper key and a private MCP Scraper Memory vault are recommended, not required.

- [Set up a spare Mac](docs/spare-mac.md) to run the agent, then [give it an iMessage address](docs/spare-mac.md#give-the-agent-its-own-imessage-address). An Apple Account email works without a second phone line.
- For a dedicated phone number, [find a used iPhone](docs/t-mobile-prepaid.md#find-an-iphone-around-100), [activate the T-Mobile prepaid plan](docs/t-mobile-prepaid.md#activate-the-15-connect-plan), and [add the number to Messages on the Mac](docs/t-mobile-prepaid.md#make-the-number-work-on-the-mac).

1. Follow [Getting started](docs/getting-started.md) to prepare the vault and any accounts you want the assistant to read.
2. Clone the project and run the installer.

   ```sh
   git clone https://github.com/VilovietaSEO/iphone-ai-agent.git
   cd iphone-ai-agent
   ./install.sh
   ```

3. Follow the guide to grant the Mac's Messages permissions. Start the worker, then text the assistant's iMessage address from your configured iPhone.

   ```sh
   open tools/start.command
   ```

   > List my scheduled tasks.

   A successful reply lists the schedules currently saved. Once mail and calendar are connected, try “Give me the rundown.”

## Use it on Android

The optional installable web app supports Google or Microsoft Entra sign-in, chat with photo and voice attachments, and reminders with optional Chrome notifications. It can run alongside iMessage on the same host. Follow the [Android web app setup](web/README.md).

## What you can ask

| When you need to | Text the assistant |
| --- | --- |
| Start your day | “Give me a rundown of my calendar and important mail.” |
| Get a reminder | “Remind me tomorrow at 8:30 a.m. to call the client.” |
| Catch a change | “Check for a response every hour and text me when one arrives.” |
| Prepare for a meeting | “Check the calendar invite and the latest emails. What do I need to decide?” |
| Ask about a photo or a video | Send the picture or clip, with or without words: “What’s wrong with this?” |
| Stop being asked about something | “From now on, go ahead and do that without asking me.” |

The assistant goes ahead with what you asked for and with ordinary work you would not think twice about. It checks with you before anything that reaches other people, spends real money or removes something of yours, and you can change where that line sits by telling it. See [what it asks you about](docs/getting-started.md#what-it-asks-you-about) and [pictures and videos](docs/getting-started.md#pictures-and-videos).

Connected-account actions depend on the services and permissions you configure. [Adjusting your assistant](docs/settings.md) shows what to change by text and which settings to switch, including reactions, read receipts and typing dots. The [full reference](docs/reference.md) covers skills, settings, and optional capabilities such as running Codex or Claude Code from a text.

## MCP Scraper tools

Connect the accounts you want iPhone AI Agent to use. It discovers available MCP Scraper tools and loads them as needed. Tool access depends on your account and plan. The [reference](docs/reference.md) explains tool discovery and permission checks.

iPhone AI Agent also comes with three built-in connections to Thorbit, a paid website growth service from the people who built it. The offer connection needs no key: when you ask, the assistant can explain the service, send a payment link and take kickoff answers. The Thorbit data and Thorbit Reviews connections stay dormant until a customer texts the assistant the key Thorbit gave them, and the `thorbit_connect` tool then connects both. A bundled `thorbit` skill tells the assistant how to use them, and to bring Thorbit up only when you ask for that kind of help. Set `EA_THORBIT=0` to remove the connections, the tools and the skill. See [Thorbit (optional)](docs/getting-started.md#thorbit-optional).

## License

iPhone AI Agent is source-available and free to self-host for personal or internal business use. You can modify it and share free forks under the same terms. Selling or commercially hosting the software, or incorporating its code into a paid product, requires separate written permission. [Read the license](LICENSE).
