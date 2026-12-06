import { createOidcSignIn } from "./oidc-sign-in.mjs";

export function createMicrosoftSignIn({ origin, tenantId, clientId, clientSecret }, options) {
  const issuer = new URL(`https://login.microsoftonline.com/${tenantId}/v2.0`);
  return createOidcSignIn({
    origin, clientId, clientSecret, issuer, provider: "microsoft",
    validateClaims: claims => claims.iss === issuer.href && claims.tid === tenantId,
    displayEmail: () => true,
  }, options);
}
