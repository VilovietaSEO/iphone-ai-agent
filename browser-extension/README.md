# Familiar Browser Connection for Chrome

Pair one Chrome profile with Familiar on your Mac. The extension connects visible page content and supported controls to the signed Familiar companion. In the iPhone Agent preview, the paired profile can open a page from Messages and help with read-only hotel research.

## Before you start

- Google Chrome 125 or newer.
- A compatible signed Familiar Mac build with the browser companion.
- The matching packaged extension. The extension is a controlled local preview, installed as an unpacked package. Use this path for the local preview.

## Pair Chrome and try a page

1. Install the matching Familiar Mac build. In the Chrome profile you want to use, go to `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and select the packaged extension folder.
2. Use **Familiar Browser Connection** in the toolbar to open its settings. For the local companion workflow, list available profiles and enroll the intended profile from the Mac that runs the assistant.

   ```sh
   helper=/Applications/Familiar.app/Contents/MacOS/familiar-chrome-chat
   "$helper" profiles
   "$helper" enroll '<profile-id>'
   "$helper" settings
   ```

3. Turn on **Chrome control**. Form entry and submission has its own setting in compatible bridge builds.
4. For iPhone Agent, set `EA_FAMILIAR_CHROME=1` in [its settings](../docs/reference.md#familiar-chrome-bridge-preview), restart the worker, then text it “Open https://example.com/ in Familiar Chrome and tell me the page title.” A successful read returns **Example Domain**.

The preview uses tabs created for the task. Supported actions depend on the signed companion build. Saved-password filling and private windows are unavailable in this preview. Sites can require human verification, and payment requires separate confirmation. **Disconnect** disables this extension’s connection. Reconnect reuses the exact enrolled installation without replaying previous page actions.

If the profile is missing, confirm the extension is loaded in that profile and that Chrome and the native host are running under the same macOS account. After replacing a local extension build, reload it in Chrome and check the saved pairing.

## Build and test the extension

Use Node 22 or newer. The project has no third-party npm dependencies.

```sh
cd browser-extension
npm test
node scripts/build.mjs --public-key /path/to/extension-public-key.base64 --output /path/to/fresh/output
```

Use the package owner’s installation-pinned RSA DER SubjectPublicKeyInfo public key. Configure the matching Familiar build with `FAMILIAR_BROWSER_PUBLIC_KEY_FILE` set to the same public key file. The build embeds the public key in the manifest and records the extension ID, archive hash, and package hashes in `build.json`. To update an unpacked installation, preserve its original public key and reload the updated files in the original folder. The build command creates files only. Native host installation and pairing are separate steps.

## Connection and permissions

Chrome connects to the local native host `app.tryfamiliar.browser`. The extension uses Chrome’s tab, debugger, local storage, and alarm permissions to operate the paired connection. It has no content scripts, cookies or history API, or remote service endpoints. The signed native owner enforces action scope and verifies the latest page before running an action. Disconnects and expired requests fence further input.

See the [iPhone Agent setup and model guide](../docs/chrome-extension.md). This checkout includes the extension only. The compatible signed Familiar Mac companion is supplied separately. The enrollment screen uses system body fonts in this checkout. The bundled font notice is in [assets/notices](assets/notices/).
