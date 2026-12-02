#!/bin/bash
# Upload a static site to an existing public_read bucket on one Neon branch.
# Usage: deploy_neon_object_storage.sh <site-dir> <project-id> <branch-id> <bucket> <slug> [storage-endpoint]
set -euo pipefail
if [ "$#" -lt 5 ] || [ "$#" -gt 6 ]; then
  echo "usage: $0 <site-dir> <project-id> <branch-id> <bucket> <slug> [storage-endpoint]" >&2
  exit 2
fi
DIR=$1; PROJECT=$2; BRANCH=$3; BUCKET=$4; SLUG=${5#/}; SLUG=${SLUG%/}
if [ ! -f "$DIR/index.html" ] || [ -z "$SLUG" ]; then
  echo "site directory needs index.html and a nonempty slug" >&2
  exit 2
fi
# Homebrew's current node may be broken while its supported Node 24 remains usable.
if [ -x /opt/homebrew/opt/node@24/bin/node ]; then
  export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
fi
cli=(npx --yes neon@6.1.0)
if [ "$#" -eq 6 ]; then
  ENDPOINT=${6%/}
else
  if ! storage_json=$("${cli[@]}" api "/projects/$PROJECT/branches/$BRANCH/storage" --output json 2>/dev/null); then
    echo "could not read the branch storage endpoint; check Neon CLI authentication" >&2
    exit 1
  fi
  if ! ENDPOINT=$(printf '%s' "$storage_json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["s3_endpoint"].rstrip("/"))' 2>/dev/null); then
    echo "Neon storage response did not contain an endpoint" >&2
    exit 1
  fi
fi
case "$ENDPOINT" in
  https://"$BRANCH".storage.*.neon.tech) ;;
  *) echo "endpoint must be the selected branch's HTTPS Neon storage endpoint" >&2; exit 2 ;;
esac
count=0
while IFS= read -r -d '' file; do
  relative=${file#"$DIR"/}
  case "$relative" in
    *.html) mime='text/html; charset=utf-8' ;;
    *.css) mime='text/css; charset=utf-8' ;;
    *.js) mime='text/javascript; charset=utf-8' ;;
    *.svg) mime='image/svg+xml' ;;
    *.json) mime='application/json' ;;
    *.md) mime='text/markdown; charset=utf-8' ;;
    *.png) mime='image/png' ;;
    *.jpg|*.jpeg) mime='image/jpeg' ;;
    *.webp) mime='image/webp' ;;
    *.woff2) mime='font/woff2' ;;
    *) mime='application/octet-stream' ;;
  esac
  if ! "${cli[@]}" buckets object put "$BUCKET/$SLUG/$relative" \
      --project-id "$PROJECT" --branch "$BRANCH" --file "$file" \
      --content-type "$mime" --no-color >/dev/null 2>&1; then
    echo "Neon upload failed for $relative; check CLI authentication, branch, and bucket" >&2
    exit 1
  fi
  count=$((count + 1))
done < <(find "$DIR" -type f -print0)

URL="$ENDPOINT/$BUCKET/$SLUG/index.html"
code=$(curl -sS -o /dev/null -w '%{http_code}' "$URL")
echo "uploaded=$count" >&2
echo "url=$URL status=$code"
[ "$code" = 200 ]
