#!/bin/bash
# Upload to an already-configured Azure Blob static website ($web container).
# Usage: deploy_azure_blob.sh <site-dir> <storage-account> <resource-group> <slug>
set -euo pipefail
if [ $# -ne 4 ]; then echo "usage: $0 <site-dir> <storage-account> <resource-group> <slug>" >&2; exit 2; fi
DIR=$1; ACCOUNT=$2; RG=$3; SLUG=${4%/}
command -v az >/dev/null 2>&1 || { echo "az CLI is required" >&2; exit 3; }
az account show >/dev/null 2>&1 || { echo "az CLI is not authenticated" >&2; exit 3; }
az storage blob upload-batch --account-name "$ACCOUNT" --destination '$web' --source "$DIR" --destination-path "$SLUG" --overwrite --auth-mode login --only-show-errors
BASE=$(az storage account show --name "$ACCOUNT" --resource-group "$RG" --query primaryEndpoints.web --output tsv)
[ -n "$BASE" ] || { echo "Azure static website endpoint is unavailable" >&2; exit 4; }
URL="${BASE%/}/$SLUG/index.html"
code=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
echo "url=$URL status=$code"
[ "$code" = 200 ]
