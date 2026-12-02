#!/bin/bash
# Deploy a site directory to a public Tigris bucket under <slug>/ and print the public index URL.
# Usage: deploy_tigris.sh <site-dir> <slug> [bucket=your-sites-bucket] [keychain-service=tigris-<bucket>]
# Requires: the bucket exists and is public (flyctl storage create -n <bucket> -o <org> -p -y), creds in Keychain.
set -euo pipefail
DIR=$1; SLUG=$2; BUCKET=${3:-your-sites-bucket}; SVC=${4:-tigris-$BUCKET}
HERE=$(cd "$(dirname "$0")" && pwd)
"$HERE/s3-put-dir.sh" "$DIR" https://fly.storage.tigris.dev "$BUCKET" "$SLUG" "$SVC"
URL="https://$BUCKET.fly.storage.tigris.dev/$SLUG/index.html"
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
echo "url=$URL status=$code"
[ "$code" = 200 ]
