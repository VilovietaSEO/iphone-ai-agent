#!/bin/bash
# Publish a site directory as a public GitHub repo served by GitHub Pages from the main branch root.
# Usage: deploy_github_pages.sh <site-dir> <repo-name> [owner=current gh user]
# Idempotent: creates the repo if missing, force-pushes the directory contents as one commit, enables Pages if not enabled,
# then polls the Pages URL until it returns 200 (up to ~4 minutes). Prints "url=... status=...".
set -euo pipefail
DIR=$1; REPO=$2; OWNER=${3:-$(gh api user --jq .login)}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
cp -R "$DIR"/. "$TMP"/; rm -rf "$TMP/.vercel" "$TMP/.git"; touch "$TMP/.nojekyll"
cd "$TMP"; git init -q -b main; git add -A
git -c user.name="cloud-site" -c user.email="cloud-site@users.noreply.github.com" commit -qm "Publish $REPO"
if ! gh repo view "$OWNER/$REPO" >/dev/null 2>&1; then
  gh repo create "$OWNER/$REPO" --public --description "Static site published by cloud-site" >/dev/null
fi
git remote add origin "https://github.com/$OWNER/$REPO.git"
git push -qf origin main
if ! gh api "repos/$OWNER/$REPO/pages" >/dev/null 2>&1; then
  gh api -X POST "repos/$OWNER/$REPO/pages" -f 'source[branch]=main' -f 'source[path]=/' >/dev/null
fi
URL="https://$(echo "$OWNER" | tr 'A-Z' 'a-z').github.io/$REPO/"
code=000; for i in $(seq 1 16); do sleep 15; code=$(curl -s -o /dev/null -w '%{http_code}' "$URL"); [ "$code" = 200 ] && break; done
echo "url=$URL status=$code"
[ "$code" = 200 ]
