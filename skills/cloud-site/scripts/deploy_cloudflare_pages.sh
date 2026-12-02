#!/bin/bash
# Deploy a site directory to Cloudflare Pages by direct upload and print the production URL.
# Usage: deploy_cloudflare_pages.sh <site-dir> <project-name> [keychain-service=cloudflare-api-token]
# Requires: a Cloudflare API token with "Cloudflare Pages: Edit" + "Account Settings: Read" stored in Keychain
# (account field = any label, password = token) and CLOUDFLARE_ACCOUNT_ID resolvable from the token (single account).
set -euo pipefail
DIR=$1; PROJECT=$2; SVC=${3:-cloudflare-api-token}
export CLOUDFLARE_API_TOKEN=$(security find-generic-password -s "$SVC" -w)
ACCT=$(curl -s https://api.cloudflare.com/client/v4/accounts -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import json,sys; r=json.load(sys.stdin)["result"]; print(r[0]["id"] if len(r)==1 else "")')
[ -n "$ACCT" ] || { echo "token sees zero or several accounts; set CLOUDFLARE_ACCOUNT_ID yourself" >&2; exit 3; }
export CLOUDFLARE_ACCOUNT_ID=$ACCT
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT; cp -R "$DIR"/. "$TMP"/; rm -rf "$TMP/.vercel" "$TMP/.git"
cd "$TMP"
exists=$(curl -s "https://api.cloudflare.com/client/v4/accounts/$ACCT/pages/projects/$PROJECT" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import json,sys; d=json.load(sys.stdin); print("yes" if d.get("success") and d.get("result") else "no")')
if [ "$exists" != yes ]; then
  npx -y wrangler@latest pages project create "$PROJECT" --production-branch main >/dev/null
fi
npx -y wrangler@latest pages deploy . --project-name "$PROJECT" --branch main --commit-dirty=true >"$TMP/deploy.log" 2>&1 || { cat "$TMP/deploy.log" >&2; exit 4; }
SUB=$(curl -s "https://api.cloudflare.com/client/v4/accounts/$ACCT/pages/projects/$PROJECT" -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["subdomain"])')
URL="https://$SUB/"
code=000; for i in $(seq 1 12); do code=$(curl -s -o /dev/null -w '%{http_code}' "$URL"); [ "$code" = 200 ] && break; sleep 5; done
echo "url=$URL status=$code"
[ "$code" = 200 ]
