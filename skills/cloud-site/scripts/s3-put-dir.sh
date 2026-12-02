#!/bin/bash
# Upload a directory to an S3-compatible bucket with SigV4 via curl, one PUT per file, Content-Type by extension.
# Usage: s3-put-dir.sh <local-dir> <endpoint-url> <bucket> <prefix> <keychain-service>
#   keychain-service: a macOS generic password whose account is the access key id and password is the secret.
#   Prints one "FAIL <code> <relpath>" line per failure and a final "uploaded=N failed=M" line. Exit 1 on any failure.
set -uo pipefail
if [ $# -ne 5 ]; then sed -n 2,5p "$0"; exit 2; fi
DIR=${1%/}; EP=${2%/}; BUCKET=$3; PREFIX=${4%/}; SVC=$5
KEY=$(security find-generic-password -s "$SVC" 2>/dev/null | sed -n 's/.*"acct"<blob>="\(.*\)"/\1/p')
SEC=$(security find-generic-password -s "$SVC" -w 2>/dev/null || true)
if [ -z "$KEY" ] || [ -z "$SEC" ]; then echo "no credentials in Keychain service '$SVC'" >&2; exit 3; fi
ctype() { case "${1##*.}" in
  html|htm) echo "text/html; charset=utf-8";; css) echo "text/css; charset=utf-8";; js|mjs) echo "application/javascript; charset=utf-8";;
  json) echo application/json;; webp) echo image/webp;; png) echo image/png;; jpg|jpeg) echo image/jpeg;; gif) echo image/gif;;
  svg) echo image/svg+xml;; ico) echo image/x-icon;; avif) echo image/avif;; woff2) echo font/woff2;; woff) echo font/woff;;
  txt) echo "text/plain; charset=utf-8";; xml) echo application/xml;; pdf) echo application/pdf;; mp4) echo video/mp4;; webm) echo video/webm;;
  *) echo application/octet-stream;; esac; }
n=0; fail=0
while IFS= read -r -d '' f; do
  rel=${f#$DIR/}
  case "$rel" in .DS_Store|*/.DS_Store|.vercel/*|.git/*|node_modules/*) continue;; esac
  ct=$(ctype "$f")
  case "$ct" in text/html*) cc="public, max-age=300";; *) cc="public, max-age=86400";; esac
  code=$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "aws:amz:auto:s3" --user "$KEY:$SEC" \
    -X PUT -T "$f" -H "Content-Type: $ct" -H "Cache-Control: $cc" "$EP/$BUCKET/$PREFIX/$rel")
  if [ "$code" = 200 ]; then n=$((n+1)); else fail=$((fail+1)); echo "FAIL $code $rel"; fi
done < <(find "$DIR" -type f -print0)
echo "uploaded=$n failed=$fail"
[ "$fail" -eq 0 ]
