#!/bin/bash
here=$(cd "$(dirname "$0")/.." && pwd)
. "$here/tools/runtime-path.sh"
config_dir="${AA_CONFIG_DIR:-$HOME/.config/aa-personal-assistant}"
env_file="$config_dir/env"
lock="$config_dir/running"
log_file="$HOME/Library/Logs/aa-personal-assistant.log"

[ -f "$env_file" ] || { echo "No settings found at $env_file. Run install.sh first."; exit 1; }
if brew_bin=$(find_homebrew 2>/dev/null); then add_homebrew_runtime "$brew_bin"; fi
node_runtime_ready || { echo "A supported Node 24 runtime is missing. Run install.sh --dependencies-only to restore local dependencies."; exit 1; }
mkdir -p "$(dirname "$log_file")"

if ! mkdir "$lock" 2>/dev/null; then
  other=$(cat "$lock/pid" 2>/dev/null || true)
  if [ -n "$other" ] && kill -0 "$other" 2>/dev/null; then
    echo "The assistant is already running in another window."
    exit 0
  fi
fi
echo $$ > "$lock/pid"
trap 'rm -rf "$lock"' EXIT
trap 'exit 0' INT TERM

echo "AA Personal Assistant. Leave this window open. Close it to stop the assistant."
echo "Everything it logs is also kept in $log_file"
cd "$here" || exit 1
while true; do
  started=$(date +%s)
  node --env-file="$env_file" main.mjs run 2>&1 | tee -a "$log_file"
  ran=$(( $(date +%s) - started ))
  if [ "$ran" -lt 20 ]; then wait_for=60; else wait_for=10; fi
  echo "$(date '+%Y-%m-%d %H:%M:%S') The assistant stopped. Starting again in $wait_for seconds." | tee -a "$log_file"
  sleep "$wait_for"
done
