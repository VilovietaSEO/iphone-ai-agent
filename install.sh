#!/bin/bash
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
config_dir="${AA_CONFIG_DIR:-$HOME/.config/aa-personal-assistant}"
env_file="$config_dir/env"
agent_label="com.aa-personal-assistant"
agent_file="$HOME/Library/LaunchAgents/$agent_label.plist"

say() { printf '\n%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
fail() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
ask() {
  local answer
  read -r -p "$1 " answer || true
  printf '%s' "$answer"
}
ask_secret() {
  local answer
  read -r -s -p "$1 " answer || true
  printf '\n' >&2
  printf '%s' "$answer"
}
yes_to() {
  local answer
  answer=$(ask "$1 [y/N]")
  [ "$answer" = "y" ] || [ "$answer" = "Y" ]
}

step "Checking this Mac"
[ "$(uname)" = "Darwin" ] || fail "The assistant texts through the Messages app, so it needs a Mac."
macos=$(sw_vers -productVersion | cut -d. -f1)
[ "$macos" -ge 14 ] || fail "macOS 14 or newer is needed. This Mac has $(sw_vers -productVersion)."
command -v node >/dev/null 2>&1 || fail "Node is not installed. Install Node 24 or newer (for example: brew install node), then run this again."
node_major=$(node -p 'process.versions.node.split(".")[0]')
[ "$node_major" -ge 24 ] || fail "Node 24 or newer is needed. This Mac has $(node -v)."
say "macOS $(sw_vers -productVersion) and Node $(node -v) are fine."

step "Checking imsg, the program that talks to Messages"
imsg_bin=$(command -v imsg || true)
[ -n "$imsg_bin" ] || { [ -x /opt/homebrew/bin/imsg ] && imsg_bin=/opt/homebrew/bin/imsg; } || true
if [ -z "$imsg_bin" ]; then
  if command -v brew >/dev/null 2>&1 && yes_to "imsg is not installed. Install it now with Homebrew?"; then
    brew install steipete/tap/imsg
    imsg_bin=$(command -v imsg)
  else
    fail "Install imsg first (brew install steipete/tap/imsg), then run this again."
  fi
fi
say "imsg is at $imsg_bin."

step "Installing the assistant's packages"
if [ -f "$here/package-lock.json" ] || [ -f "$here/npm-shrinkwrap.json" ]; then
  (cd "$here" && npm ci --no-audit --no-fund)
else
  (cd "$here" && node --input-type=module -e 'await import("./main.mjs")') || fail "Reinstall the npm package to restore its dependencies."
fi

step "Your settings"
mkdir -p "$config_dir"
chmod 700 "$config_dir"
if [ -f "$env_file" ]; then
  say "Keeping the settings already in $env_file."
else
  say "I will ask up to nine things, and you can skip the optional ones. Keys are not shown as you paste them."
  owner_number=$(ask "Your mobile number, in international format (such as +15555550100):")
  owner_name=$(ask "Your first name:")
  owner_about=$(ask "In a sentence or two, who you are and what you do (optional):")
  model_provider=$(ask "Model provider (openrouter, venice or xfield, press return for openrouter):")
  openrouter_key=""
  venice_key=""
  xfield_key=""
  case "${model_provider:-openrouter}" in
    openrouter) openrouter_key=$(ask_secret "Your OpenRouter key:") ;;
    venice) venice_key=$(ask_secret "Your Venice key:") ;;
    xfield) xfield_key=$(ask_secret "Your xfield key:") ;;
    *) fail "Choose openrouter, venice or xfield." ;;
  esac
  scraper_key=$(ask_secret "Your MCP Scraper key (recommended: it adds mail, calendar, CRM, memory search and web research; press return to skip):")
  fal_key=$(ask_secret "A FAL key for generating images (optional, press return to skip):")
  agents_answer=$(ask "Let the assistant run Codex or Claude Code for you, on this Mac or one you connect (y/N):")
  agents_on=""
  if [ "$agents_answer" = "y" ] || [ "$agents_answer" = "Y" ]; then agents_on=1; fi
  state_vault=""
  if [ -n "$scraper_key" ]; then
    state_vault=$(ask "The name of the private MCP Scraper vault for the assistant's notes:")
  fi
  zone=$(readlink /etc/localtime 2>/dev/null | sed 's#.*/zoneinfo/##' || true)
  [ -n "$zone" ] || zone="America/Denver"
  cp "$here/.env.example" "$env_file"
  chmod 600 "$env_file"
  EA_OWNER_NUMBER="$owner_number" EA_OWNER_NAME="$owner_name" EA_OWNER_ABOUT="$owner_about" EA_PROVIDER="$model_provider" \
  OPENROUTER_API_KEY="$openrouter_key" VENICE_API_KEY="$venice_key" XFIELD_API_KEY="$xfield_key" \
  MCP_SCRAPER_API_KEY="$scraper_key" FAL_KEY="$fal_key" EA_AGENTS="$agents_on" EA_STATE_VAULT="$state_vault" EA_TIME_ZONE="$zone" IMSG_BIN="$imsg_bin" \
    node "$here/tools/write-settings.mjs" "$env_file"
  say "Saved to $env_file, readable only by you. Edit that file to change a setting later."
