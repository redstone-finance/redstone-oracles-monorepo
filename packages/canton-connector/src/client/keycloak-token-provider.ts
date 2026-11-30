import { loggerFactory, RedstoneCommon } from "@redstone-finance/utils";
import { createHash } from "node:crypto";
import { decodeJwtPayload } from "../utils/utils";
import {
  isClientCredentialsParams,
  KeycloakClientCredentialsParams,
  KeycloakTokenProviderParams,
  makeKeycloakParams,
} from "./KeycloakTokenProviderParams";

const EXPIRATION_MARGIN_MS = RedstoneCommon.secsToMs(30);

const HEADERS = { "Content-Type": "application/x-www-form-urlencoded" };
const GRANT_TYPE_REFRESH_TOKEN = "refresh_token" as const;
const GRANT_TYPE_PASSWORD = "password" as const;
const GRANT_TYPE_CLIENT_CREDENTIALS = "client_credentials" as const;

const RETRY_CONFIG = { maxRetries: 3, waitBetweenMs: 100 };

type GetTokenRequest = {
  client_id: string;
} & (
  | {
      grant_type: typeof GRANT_TYPE_PASSWORD;
      username: string;
      password: string;
      totp?: string;
    }
  | {
      grant_type: typeof GRANT_TYPE_CLIENT_CREDENTIALS;
      client_secret: string;
      scope?: string;
    }
  | {
      grant_type: typeof GRANT_TYPE_REFRESH_TOKEN;
      refresh_token: string;
      client_secret?: string;
    }
);

type Credentials =
  | {
      grantType: typeof GRANT_TYPE_PASSWORD;
      username: string;
      password: string;
      getTotp?: GetTotpFn;
    }
  | {
      grantType: typeof GRANT_TYPE_CLIENT_CREDENTIALS;
      clientSecret: string;
      scope?: string;
    };

type GetTokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  refresh_expires_in?: number;
};

export type GetTotpFn = () => Promise<string | undefined>;

export type KeycloakTokenProviderOptions = KeycloakTokenProviderParams & {
  getTotp?: GetTotpFn;
  walletGetTotp?: GetTotpFn;
};

export type KeycloakAuthOptions = KeycloakTokenProviderOptions | KeycloakClientCredentialsParams;

export type KeycloakAuthInput = KeycloakAuthOptions | string;

export class KeycloakTokenProvider {
  private static logger = loggerFactory("keycloak-token-provider");
  private static instances: { [key: string]: KeycloakTokenProvider | undefined } = {};

  private accessToken?: string;
  private refreshToken?: string;
  private expiresAt = 0;
  private refreshExpiresAt = 0;
  private used = false;
  private timer?: NodeJS.Timeout;
  private refreshingPromise?: Promise<string>;

  static getInstance(opts?: KeycloakAuthOptions) {
    const resolvedOpts: KeycloakAuthOptions = opts ?? makeKeycloakParams();
    const { url, realm, clientId } = resolvedOpts;

    const tokenUrl = `${url}/auth/realms/${realm}/protocol/openid-connect/token`;
    const credentials: Credentials = isClientCredentialsParams(resolvedOpts)
      ? {
          grantType: GRANT_TYPE_CLIENT_CREDENTIALS,
          clientSecret: resolvedOpts.clientSecret,
          scope: resolvedOpts.scope,
        }
      : {
          grantType: GRANT_TYPE_PASSWORD,
          username: resolvedOpts.username,
          password: resolvedOpts.password,
          getTotp: resolvedOpts.getTotp,
        };

    const key = [tokenUrl, clientId, ...KeycloakTokenProvider.credentialsKey(credentials)].join(
      "#"
    );

    this.instances[key] ??= new KeycloakTokenProvider(tokenUrl, clientId, credentials);

    return this.instances[key];
  }

  private constructor(
    private readonly tokenUrl: string,
    private readonly clientId: string,
    private readonly credentials: Credentials
  ) {}

  async getToken() {
    this.used = true;

    if (this.accessToken && Date.now() < this.expiresAt - EXPIRATION_MARGIN_MS) {
      KeycloakTokenProvider.logToken("cache-hit", this.accessToken);

      return this.accessToken;
    }

    return await this.refresh();
  }

  dispose() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  static disposeAll() {
    Object.values(this.instances).forEach((instance) => instance?.dispose());
    this.instances = {};
  }

