import { RedstoneCommon } from "@redstone-finance/utils";
import { CantonClient } from "../client/CantonClient";
import { CantonTrafficMeter } from "../tx/CantonTrafficMeter";
import { CantonContractAdapterConfig } from "./CantonContractAdapterConfig";
import { CapsCapsuleArchiverCantonContractAdapter } from "./CapsCapsuleArchiverCantonContractAdapter";
import { CapsOracleCantonContractAdapter } from "./CapsOracleCantonContractAdapter";
import { CapsRewardsCantonContractAdapter } from "./CapsRewardsCantonContractAdapter";
import { CapsRoundArchiverCantonContractAdapter } from "./CapsRoundArchiverCantonContractAdapter";
import {
  CapsRoundMergerCantonContractAdapter,
  ROUND_MERGER_PACKAGE_ID,
} from "./CapsRoundMergerCantonContractAdapter";
import { PricesCantonContractAdapter } from "./PricesCantonContractAdapter";

export function makeCantonContractAdapter(
  client: CantonClient,
  config: CantonContractAdapterConfig,
  packageId = client.getDefs().interfaceId
) {
  return packageId === client.getDefs().capsOracleId
    ? <PricesCantonContractAdapter>(
        new CapsOracleCantonContractAdapter(client, config, (trafficMeter) =>
          makePlugins(client, config, trafficMeter)
        )
      )
    : new PricesCantonContractAdapter(client, config, packageId);
}

export function makeCapsRoundArchiver(
  client: CantonClient,
  operatorPartyId: string,
  intervalMs: number,
  definition: string
) {
  return client.getDefs().capsRoundArchiverId === ROUND_MERGER_PACKAGE_ID
    ? new CapsRoundMergerCantonContractAdapter(client, operatorPartyId, intervalMs, definition)
    : new CapsRoundArchiverCantonContractAdapter(client, operatorPartyId, intervalMs, definition);
}

function makePlugins(
  client: CantonClient,
  {
    updaterPartyId,
    adapterId,
    capsRoundArchiveIntervalMs,
    capsCapsuleArchiveIntervalMs,
    capsRewardsIntervalMs,
  }: Pick<
    CantonContractAdapterConfig,
    | "updaterPartyId"
    | "adapterId"
    | "capsRoundArchiveIntervalMs"
    | "capsCapsuleArchiveIntervalMs"
    | "capsRewardsIntervalMs"
  >,
  trafficMeter: CantonTrafficMeter
) {
  return [
    RedstoneCommon.isDefined(capsRoundArchiveIntervalMs)
      ? makeCapsRoundArchiver(client, updaterPartyId, capsRoundArchiveIntervalMs, adapterId)
      : undefined,
    RedstoneCommon.isDefined(capsCapsuleArchiveIntervalMs)
      ? new CapsCapsuleArchiverCantonContractAdapter(
          client,
          updaterPartyId,
          capsCapsuleArchiveIntervalMs,
          adapterId
        )
      : undefined,
    RedstoneCommon.isDefined(capsRewardsIntervalMs)
      ? new CapsRewardsCantonContractAdapter(
          client,
          updaterPartyId,
          capsRewardsIntervalMs,
          trafficMeter
        )
      : undefined,
  ].filter(RedstoneCommon.isDefined);
}
