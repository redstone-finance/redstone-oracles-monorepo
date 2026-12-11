import { concat, hexlify } from "@ethersproject/bytes";
import { keccak256 } from "@redstone-finance/signing";
import {
  ALG_TYPE_MLDSA,
  MLDSA_PUBKEY_HASH_BS,
  MLDSA_SIGNATURE_INFO_BS,
  mldsaPublicKeyFromSeed,
  mldsaSignDigest,
} from "@redstone-finance/signing/mldsa";
import { DataPackage, NumericDataPoint } from "../../src";
import { MLDSASignedDataPackage } from "../../src/mldsa";

const DATA_FEED_ID = "ETH";
const VALUE = 1483;
const TIMESTAMP_MS = 1796888830000;
const SIGNER_SEED = hexlify(keccak256("0x01"));
const OTHER_SIGNER_SEED = hexlify(keccak256("0x02"));
const NO_EXTRA_ENTROPY = false;
const ALG_TYPE_OFFSET = 0;
const OTHER_ALG_TYPE = ALG_TYPE_MLDSA + 1;
const EXTRA_BYTE = "0x00";

describe("MLDSASignedDataPackage", () => {
  const signer = mldsaPublicKeyFromSeed(SIGNER_SEED);
  const otherSigner = mldsaPublicKeyFromSeed(OTHER_SIGNER_SEED);
  let dataPackage: DataPackage;
  let signatureInfo: Uint8Array;
  let sut: MLDSASignedDataPackage;

  beforeEach(() => {
    dataPackage = new DataPackage(
      [new NumericDataPoint({ dataFeedId: DATA_FEED_ID, value: VALUE })],
      TIMESTAMP_MS,
      DATA_FEED_ID
    );
    signatureInfo = concat([
      [ALG_TYPE_MLDSA],
      mldsaSignDigest(SIGNER_SEED, dataPackage.getSignableHash(), NO_EXTRA_ENTROPY),
      signer.pubKeyHash,
    ]);
    sut = new MLDSASignedDataPackage(dataPackage, signatureInfo, [
      otherSigner.publicKey,
      signer.publicKey,
    ]);
  });

  it("serializes the signed bytes followed by the ML-DSA signature info", () => {
    expect(hexlify(sut.toBytes())).toBe(hexlify(concat([dataPackage.toBytes(), signatureInfo])));
    expect(sut.serializeSignatureToHex()).toBe(hexlify(signatureInfo));
  });

  it("returns the public key hash of the key that verifies the signature", () => {
    expect(sut.getSignerAddress()).toBe(signer.pubKeyHash);
  });

  it("rejects a public key hash of none of the public keys", () => {
    sut = new MLDSASignedDataPackage(dataPackage, signatureInfo, [otherSigner.publicKey]);

    expect(() => sut.getSignerAddress()).toThrow(
      `Unknown ML-DSA public key hash: ${signer.pubKeyHash}`
    );
  });

  it("signs the data package with the key generated from the seed", () => {
    sut = MLDSASignedDataPackage.sign(dataPackage, SIGNER_SEED);

    expect(sut.getSignerAddress()).toBe(signer.pubKeyHash);
    expect(sut.serializeSignatureToBytes().length).toBe(MLDSA_SIGNATURE_INFO_BS);
  });

  it("rejects signature info of another algorithm type", () => {
    signatureInfo[ALG_TYPE_OFFSET] = OTHER_ALG_TYPE;

    expect(() => sut.getSignerAddress()).toThrow(
      `Unsupported signature algorithm type: ${OTHER_ALG_TYPE}`
    );
  });

  it("rejects signature info with an extra byte before the public key hash", () => {
    sut = new MLDSASignedDataPackage(
      dataPackage,
      concat([
        signatureInfo.subarray(0, -MLDSA_PUBKEY_HASH_BS),
        EXTRA_BYTE,
        signatureInfo.subarray(-MLDSA_PUBKEY_HASH_BS),
      ]),
      [signer.publicKey]
    );

    expect(() => sut.getSignerAddress()).toThrow(
      `ML-DSA signature info must be ${MLDSA_SIGNATURE_INFO_BS} bytes long but is ${MLDSA_SIGNATURE_INFO_BS + 1}`
    );
  });
});
