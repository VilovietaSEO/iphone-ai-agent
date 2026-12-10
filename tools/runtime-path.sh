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

add_homebrew_runtime() {
  local brew_path=$1
  local prefix
  prefix=$("$brew_path" --prefix) || return
  export PATH="$PATH:$prefix/bin"
  if ! node_runtime_ready; then
    local node_prefix
    node_prefix=$("$brew_path" --prefix node@24) || return
    export PATH="$node_prefix/bin:$PATH"
  fi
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
  if "$brew_path" list --versions imsg >/dev/null 2>&1; then
    "$brew_path" upgrade steipete/tap/imsg
  else
    "$brew_path" install steipete/tap/imsg
  fi
}

apple_python_ready() {
  local python
  python=$(/usr/bin/xcrun --find python3 2>/dev/null) &&
    "$python" -c 'import sys; sys.exit(sys.version_info.major != 3)'
}

github_cli_ready() {
  gh --version >/dev/null 2>&1
}

repair_homebrew_gh() {
  local brew_path=$1
  if "$brew_path" list --versions gh >/dev/null 2>&1; then
    "$brew_path" reinstall gh
  else
    "$brew_path" install gh
  fi
}

# Runs from the application root. npm owns the containing tree for a
# registry install. A source checkout instead has its own lockfile.
node_packages_ready() {
  if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then
    node tools/check-locked-packages.mjs && npm ls --all --offline >/dev/null
  else
    node --input-type=module -e 'await import("./main.mjs"); await import("playwright")'
  fi
}
