import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import { CantonClientBuilder } from "../../src/client/CantonClientBuilder";
import { KeycloakTokenProvider } from "../../src/client/keycloak-token-provider";
import { KEYCLOAK_CLIENT_CREDENTIALS_PARAMS, KEYCLOAK_PASSWORD_PARAMS } from "./test-utils";

const JSON_API_URL = "https://participant.example.com";
const VALIDATOR_URL = "https://wallet.example.com/api/validator";
const WALLET_PARTY_ID = "wallet::1220abc";
const WALLET_CLIENT_ID = "wallet-client";

type UserStatus = { party_id: string; user_onboarded: boolean };

describe("CantonClientBuilder token resolution", () => {
  let validatorRequests: AxiosRequestConfig[];

  beforeEach(() => {
    validatorRequests = [];
  });

  afterEach(() => {
    KeycloakTokenProvider.disposeAll();
    jest.restoreAllMocks();
  });

  function fakeServers(
    userStatus: UserStatus = { party_id: WALLET_PARTY_ID, user_onboarded: true }
  ) {
    jest.spyOn(axios, "request").mockImplementation((config: AxiosRequestConfig) => {
      if (config.url?.includes("/openid-connect/token")) {
        const clientId = (config.data as { client_id: string }).client_id;

        return Promise.resolve(<AxiosResponse>{
          data: { access_token: `token-of-${clientId}`, expires_in: 300 },
        });
      }
      if (config.url?.startsWith(VALIDATOR_URL)) {
        validatorRequests.push(config);

        return Promise.resolve(<AxiosResponse>{ data: userStatus });
      }

      return Promise.reject(new Error(`unexpected request to ${config.url}`));
    });
  }

  function validatorClient(validatorUrl: string, configure = (b: CantonClientBuilder) => b) {
    return configure(
      new CantonClientBuilder().withChainId(1).withRpcUrls([JSON_API_URL, validatorUrl])
    ).buildValidatorClient();
  }

  function sentAuthorization() {
    return validatorRequests.map((config) => config.headers?.["Authorization"] as unknown);
  }

  it("uses the default client for a validator URL without #clientId", async () => {
    fakeServers();
    const sut = validatorClient(`${VALIDATOR_URL}#type=validator-api`, (b) =>
      b.withKeycloakAuth(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS)
    );

    expect(await sut?.getWalletPartyId()).toBe(WALLET_PARTY_ID);
    expect(sentAuthorization()).toEqual([
      `Bearer token-of-${KEYCLOAK_CLIENT_CREDENTIALS_PARAMS.clientId}`,
    ]);
  });

  it("uses the client named by #clientId when it is configured", async () => {
    fakeServers();
    const sut = validatorClient(
      `${VALIDATOR_URL}#type=validator-api&clientId=${WALLET_CLIENT_ID}`,
      (b) => b.withKeycloakAuth({ ...KEYCLOAK_PASSWORD_PARAMS, walletClientId: WALLET_CLIENT_ID })
    );

    expect(await sut?.getWalletPartyId()).toBe(WALLET_PARTY_ID);
    expect(sentAuthorization()).toEqual([`Bearer token-of-${WALLET_CLIENT_ID}`]);
  });

  it("fails instead of sending no token when #clientId names an unconfigured client", async () => {
    fakeServers();
    const sut = validatorClient(`${VALIDATOR_URL}#type=validator-api&clientId=canton-ui`, (b) =>
      b.withKeycloakAuth(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS)
    );

    await expect(sut?.getWalletPartyId()).rejects.toThrow(
      `Keycloak client "canton-ui" required by ${VALIDATOR_URL} is not configured (configured: ${KEYCLOAK_CLIENT_CREDENTIALS_PARAMS.clientId})`
    );
    expect(validatorRequests).toEqual([]);
  });

  it("sends no token when no auth is configured", async () => {
    fakeServers();
    const sut = validatorClient(`${VALIDATOR_URL}#type=validator-api&clientId=canton-ui`);

    expect(await sut?.getWalletPartyId()).toBe(WALLET_PARTY_ID);
    expect(sentAuthorization()).toEqual([undefined]);
  });

  it("rejects a token user without a wallet instead of returning an empty party", async () => {
    fakeServers({ party_id: "", user_onboarded: false });
    const sut = validatorClient(`${VALIDATOR_URL}#type=validator-api`, (b) =>
      b.withKeycloakAuth(KEYCLOAK_CLIENT_CREDENTIALS_PARAMS)
    );

    await expect(sut?.getWalletPartyId()).rejects.toThrow("The token user has no wallet");
  });
});
