import { createOidcSignIn } from "./oidc-sign-in.mjs";

const issuer = new URL("https://accounts.google.com");

export function createGoogleSignIn(config, options) {
  return createOidcSignIn({
    ...config, issuer, provider: "google",
    validateClaims: claims => claims.iss === issuer.origin,
    displayEmail: claims => claims.email_verified === true,
  }, options);
}
