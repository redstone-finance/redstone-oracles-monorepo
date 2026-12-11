import { arrayify, concat, hexlify } from "@ethersproject/bytes";
import { toUtf8String } from "@ethersproject/strings";
import { MLDSA_SIGNATURE_INFO_BS } from "@redstone-finance/signing/mldsa";
import { RedstonePayload } from "../../src";
import { REDSTONE_MARKER_BS, REDSTONE_MARKER_HEX_PURE } from "../../src/common/redstone-constants";
import { MLDSA_REDSTONE_MARKER_HEX, MLDSARedStonePayloadParser } from "../../src/mldsa";
import { MLDSA_SEPOLIA_UPDATE_TX } from "./mldsa-fixtures";

const PAYLOAD = arrayify(MLDSA_SEPOLIA_UPDATE_TX.input);
const SIGNER_COUNT = 3;
const DATA_FEED_ID = "ETH";
const PACKAGE_VALUE = 148333840695n;
const PACKAGE_TIMESTAMP_MS = Date.parse("2026-12-10T07:47:10.000Z");
const UNSIGNED_METADATA = "1796888833322#1.0.0#data-packages-wrapper";
const NO_PUBLIC_KEYS: string[] = [];
const ONLY_FIRST_BYTE_OF_MLDSA_MARKER_HEX_PURE = "010000000000000000";

describe("MLDSARedStonePayloadParser", () => {
  it("parses the data packages of an ML-DSA update sent on Sepolia", () => {
    const { signedDataPackages, unsignedMetadata } = new MLDSARedStonePayloadParser(
      PAYLOAD,
      NO_PUBLIC_KEYS
    ).parse();

    expect(toUtf8String(unsignedMetadata)).toBe(UNSIGNED_METADATA);
    expect(
      signedDataPackages.map(({ dataPackage }) => ({
        timestamp: dataPackage.timestampMilliseconds,
        dataPoints: dataPackage.dataPoints.map((dataPoint) => [
          dataPoint.dataFeedId,
          BigInt(hexlify(dataPoint.value)),
        ]),
      }))
    ).toEqual(
      Array.from({ length: SIGNER_COUNT }, () => ({
        timestamp: PACKAGE_TIMESTAMP_MS,
        dataPoints: [[DATA_FEED_ID, PACKAGE_VALUE]],
      }))
    );
    expect(
      signedDataPackages.map((signedDataPackage) => signedDataPackage.toBytes().length)
    ).toEqual(
      signedDataPackages.map(
        ({ dataPackage }) => dataPackage.toBytes().length + MLDSA_SIGNATURE_INFO_BS
      )
    );
  });

  it("serializes the parsed ML-DSA update sent on Sepolia back to its calldata", () => {
    const { remainderPrefix, signedDataPackages, unsignedMetadata } =
      new MLDSARedStonePayloadParser(PAYLOAD, NO_PUBLIC_KEYS).parse();
    const payload = new RedstonePayload(
      signedDataPackages,
      unsignedMetadata,
      MLDSA_REDSTONE_MARKER_HEX
    );

    expect(hexlify(concat([remainderPrefix, payload.toBytes()]))).toBe(
      MLDSA_SEPOLIA_UPDATE_TX.input
    );
  });

  it("recognizes the ML-DSA marker", () => {
    expect(hasMLDSAMarker(PAYLOAD)).toBe(true);
    expect(hasMLDSAMarker(withMarker(REDSTONE_MARKER_HEX_PURE))).toBe(false);
    expect(hasMLDSAMarker(withMarker(ONLY_FIRST_BYTE_OF_MLDSA_MARKER_HEX_PURE))).toBe(false);
  });

  it("rejects a payload with the secp256k1 marker", () => {
    expect(() =>
      new MLDSARedStonePayloadParser(withMarker(REDSTONE_MARKER_HEX_PURE), NO_PUBLIC_KEYS).parse()
    ).toThrow("Received invalid redstone marker");
  });

  function withMarker(markerHexPure: string) {
    return arrayify(hexlify(PAYLOAD).slice(0, -REDSTONE_MARKER_BS * 2) + markerHexPure);
  }

  function hasMLDSAMarker(payload: Uint8Array) {
    return new MLDSARedStonePayloadParser(payload, NO_PUBLIC_KEYS).hasValidRedStoneMarker();
  }
});
