import { sampleRun } from "@redstone-finance/multichain-kit";
import { ContractParamsProvider, getSignersForDataServiceId } from "@redstone-finance/sdk";
import { RedstoneCommon } from "@redstone-finance/utils";
import {
  CANTON_CONTRACT_ADAPTER_DEFAULT_CONFIG,
  CantonBlockchainService,
  makeCantonContractAdapter,
  readAdditionalPillViewers,
  readPrivateKey,
  readUseConstTrafficMeter,
} from "../src";
import { makeDefaultClient, makePartyId } from "./utils";

const VIEWER_PARTY_NAME = `RedStoneOracleViewer`;
const UPDATER_PARTY_NAME = `RedStoneOracleUpdater`;
const ADAPTER_ID =
  "0059757da9500a395d4e64a56e2c3a66c405a460ed5fdcb9a53c6b167bd8567f0dca12122046d3937bb8879060082652634f438de117c3babb76959b905dea9c300660b20f";

async function main() {
  const client = makeDefaultClient();

  try {
    console.log(await client.getRemainingTraffic());
  } catch (error) {
    console.error(RedstoneCommon.stringifyError(error));
  }

  const SUFFIX_24_7 = "---24_7";
  const dataPackagesIds =
    client.network === "mainnet"
      ? [
          "XYZ100---PERP",
          ...["AAPL", "TSLA", "NVDA", "GOOGL"].map((feed) => `${feed}${SUFFIX_24_7}`),
        ]
      : ["ETH", "BTC", "CC"];

  const viewerPartyId = makePartyId(VIEWER_PARTY_NAME);
  const adapter = makeCantonContractAdapter(
    client,
    {
      ...CANTON_CONTRACT_ADAPTER_DEFAULT_CONFIG,
      viewerPartyId,
      updaterPartyId: makePartyId(UPDATER_PARTY_NAME),
      adapterId: ADAPTER_ID,
      additionalPillViewers: readAdditionalPillViewers(),
      totalFeedCount: dataPackagesIds.length,
      useConstTrafficMeter: readUseConstTrafficMeter(),
      privateKey: readPrivateKey(),
    },
    client.getDefs().capsOracleId
  );
  const service = new CantonBlockchainService(client);
  const authenticatedGateways = RedstoneCommon.getRequiredAuthenticatedGatewaysFromEnv();

  const paramsProvider = new ContractParamsProvider({
    dataPackagesIds,
    dataServiceId: "redstone-primary-prod",
    uniqueSignersCount: 3,
    authorizedSigners: getSignersForDataServiceId("redstone-primary-prod"),
    authenticatedGateways,
  });

  await sampleRun(paramsProvider, adapter, service);
}

void main();
