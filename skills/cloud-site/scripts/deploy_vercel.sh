#!/bin/bash
# Deploy a site directory to Vercel as project <name> on its free <name>.vercel.app subdomain. No custom domain is added.
# Usage: deploy_vercel.sh <site-dir> <project-name>
# Requires: vercel CLI logged in (vercel whoami). Idempotent: creates the project if missing, links a temp copy, deploys to production.
set -euo pipefail
DIR=$1; PROJECT=$2
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT; cp -R "$DIR"/. "$TMP"/; rm -rf "$TMP/.vercel" "$TMP/.git"
[ -f "$TMP/vercel.json" ] || echo '{"cleanUrls":true}' > "$TMP/vercel.json"
cd "$TMP"
vercel project inspect "$PROJECT" >/dev/null 2>&1 || vercel project add "$PROJECT" >/dev/null
vercel link --yes --project "$PROJECT" >/dev/null 2>&1
vercel deploy --prod --yes >"$TMP/deploy.log" 2>"$TMP/deploy.err" || { cat "$TMP/deploy.err" >&2; exit 4; }
URL="https://$PROJECT.vercel.app/"
code=000; for i in $(seq 1 12); do code=$(curl -s -o /dev/null -w '%{http_code}' "$URL"); [ "$code" = 200 ] && break; sleep 5; done
echo "url=$URL status=$code deployment=$(tail -1 "$TMP/deploy.log")"
[ "$code" = 200 ]
