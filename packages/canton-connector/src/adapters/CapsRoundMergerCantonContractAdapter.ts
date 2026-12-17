import { RedstoneCommon } from "@redstone-finance/utils";
import { combineIntoId } from "../utils/utils";
import { CapsRoundArchiverCantonContractAdapter } from "./CapsRoundArchiverCantonContractAdapter";

export const ROUND_MERGER_PACKAGE_ID = "#caps-round-merger";
export const MERGE_CHOICE = "RoundMerger_Merge";
export const ROUND_MERGER_TEMPLATE = "Caps.RoundMerger:RoundMerger";

export class CapsRoundMergerCantonContractAdapter extends CapsRoundArchiverCantonContractAdapter {
  protected override async execute() {
    const [{ contractId, createArgument }, roundPointer] = await Promise.all([
      this.fetchPluginContract(),
      this.roundPointerAdapter.readRoundPointer(),
    ]);
    const mergeableRoundIds = await this.roundAdapter.readMergeableRoundIds(
      roundPointer,
      Number(createArgument.keptRounds)
    );

    if (mergeableRoundIds.length === 0) {
      return undefined;
    }

    const { metadata } = await this.exerciseChoices(
      this.operatorPartyId,
      [
        {
          choice: MERGE_CHOICE,
          contractId,
          argument: { latest: roundPointer.round, rounds: mergeableRoundIds },
        },
      ],
      this.getInterfaceId()
    );

    this.logger.log(`Merged ${RedstoneCommon.getNS(mergeableRoundIds.length, "round")}`);

    return metadata.paidTrafficCost;
  }

  protected override getInterfaceId() {
    return combineIntoId(this.interfaceId, ROUND_MERGER_TEMPLATE);
  }
}
