export const KEYCLOAK_URL = "https://keycloak.example.com";
export const KEYCLOAK_REALM = "test-realm";
export const KEYCLOAK_PASSWORD_PARAMS = {
  url: KEYCLOAK_URL,
  realm: KEYCLOAK_REALM,
  clientId: "ropc-client",
  username: "user",
  password: "pass",
};
export const KEYCLOAK_CLIENT_CREDENTIALS_PARAMS = {
  url: KEYCLOAK_URL,
  realm: KEYCLOAK_REALM,
  clientId: "node-fetcher",
  clientSecret: "s3cret",
};
