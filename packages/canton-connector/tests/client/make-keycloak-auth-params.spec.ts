import { RedstoneCommon } from "@redstone-finance/utils";
import {
  encodeKeycloakParams,
  isClientCredentialsParams,
} from "../../src/client/KeycloakTokenProviderParams";
import { makeKeycloakAuthParams } from "../../src/client/make-keycloak-auth-params";
import { KEYCLOAK_CLIENT_CREDENTIALS_PARAMS, KEYCLOAK_PASSWORD_PARAMS } from "./test-utils";

describe("makeKeycloakAuthParams", () => {
  it("detects client credentials by the presence of clientSecret", () => {
    const params = makeKeycloakAuthParams(encodeKeycloakParams(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS));

    expect(isClientCredentialsParams(params)).toBe(true);
    expect(params).toEqual(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS);
  });

  it("keeps parsing the existing password blob", () => {
    const params = makeKeycloakAuthParams(encodeKeycloakParams(KEYCLOAK_PASSWORD_PARAMS));

    expect(isClientCredentialsParams(params)).toBe(false);
    expect(params).toEqual(KEYCLOAK_PASSWORD_PARAMS);
  });

  it("rejects a blob mixing clientSecret with username/password", () => {
    const mixed = { ...KEYCLOAK_CLIENT_CREDENTIALS_PARAMS, username: "u", password: "p" };

    expect(() => makeKeycloakAuthParams(encodeKeycloakParams(mixed))).toThrow("unrecognized_keys");
  });

  it("rejects a client credentials blob without url", () => {
    const { url: _url, ...withoutUrl } = KEYCLOAK_CLIENT_CREDENTIALS_PARAMS;

    expect(() =>
      makeKeycloakAuthParams(RedstoneCommon.toBase64(RedstoneCommon.JSONstringify(withoutUrl)))
    ).toThrow("expected string, received undefined");
  });
});
