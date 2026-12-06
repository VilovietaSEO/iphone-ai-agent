import * as oidc from "openid-client";

export function createOidcSignIn({ origin, clientId, clientSecret, issuer, provider, validateClaims, displayEmail }, { request } = {}) {
  const redirectUri = new URL(`/auth/${provider}/callback`, origin).href;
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
      if (!claims || typeof claims.sub !== "string" || !claims.sub || !validateClaims(claims)) {
        throw new Error("The sign-in provider did not confirm the account identity.");
      }
      return {
        issuer: claims.iss,
        subject: claims.sub,
        email: typeof claims.email === "string" && displayEmail(claims) ? claims.email : null,
      };
    },
  };
}
