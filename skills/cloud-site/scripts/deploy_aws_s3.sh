#!/bin/bash
# Upload to an already-configured public Amazon S3 static website bucket.
# Usage: deploy_aws_s3.sh <site-dir> <region> <bucket> <slug> <keychain-service>
# The bucket's website hosting, public-read policy, and billing guardrails are preconditions.
set -euo pipefail
if [ $# -ne 5 ]; then echo "usage: $0 <site-dir> <region> <bucket> <slug> <keychain-service>" >&2; exit 2; fi
DIR=$1; REGION=$2; BUCKET=$3; SLUG=${4%/}; SVC=$5
command -v aws >/dev/null 2>&1 || { echo "aws CLI is required" >&2; exit 3; }
KEY=$(security find-generic-password -s "$SVC" 2>/dev/null | sed -n 's/.*"acct"<blob>="\(.*\)"/\1/p')
SEC=$(security find-generic-password -s "$SVC" -w 2>/dev/null || true)
[ -n "$KEY" ] && [ -n "$SEC" ] || { echo "no credentials in Keychain service '$SVC'" >&2; exit 3; }
export AWS_ACCESS_KEY_ID=$KEY AWS_SECRET_ACCESS_KEY=$SEC AWS_DEFAULT_REGION=$REGION
aws s3 cp "$DIR" "s3://$BUCKET/$SLUG/" --recursive --only-show-errors
URL=${AWS_S3_WEBSITE_URL:-http://$BUCKET.s3-website-$REGION.amazonaws.com/$SLUG/index.html}
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
echo "url=$URL status=$code"
[ "$code" = 200 ]
