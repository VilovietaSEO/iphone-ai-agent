import * as oidc from "openid-client";

const issuer = new URL("https://accounts.google.com");

export function createGoogleSignIn({ origin, clientId, clientSecret }, { request } = {}) {
  const redirectUri = new URL("/auth/google/callback", origin).href;
  let configuration;
  const getConfiguration = () => configuration ??= oidc.discovery(
    issuer, clientId, clientSecret, undefined, {
      timeout: 10, execute: [oidc.enableNonRepudiationChecks], ...(request ? { [oidc.customFetch]: request } : {}),
    },
  ).catch(error => {
    configuration = undefined;
    throw error;
  });

  return {
    async begin() {
      const config = await getConfiguration();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: "openid email",
        response_type: "code",
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: "S256",
        prompt: "select_account",
      });
      return { url: url.href, state, nonce, verifier };
    },
    async finish(callback, flow) {
      const tokens = await oidc.authorizationCodeGrant(await getConfiguration(), callback, {
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        pkceCodeVerifier: flow.verifier,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (claims?.iss !== issuer.origin || typeof claims.sub !== "string" || !claims.sub) {
        throw new Error("Google did not confirm the account identity.");
      }
      return {
        issuer: claims.iss,
        subject: claims.sub,
        email: claims.email_verified === true && typeof claims.email === "string" ? claims.email : null,
      };
    },
  };
}
