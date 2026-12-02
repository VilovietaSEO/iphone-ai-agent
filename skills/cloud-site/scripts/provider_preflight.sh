#!/bin/bash
# Report provider readiness signals without printing passwords, tokens, or key material.
# This is an inventory, not proof of a project, bucket, billing state, deployment, or live URL.
set -u
printf '%s\t%s\t%s\n' provider signal state

has_cmd() { command -v "$1" >/dev/null 2>&1; }
keychain_has() {
  security find-generic-password -s "$1" >/dev/null 2>&1
}
emit() { printf '%s\t%s\t%s\n' "$1" "$2" "$3"; }

if has_cmd gh; then
  if gh auth status >/dev/null 2>&1; then emit github-pages cli-login present; else emit github-pages cli-login absent; fi
else emit github-pages cli-installed absent; fi

if has_cmd vercel; then
  if vercel whoami >/dev/null 2>&1; then emit vercel cli-login present; else emit vercel cli-login absent; fi
else emit vercel cli-installed absent; fi

if has_cmd flyctl; then
  if flyctl auth whoami >/dev/null 2>&1; then emit tigris cli-login present; else emit tigris cli-login absent; fi
else emit tigris cli-installed absent; fi

if keychain_has cloudflare-api-token; then emit cloudflare-pages keychain-token present; else emit cloudflare-pages keychain-token absent; fi
if keychain_has tigris-your-sites-bucket; then emit tigris keychain-credentials present; else emit tigris keychain-credentials absent; fi

if has_cmd aws; then emit amazon-s3 cli-installed present; else emit amazon-s3 cli-installed absent; fi
if keychain_has aws; then emit amazon-s3 keychain-credentials present; else emit amazon-s3 keychain-credentials absent; fi

if has_cmd az; then emit azure-blob cli-installed present; else emit azure-blob cli-installed absent; fi
if has_cmd az && az account show >/dev/null 2>&1; then emit azure-blob cli-login present; else emit azure-blob cli-login absent; fi

if has_cmd b2; then emit backblaze-b2 cli-installed present; else emit backblaze-b2 cli-installed absent; fi
if keychain_has backblaze; then emit backblaze-b2 keychain-credentials present; else emit backblaze-b2 keychain-credentials absent; fi

if has_cmd npx; then emit neon-object-storage npx-installed present; else emit neon-object-storage npx-installed absent; fi
if [ -f "${XDG_CONFIG_HOME:-$HOME/.config}/neon/profiles.json" ]; then
  emit neon-object-storage local-profile present
else
  emit neon-object-storage local-profile absent
fi

if has_cmd gcloud; then emit google-cloud-storage cli-installed present; else emit google-cloud-storage cli-installed absent; fi
if has_cmd gcloud && gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | grep -q .; then emit google-cloud-storage cli-login present; else emit google-cloud-storage cli-login absent; fi

emit digitalocean-spaces keychain-credentials "$(keychain_has s3-digitalocean-local-business-association && echo present || echo absent)"
