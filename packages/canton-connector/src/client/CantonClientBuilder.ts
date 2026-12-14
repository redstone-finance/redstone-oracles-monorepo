import { ChainTypeEnum, MultiExecutor, RedstoneCommon } from "@redstone-finance/utils";
import { chainIdToNetwork, networkToChainId } from "../CantonNetwork";
import {
  API_TYPE_JSON,
  API_TYPE_SCAN,
  API_TYPE_SCAN_PROXY,
  API_TYPE_VALIDATOR,
  CantonApi,
  CantonApiSetup,
  TokenProvider,
} from "./CantonApi";
import { CantonClient, JsonCantonApi } from "./CantonClient";
import { CantonRpcOpNormalizer } from "./CantonRpcOpNormalizer";
import { ScanCantonApi } from "./CantonScanApiClient";
import { CantonTransferService } from "./CantonTransferService";
import { CantonValidatorClient, ValidatorCantonApi } from "./CantonValidatorClient";
import {
  KeycloakAuthInput,
  KeycloakAuthOptions,
  KeycloakTokenProvider,
} from "./keycloak-token-provider";
import { isClientCredentialsParams } from "./KeycloakTokenProviderParams";
import { makeKeycloakAuthParams } from "./make-keycloak-auth-params";

const SINGLE_EXECUTION_TIMEOUT_MS = 20_000;
const ALL_EXECUTIONS_TIMEOUT_MS = 45_000;

export class CantonClientBuilder extends MultiExecutor.ClientBuilder<CantonClient> {
  protected override chainType = ChainTypeEnum.enum.canton;
  protected override telemetryOpNormalizer = new CantonRpcOpNormalizer();
  private tokenProviders: Record<string, TokenProvider | undefined> = {};
  private defaultClientId?: string;
  private walletClientId?: string;
  private shouldBuildTransferService = false;

  withDefaultAuth(opts?: KeycloakAuthInput) {
    return this.chainId !== networkToChainId("localnet") ? this.withKeycloakAuth(opts) : this;
  }

  withKeycloakAuth(opts?: KeycloakAuthInput) {
    const parsedOpts: KeycloakAuthOptions = makeKeycloakAuthParams(opts);

    const tokenProvider = KeycloakTokenProvider.getInstance(parsedOpts);
    this.tokenProviders[parsedOpts.clientId] = tokenProvider.getToken.bind(tokenProvider);
    this.defaultClientId = parsedOpts.clientId;

    if (isClientCredentialsParams(parsedOpts)) {
      return this;
    }

    if (parsedOpts.walletClientId) {
      const walletParsedOpts = {
        ...parsedOpts,
        getTotp: parsedOpts.walletGetTotp ?? parsedOpts.getTotp,
        clientId: parsedOpts.walletClientId,
        username: parsedOpts.walletUsername ?? parsedOpts.username,
        password: parsedOpts.walletPassword ?? parsedOpts.password,
      };
      const walletTokenProvider = KeycloakTokenProvider.getInstance(walletParsedOpts);
      this.tokenProviders[walletParsedOpts.clientId] =
        walletTokenProvider.getToken.bind(walletTokenProvider);
      this.walletClientId = walletParsedOpts.clientId;
    }

    return this;
  }

  withTransferService() {
    this.shouldBuildTransferService = true;

    return this;
  }

  private splitUrls(urls = this.urls) {
    return RedstoneCommon.splitUrls(urls, (urlString) => CantonApi.parseUrl(urlString));
  }

  protected override getEligibleUrls() {
    return this.splitUrls()[API_TYPE_JSON]?.map((api) => api.urlString) ?? [];
  }

