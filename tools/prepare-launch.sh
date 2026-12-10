# The installer owns provisioning. The launcher only diagnoses missing
# dependencies and calls that same repair before starting the worker.
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/runtime-path.sh"

launch_dependencies_ready() (
  cd "$1" || return 1
  node_runtime_ready &&
    command -v npm >/dev/null 2>&1 &&
    command -v gh >/dev/null 2>&1 &&
    [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ] &&
    /usr/bin/xcode-select -p >/dev/null 2>&1 &&
    /usr/bin/python3 -c 'import sys; sys.exit(sys.version_info.major != 3)' &&
    imsg_runtime_ready "$(node --input-type=module -e '
      import { readFileSync } from "node:fs";
      import { parseEnv } from "node:util";
      process.stdout.write(process.env.IMSG_BIN || parseEnv(readFileSync(process.argv[1], "utf8")).IMSG_BIN || "/opt/homebrew/bin/imsg");
    ' "$2")" &&
    {
      if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then
        node tools/check-locked-packages.mjs && npm ls --all --offline >/dev/null
      else
        node --input-type=module -e 'await import("./main.mjs")'
      fi
    } &&
    node tools/check-playwright.mjs &&
    node tools/check-local-capabilities.mjs "$2" --enabled-only
)

prepare_launch() {
  local root=$1 settings=$2 brew_bin
  if brew_bin=$(find_homebrew 2>/dev/null); then add_homebrew_runtime "$brew_bin"; fi
  if launch_dependencies_ready "$root" "$settings" >/dev/null 2>&1; then return 0; fi

  echo "Repairing missing or outdated local dependencies before starting iPhone Agent."
  AA_DEPENDENCY_SETTINGS_FILE="$settings" /bin/bash "$root/install.sh" --dependencies-only || return
  if brew_bin=$(find_homebrew 2>/dev/null); then add_homebrew_runtime "$brew_bin"; fi
  launch_dependencies_ready "$root" "$settings" || {
    echo "Local dependencies still could not be verified after setup." >&2
    return 1
  }
}
