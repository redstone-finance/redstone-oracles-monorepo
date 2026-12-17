import { CantonClient } from "../client/CantonClient";
import {
  CapsRoundPointer,
  getCapsRoundNumber,
  ROUND_INTERFACE,
  selectMergeableCapsRounds,
  selectStaleCapsContracts,
} from "../utils/capsule-utils";
import { CapsApiCantonContractAdapter } from "./CapsApiCantonContractAdapter";

const GENESIS_ROUND_NUMBER = 0;

export class CapsRoundCantonContractAdapter extends CapsApiCantonContractAdapter {
  constructor(client: CantonClient, actAs: string, definition: string) {
    super(client, ROUND_INTERFACE, actAs, definition);
  }

  async readStaleRoundIds(
    roundPointer: CapsRoundPointer,
    keptRounds: number,
    keepPeriodMs: number
  ) {
    const rounds = await this.fetchDefinitionContracts();
    const staleRounds = selectStaleCapsContracts(
      rounds.filter((round) => getCapsRoundNumber(round) !== GENESIS_ROUND_NUMBER),
      roundPointer,
      keptRounds,
      keepPeriodMs
    );

    return staleRounds.map(({ contractId }) => contractId);
  }

  async readMergeableRoundIds(roundPointer: CapsRoundPointer, keptRounds: number) {
    const rounds = await this.fetchDefinitionContracts();

    return selectMergeableCapsRounds(rounds, roundPointer, keptRounds).map(
      ({ contractId }) => contractId
    );
  }
}
