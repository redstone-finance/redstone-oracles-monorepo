import { combineIntoId } from "../utils/utils";
import { CapsRoundArchiverCantonContractAdapter } from "./CapsRoundArchiverCantonContractAdapter";

export const ROUND_MERGER_PACKAGE_ID = "#caps-round-merger";
export const MERGE_CHOICE = "RoundMerger_Merge";
export const ROUND_MERGER_TEMPLATE = "Caps.RoundMerger:RoundMerger";

export class CapsRoundMergerCantonContractAdapter extends CapsRoundArchiverCantonContractAdapter {
  protected override makeRetireChoice(contractId: string, latest: string, rounds: string[]) {
    return { choice: MERGE_CHOICE, contractId, argument: { latest, rounds } };
  }

  protected override getInterfaceId() {
    return combineIntoId(this.interfaceId, ROUND_MERGER_TEMPLATE);
  }
}
