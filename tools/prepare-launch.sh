# The installer owns provisioning. The launcher only diagnoses missing
# dependencies and calls that same repair before starting the worker.
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/runtime-path.sh"

launch_dependencies_ready() (
  cd "$1" || return 1
  local imsg
  node_toolchain_ready || return 1
  imsg=$(node imessage/imsg-binary.mjs "$2") || return 1
  github_cli_ready &&
    chrome_runtime_ready "$mac_chrome" &&
    /usr/bin/xcode-select -p >/dev/null 2>&1 &&
    apple_git_ready &&
    apple_python_ready &&
    imsg_runtime_ready "$imsg" &&
    node_packages_ready &&
    node tools/check-playwright.mjs &&
    node tools/check-local-capabilities.mjs "$2" --enabled-only
)

prepare_launch() {
  local root=$1 settings=$2 brew_bin
  if brew_bin=$(find_homebrew 2>/dev/null); then
    add_homebrew_runtime "$brew_bin"
    select_working_github_cli "$brew_bin" || true
  fi
  if launch_dependencies_ready "$root" "$settings" >/dev/null 2>&1; then return 0; fi

  echo "Repairing missing or outdated local dependencies before starting iPhone Agent."
  AA_DEPENDENCY_SETTINGS_FILE="$settings" /bin/bash "$root/install.sh" --dependencies-only || return
  if brew_bin=$(find_homebrew 2>/dev/null); then
    add_homebrew_runtime "$brew_bin"
    select_working_github_cli "$brew_bin" || true
  fi
  launch_dependencies_ready "$root" "$settings" || {
    echo "Local dependencies still could not be verified after setup." >&2
    return 1
  }
}
