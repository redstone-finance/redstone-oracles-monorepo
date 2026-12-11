import { hexConcat, hexDataSlice, hexlify } from "@ethersproject/bytes";
import { MLDSA_SIGNATURE_INFO_BS } from "@redstone-finance/signing/mldsa";
import { REDSTONE_MARKER_HEX } from "../common/redstone-constants";
import { DataPackage } from "../data-package/DataPackage";
import { RedstonePayloadParser } from "../redstone-payload/RedstonePayloadParser";
import { MLDSASignedDataPackage } from "./MLDSASignedDataPackage";

export const MLDSA_MARKER_FIRST_BYTE = 0x01;
export const MLDSA_REDSTONE_MARKER_HEX = hexConcat([
  hexlify(MLDSA_MARKER_FIRST_BYTE),
  hexDataSlice(REDSTONE_MARKER_HEX, 1),
]);

export class MLDSARedStonePayloadParser extends RedstonePayloadParser {
  constructor(
    payload: Uint8Array,
    private readonly publicKeys: string[]
  ) {
    super(payload, MLDSA_REDSTONE_MARKER_HEX, MLDSA_SIGNATURE_INFO_BS);
  }

  protected override createSignedDataPackage(dataPackage: DataPackage, signatureInfo: Uint8Array) {
    return new MLDSASignedDataPackage(dataPackage, signatureInfo, this.publicKeys);
  }
}
