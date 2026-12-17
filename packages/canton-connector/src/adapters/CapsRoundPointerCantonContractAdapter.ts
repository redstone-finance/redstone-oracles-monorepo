import { CantonClient } from "../client/CantonClient";
import {
  CapsRoundPointerArgument,
  getCapsRoundNumber,
  getCreatedAtMs,
  ROUND_POINTER_INTERFACE,
} from "../utils/capsule-utils";
import { CapsApiCantonContractAdapter } from "./CapsApiCantonContractAdapter";

export class CapsRoundPointerCantonContractAdapter extends CapsApiCantonContractAdapter {
  constructor(client: CantonClient, actAs: string, definition: string) {
    super(client, ROUND_POINTER_INTERFACE, actAs, definition);
  }

  async readRoundPointer() {
    const pointers = await this.fetchDefinitionContracts<CapsRoundPointerArgument>();
    if (pointers.length !== 1) {
      throw new Error(`Expected one round pointer, found ${pointers.length}`);
    }

    const [pointer] = pointers;

    return {
      round: pointer.createArgument.round,
      roundNumber: getCapsRoundNumber(pointer),
      createdAtMs: getCreatedAtMs(pointer),
    };
  }
}
