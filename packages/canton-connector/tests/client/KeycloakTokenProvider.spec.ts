import { RedstoneCommon } from "@redstone-finance/utils";
import axios, { AxiosResponse } from "axios";
import { isDeepStrictEqual } from "node:util";
import { KeycloakTokenProvider } from "../../src/client/keycloak-token-provider";
import {
  KEYCLOAK_CLIENT_CREDENTIALS_PARAMS,
  KEYCLOAK_PASSWORD_PARAMS,
  KEYCLOAK_REALM,
  KEYCLOAK_URL,
} from "./test-utils";

type KeycloakExchange = { request: object; response: object };

const TOKEN_URL = `${KEYCLOAK_URL}/auth/realms/${KEYCLOAK_REALM}/protocol/openid-connect/token`;
const CLIENT_CREDENTIALS_GRANT = "client_credentials";
const PASSWORD_GRANT = "password";
const CLIENT_CREDENTIALS_TOKEN = "client-credentials-token";
const PASSWORD_TOKEN = "password-token";
const REFRESHED_TOKEN = "refreshed-token";
const REFRESH_TOKEN = "refresh-token";
const TOKEN_TTL_SECS = 300;
const STALE_TOKEN_TTL_SECS = 1;
const REFRESH_TOKEN_TTL_SECS = 600;

describe("KeycloakTokenProvider", () => {
  afterEach(() => {
    KeycloakTokenProvider.disposeAll();
    jest.restoreAllMocks();
  });

  it("gets a token with the client credentials grant", async () => {
    fakeKeycloak({
      request: clientCredentialsRequest(),
      response: issuedToken(CLIENT_CREDENTIALS_TOKEN),
    });
    const sut = KeycloakTokenProvider.getInstance(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS);

    expect(await sut.getToken()).toBe(CLIENT_CREDENTIALS_TOKEN);
  });

  it("passes scope when configured", async () => {
    const scope = "daml_ledger_api";
    fakeKeycloak({
      request: { ...clientCredentialsRequest(), scope },
      response: issuedToken(CLIENT_CREDENTIALS_TOKEN),
    });
    const sut = KeycloakTokenProvider.getInstance({ ...KEYCLOAK_CLIENT_CREDENTIALS_PARAMS, scope });

    expect(await sut.getToken()).toBe(CLIENT_CREDENTIALS_TOKEN);
  });

  it("caches the token until it is close to expiry", async () => {
    fakeKeycloak({
      request: clientCredentialsRequest(),
      response: issuedToken(CLIENT_CREDENTIALS_TOKEN),
    });
    const sut = KeycloakTokenProvider.getInstance(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS);

    expect([await sut.getToken(), await sut.getToken()]).toEqual([
      CLIENT_CREDENTIALS_TOKEN,
      CLIENT_CREDENTIALS_TOKEN,
    ]);
  });

  it("sends client_secret when refreshing with a refresh token", async () => {
    fakeKeycloak(
      {
        request: clientCredentialsRequest(),
        response: {
          access_token: CLIENT_CREDENTIALS_TOKEN,
          expires_in: STALE_TOKEN_TTL_SECS,
          refresh_token: REFRESH_TOKEN,
          refresh_expires_in: REFRESH_TOKEN_TTL_SECS,
        },
      },
      {
        request: {
          grant_type: "refresh_token",
          client_id: KEYCLOAK_CLIENT_CREDENTIALS_PARAMS.clientId,
          refresh_token: REFRESH_TOKEN,
          client_secret: KEYCLOAK_CLIENT_CREDENTIALS_PARAMS.clientSecret,
        },
        response: issuedToken(REFRESHED_TOKEN),
      }
    );
    const sut = KeycloakTokenProvider.getInstance(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS);

    expect([await sut.getToken(), await sut.getToken()]).toEqual([
      CLIENT_CREDENTIALS_TOKEN,
      REFRESHED_TOKEN,
    ]);
  });

  it("keeps using the password grant for username/password params", async () => {
    fakeKeycloak({
      request: {
        grant_type: PASSWORD_GRANT,
        client_id: KEYCLOAK_PASSWORD_PARAMS.clientId,
        username: KEYCLOAK_PASSWORD_PARAMS.username,
        password: KEYCLOAK_PASSWORD_PARAMS.password,
      },
      response: issuedToken(PASSWORD_TOKEN),
    });
    const sut = KeycloakTokenProvider.getInstance(KEYCLOAK_PASSWORD_PARAMS);

    expect(await sut.getToken()).toBe(PASSWORD_TOKEN);
  });

  it("returns separate instances for different grants of the same client id", async () => {
    const clientId = "same";
    const secret = "x";
    fakeKeycloak(
      {
        request: {
          grant_type: CLIENT_CREDENTIALS_GRANT,
          client_id: clientId,
          client_secret: secret,
        },
        response: issuedToken(CLIENT_CREDENTIALS_TOKEN),
      },
      {
        request: {
          grant_type: PASSWORD_GRANT,
          client_id: clientId,
          username: KEYCLOAK_PASSWORD_PARAMS.username,
          password: secret,
        },
        response: issuedToken(PASSWORD_TOKEN),
      }
    );
    const clientCredentials = KeycloakTokenProvider.getInstance({
      ...KEYCLOAK_CLIENT_CREDENTIALS_PARAMS,
      clientId,
      clientSecret: secret,
    });
    const password = KeycloakTokenProvider.getInstance({
      ...KEYCLOAK_PASSWORD_PARAMS,
      clientId,
      password: secret,
    });

    expect([await clientCredentials.getToken(), await password.getToken()]).toEqual([
      CLIENT_CREDENTIALS_TOKEN,
      PASSWORD_TOKEN,
    ]);
  });

  function fakeKeycloak(...exchanges: KeycloakExchange[]) {
    jest.spyOn(axios, "request").mockImplementation((config) => {
      const index = exchanges.findIndex(
        ({ request }) => config.url === TOKEN_URL && isDeepStrictEqual(config.data, request)
      );
      if (index < 0) {
        return Promise.reject(
          new Error(`Keycloak rejects ${RedstoneCommon.stringify(config.data)}`)
        );
      }

      const [{ response }] = exchanges.splice(index, 1);

      return Promise.resolve(<AxiosResponse>{ data: response });
    });
  }

  function clientCredentialsRequest() {
    return {
      grant_type: CLIENT_CREDENTIALS_GRANT,
      client_id: KEYCLOAK_CLIENT_CREDENTIALS_PARAMS.clientId,
      client_secret: KEYCLOAK_CLIENT_CREDENTIALS_PARAMS.clientSecret,
    };
  }

  function issuedToken(accessToken: string) {
    return { access_token: accessToken, expires_in: TOKEN_TTL_SECS };
  }
});
