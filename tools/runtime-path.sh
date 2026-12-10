# Shared by the installer and the login launcher, which may start with a short PATH.
find_homebrew() {
  command -v brew || {
    if [ -x /opt/homebrew/bin/brew ]; then printf '%s\n' /opt/homebrew/bin/brew
    elif [ -x /usr/local/bin/brew ]; then printf '%s\n' /usr/local/bin/brew
    else return 1
    fi
  }
}

node_runtime_ready() {
  command -v node >/dev/null 2>&1 &&
    node -e 'const path = require("node:fs").realpathSync(process.execPath); const supported = /^\/(?:opt\/homebrew|usr\/local)\/Cellar\/node(?:@24)?\/[^/]+\/bin\/node$/.test(path) || path === "/usr/local/bin/node"; process.exit(process.versions.node.startsWith("24.") && supported ? 0 : 1)' >/dev/null 2>&1
}

node_toolchain_ready() {
  node_runtime_ready && npm --version >/dev/null 2>&1
}

repair_homebrew_node() {
  local brew_path=$1
  if "$brew_path" list --versions node@24 >/dev/null 2>&1; then
    "$brew_path" reinstall node@24
  else
    "$brew_path" install node@24
  fi
}

add_homebrew_node() {
  local node_prefix
  node_prefix=$("$1" --prefix node@24) || return
  [ -x "$node_prefix/bin/node" ] && [ -x "$node_prefix/bin/npm" ] || return 1
  export PATH="$node_prefix/bin:$PATH"
  hash -r
}

add_homebrew_runtime() {
  local brew_path=$1
  local prefix
  prefix=$("$brew_path" --prefix) || return
  export PATH="$PATH:$prefix/bin"
  if ! node_toolchain_ready; then add_homebrew_node "$brew_path" || true; fi
}

# The worker needs an explicit iMessage-only send path. Probe help without
# opening Messages, touching chat storage, or sending anything.
imsg_runtime_ready() {
  local runtime_help
  runtime_help=$("$1" send --help 2>&1) || return 1
  printf '%s\n' "$runtime_help" | /usr/bin/grep -Eq '^[[:space:]]+--no-sms-fallback([[:space:]]|$)'
}

repair_homebrew_imsg() {
  local brew_path=$1
  local imsg_path=$2
  if "$brew_path" list --versions imsg >/dev/null 2>&1; then
    if "$brew_path" upgrade steipete/tap/imsg && imsg_runtime_ready "$imsg_path"; then
      return 0
    fi
    "$brew_path" reinstall steipete/tap/imsg
  else
    "$brew_path" install steipete/tap/imsg
  fi
}

apple_python_ready() {
  # Credentials use the system launcher. The sandbox has its own framework probe.
  /usr/bin/python3 -c 'import sys; sys.exit(sys.version_info.major != 3)'
}

apple_git_ready() {
  /usr/bin/git --version >/dev/null 2>&1
}

github_cli_ready() {
  "${1:-gh}" --version >/dev/null 2>&1
}

# A stale CLI earlier in PATH can hide a healthy Homebrew installation.
# Prefer the formula's bin directory only when the selected gh cannot run.
select_working_github_cli() {
  github_cli_ready && return 0
  [ -n "${1:-}" ] || return 1
  local formula_prefix
  formula_prefix=$("$1" --prefix gh) || return
  github_cli_ready "$formula_prefix/bin/gh" || return 1
  export PATH="$formula_prefix/bin:$PATH"
  hash -r
}

# Run from the application root. A failed launch can mean the cached browser
# files are present but unusable. Force replacement of this Playwright version.
repair_playwright_chromium() {
  local playwright_cli
  playwright_cli=$(node --input-type=module -e '
    import { fileURLToPath } from "node:url";
    const manifest = import.meta.resolve("playwright/package.json");
    process.stdout.write(fileURLToPath(new URL("./cli.js", manifest)));
  ') || return
  node "$playwright_cli" install --force chromium
}

repair_homebrew_gh() {
  local brew_path=$1
  if "$brew_path" list --versions gh >/dev/null 2>&1; then
    "$brew_path" reinstall gh
  else
    "$brew_path" install gh
  fi
}

mac_chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

chrome_runtime_ready() {
  [ -x "$1" ] && node -e '
    const { spawnSync } = require("node:child_process");
    const result = spawnSync(process.argv[1], ["--version"], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL" });
    process.exit(result.status === 0 && /^Google Chrome [0-9]+/m.test(result.stdout) ? 0 : 1);
  ' "$1"
}

repair_homebrew_chrome() {
  local brew_path=$1
  if "$brew_path" list --cask --versions google-chrome >/dev/null 2>&1; then
    "$brew_path" reinstall --cask google-chrome
  else
    "$brew_path" install --cask google-chrome
  fi
}

# Runs from the application root. npm owns the containing tree for a
# registry install. A source checkout instead has its own lockfile.
node_packages_ready() {
  if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then
    node tools/check-locked-packages.mjs || return
    if [ "$(basename "$(dirname "$PWD")")" != node_modules ]; then
      npm ls --all --offline >/dev/null || return
    fi
  fi
  node tools/check-runtime-packages.mjs
}