  build() {
    const chainId = this.chainId;

    if (!chainId) {
      throw new Error("chainId is required");
    }

    const apis = this.splitUrls();
    const jsonApis = apis[API_TYPE_JSON];

    if (!jsonApis?.length) {
      throw new Error(`At least one ${API_TYPE_JSON} URL is required`);
    }

    const scanApi = apis[API_TYPE_SCAN]?.at(0);
    const scanApiProxy = apis[API_TYPE_SCAN_PROXY]?.at(0);
    const validatorApi = apis[API_TYPE_VALIDATOR]?.at(0);

    const scanApiClient =
      scanApi && scanApiProxy
        ? new ScanCantonApi(
            scanApiProxy.baseUrl,
            scanApi.baseUrl,
            this.resolveTokenProvider(scanApiProxy)
          )
        : undefined;

    const walletTokenProvider = this.walletClientId
      ? this.tokenProviders[this.walletClientId]
      : this.findTokenProvider();

    return this.makeMultiExecutor(
      (url) => {
        const jsonApi = CantonApi.parseUrl(url); // is eligible

        const transferService =
          this.shouldBuildTransferService && validatorApi && walletTokenProvider
            ? new CantonTransferService({
                ledgerJsonApiUrl: jsonApi.baseUrl,
                validatorApiUrl: validatorApi.baseUrl,
                getLedgerToken: this.findTokenProvider(jsonApi) ?? walletTokenProvider,
                getWalletToken: walletTokenProvider,
              })
            : undefined;

        return new CantonClient(
          new JsonCantonApi(jsonApi.baseUrl, this.resolveTokenProvider(jsonApi)),
          chainIdToNetwork(chainId),
          scanApiClient,
          transferService
        );
      },
      {
        exerciseChoices: MultiExecutor.ExecutionMode.FALLBACK,
        sendAmulet: MultiExecutor.ExecutionMode.FALLBACK,
        describeTransferContext: MultiExecutor.ExecutionMode.FALLBACK,
        dryRunTransfer: MultiExecutor.ExecutionMode.FALLBACK,
        transfer: MultiExecutor.ExecutionMode.FALLBACK,
        getActiveContractsData: MultiExecutor.ExecutionMode.FALLBACK,
        getActiveContractData: MultiExecutor.ExecutionMode.FALLBACK,
        getCreatedContractData: MultiExecutor.ExecutionMode.FALLBACK,
        getMostActiveContractData: MultiExecutor.ExecutionMode.FALLBACK,
        getCreateContractEvents: MultiExecutor.ExecutionMode.FALLBACK,
        getTransactionsForInterface: MultiExecutor.ExecutionMode.FALLBACK,
        getTransactionsForTemplate: MultiExecutor.ExecutionMode.FALLBACK,
        // the following use scan-api:
        getRemainingTraffic: MultiExecutor.ExecutionMode.FALLBACK,
        getTotalConsumedTraffic: MultiExecutor.ExecutionMode.FALLBACK,
        getAmuletBalance: MultiExecutor.ExecutionMode.FALLBACK,
      },
      {
        singleExecutionTimeoutMs: SINGLE_EXECUTION_TIMEOUT_MS,
        allExecutionsTimeoutMs: ALL_EXECUTIONS_TIMEOUT_MS,
        defaultMode: MultiExecutor.ExecutionMode.RACE,
      }
    );
  }

  buildValidatorClient() {
    const apis = this.splitUrls()[API_TYPE_VALIDATOR];
    const validatorApi = apis?.at(0);

    if (!validatorApi) {
      return undefined;
    }

    return new CantonValidatorClient(
      new ValidatorCantonApi(validatorApi.baseUrl, this.resolveTokenProvider(validatorApi))
    );
  }

  private findTokenProvider(api?: CantonApiSetup) {
    const clientId = api?.clientId ?? this.defaultClientId;

    return clientId ? this.tokenProviders[clientId] : undefined;
  }

  private resolveTokenProvider(api: CantonApiSetup) {
    if (!this.defaultClientId) {
      return undefined; // no auth configured (localnet?): requests go out without a token
    }
    const tokenProvider = this.findTokenProvider(api);
    if (tokenProvider) {
      return tokenProvider;
    }

    const configured = Object.keys(this.tokenProviders).join(", ");
    const error = new Error(
      `Keycloak client "${api.clientId}" required by ${api.baseUrl} is not configured (configured: ${configured})`
    );

    return () => Promise.reject(error);
  }
}
