#!/bin/bash
# Upload to an already-configured public Google Cloud Storage bucket.
# Usage: deploy_google_cloud_storage.sh <site-dir> <bucket> <slug>
# The bucket, project/billing scope, and public-read policy are preconditions.
set -euo pipefail
if [ $# -ne 3 ]; then echo "usage: $0 <site-dir> <bucket> <slug>" >&2; exit 2; fi
DIR=$1; BUCKET=$2; SLUG=${3%/}
command -v gcloud >/dev/null 2>&1 || { echo "gcloud CLI is required" >&2; exit 3; }
gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | grep -q . || { echo "gcloud CLI is not authenticated" >&2; exit 3; }
gcloud storage cp --recursive "$DIR" "gs://$BUCKET/$SLUG/"
URL="https://storage.googleapis.com/$BUCKET/$SLUG/index.html"
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
echo "url=$URL status=$code"
[ "$code" = 200 ]
