#!/bin/bash
# Upload to an already-configured public Backblaze B2 S3-compatible bucket.
# Usage: deploy_backblaze_b2.sh <site-dir> <region> <bucket> <slug> <keychain-service>
set -euo pipefail
if [ $# -ne 5 ]; then echo "usage: $0 <site-dir> <region> <bucket> <slug> <keychain-service>" >&2; exit 2; fi
DIR=$1; REGION=$2; BUCKET=$3; SLUG=${4%/}; SVC=$5
HERE=$(cd "$(dirname "$0")" && pwd)
EP="https://s3.$REGION.backblazeb2.com"
"$HERE/s3-put-dir.sh" "$DIR" "$EP" "$BUCKET" "$SLUG" "$SVC"
URL="https://$BUCKET.s3.$REGION.backblazeb2.com/$SLUG/index.html"
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
echo "url=$URL status=$code"
[ "$code" = 200 ]