  private async refresh() {
    const pending = this.refreshingPromise;
    if (pending) {
      return await pending;
    }

    const promise = this.doRefresh();
    this.refreshingPromise = promise;

    try {
      return await promise;
    } catch (e) {
      KeycloakTokenProvider.logger.error(
        `Failed to get token! ${RedstoneCommon.stringifyError(e)}`
      );

      throw e;
    } finally {
      if (this.refreshingPromise === promise) {
        this.refreshingPromise = undefined;
      }
    }
  }

  private async doRefresh() {
    if (this.refreshToken && Date.now() < this.refreshExpiresAt - EXPIRATION_MARGIN_MS) {
      try {
        return await this.requestToken({
          grant_type: GRANT_TYPE_REFRESH_TOKEN,
          client_id: this.clientId,
          refresh_token: this.refreshToken,
          ...this.clientSecretParam(),
        });
      } catch {
        this.refreshToken = undefined;
      }
    }

    return await this.requestToken(await this.makeGrantRequest());
  }

  private async makeGrantRequest() {
    const { credentials } = this;

    if (credentials.grantType === GRANT_TYPE_CLIENT_CREDENTIALS) {
      return {
        grant_type: GRANT_TYPE_CLIENT_CREDENTIALS,
        client_id: this.clientId,
        client_secret: credentials.clientSecret,
        ...(credentials.scope ? { scope: credentials.scope } : {}),
      };
    }

    const totp = await credentials.getTotp?.();

    return {
      grant_type: GRANT_TYPE_PASSWORD,
      client_id: this.clientId,
      username: credentials.username,
      password: credentials.password,
      ...(totp ? { totp } : {}),
    };
  }

  private clientSecretParam() {
    return this.credentials.grantType === GRANT_TYPE_CLIENT_CREDENTIALS
      ? { client_secret: this.credentials.clientSecret }
      : {};
  }

  private scheduleRefresh(expiresIn: number) {
    clearTimeout(this.timer);

    const delay = Math.max(RedstoneCommon.secsToMs(expiresIn) - 2 * EXPIRATION_MARGIN_MS, 0);
    if (!delay) {
      return;
    }

    this.timer = setTimeout(() => {
      if (!this.used) {
        KeycloakTokenProvider.logger.debug("Token unused, skipping auto-refresh");

        return;
      }
      this.used = false;

      this.refresh()
        .then((t) => KeycloakTokenProvider.logToken("auto-refresh", t))
        .catch((e) =>
          KeycloakTokenProvider.logger.error(
            `Token auto-refresh failed ${RedstoneCommon.stringifyError(e)}`
          )
        );
    }, delay);

    this.timer.unref();
  }

  private async requestToken(body: GetTokenRequest) {
    KeycloakTokenProvider.logger.info(`Requesting token with ${body.client_id}/${body.grant_type}`);

    const { data } = await RedstoneCommon.axiosPostWithRetries<GetTokenResponse>(
      this.tokenUrl,
      body,
      {
        ...RETRY_CONFIG,
        headers: HEADERS,
        fnName: "request-token",
      }
    );

    this.accessToken = data.access_token;
    this.refreshToken = data.refresh_token ?? this.refreshToken;
    this.expiresAt = Date.now() + RedstoneCommon.secsToMs(data.expires_in);
    this.refreshExpiresAt =
      Date.now() + RedstoneCommon.secsToMs(data.refresh_expires_in ?? data.expires_in);
    this.scheduleRefresh(Math.min(data.expires_in, data.refresh_expires_in ?? data.expires_in));
    KeycloakTokenProvider.logToken(body.grant_type, this.accessToken);

    return this.accessToken;
  }

  private static logToken(context: string, token: string) {
    try {
      const payload = decodeJwtPayload<{ jti: string; exp: string; iat: string }>(token);
      KeycloakTokenProvider.logger.debug(
        `[${context}] jti=${payload.jti} exp=${payload.exp} iat=${payload.iat}`
      );
    } catch {
      KeycloakTokenProvider.logger.debug(`[${context}] token=...${token.slice(-12)}`);
    }
  }

  private static credentialsKey(credentials: Credentials) {
    return credentials.grantType === GRANT_TYPE_CLIENT_CREDENTIALS
      ? [
          GRANT_TYPE_CLIENT_CREDENTIALS,
          KeycloakTokenProvider.hashSecret(credentials.clientSecret),
          credentials.scope ?? "",
        ]
      : [
          credentials.username,
          KeycloakTokenProvider.hashSecret(credentials.password),
          credentials.getTotp ? "interactive-totp" : "",
        ];
  }

  private static hashSecret(secret: string) {
    return createHash("sha256").update(secret).digest("hex");
  }
}