fi

run() { (cd "$here" && node --env-file="$env_file" main.mjs "$@"); }

step "Checking the model key"
run check-model || fail "The selected model or key did not pass the check. Check the provider settings in $env_file and run this again."

step "Setting up the assistant's saved state"
run provision || fail "The saved state could not be created. Run this again, or check the key and vault name if you gave them."
run check || fail "The saved state could not be read back. Run this again in a minute."

step "Permission to read and send texts"
if "$imsg_bin" chats --limit 1 >/dev/null 2>&1; then
  say "This Terminal can read Messages."
else
  say "This Terminal cannot read Messages yet. Open System Settings, then Privacy & Security, then Full Disk Access, and switch Terminal on. Quit and reopen Terminal afterwards."
fi
say "The first time the assistant sends a text, macOS asks whether Terminal may control Messages. Choose Allow."

step "Accounts for building sites (optional)"
say "The assistant can build sites and put them online with GitHub, Vercel and Netlify. Sign in now, or later by texting it \"connect GitHub\" or \"connect Vercel\"."
account() {
  local name=$1 program=$2 check=$3 login=$4 install=$5
  if ! command -v "$program" >/dev/null 2>&1; then
    printf '%s: not installed. To add it: %s\n' "$name" "$install"
    return
  fi
  if $check >/dev/null 2>&1; then
    printf '%s: signed in.\n' "$name"
    return
  fi
  if yes_to "Sign in to $name now?"; then
    $login </dev/tty || true
  fi
  if $check >/dev/null 2>&1; then printf '%s: signed in.\n' "$name"; else printf '%s: not signed in.\n' "$name"; fi
}
account "GitHub" gh "gh auth status" "gh auth login --web" "brew install gh"
account "Vercel" vercel "vercel whoami" "vercel login" "npm install -g vercel"
account "Netlify" netlify "netlify api getCurrentUser" "netlify login" "npm install -g netlify-cli"

step "Starting at login"
if yes_to "Start the assistant every time you log in to this Mac?"; then
  mkdir -p "$HOME/Library/LaunchAgents"
  node "$here/tools/write-settings.mjs" --launch-agent "$agent_file" "$agent_label" "$here/tools/start.command"
  launchctl bootout "gui/$(id -u)/$agent_label" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$agent_file"
  say "Done. It opens its own Terminal window at login. Leave that window open."
else
  say "Skipped. Start it yourself whenever you like by opening tools/start.command."
fi

step "Ready"
say "Start it now:   open \"$here/tools/start.command\""
say "Then text this Mac's iMessage address from your phone: List my scheduled tasks"
say "Connecting mail, calendar and Slack, what the assistant does unasked, and how to stop it are in docs/getting-started.md."
