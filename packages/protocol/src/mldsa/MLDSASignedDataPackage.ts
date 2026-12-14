import { BytesLike, concat, hexlify } from "@ethersproject/bytes";
import type { Signature } from "@redstone-finance/signing";
import {
  ALG_TYPE_MLDSA,
  MLDSA_ALG_TYPE_BS,
  MLDSA_PUBKEY_HASH_BS,
  MLDSA_SIGNATURE_BS,
  MLDSA_SIGNATURE_INFO_BS,
  mldsaPublicKeyFromSeed,
  mldsaPublicKeyHash,
  mldsaSignDigest,
  mldsaVerifyDigest,
} from "@redstone-finance/signing/mldsa";
import { DataPackage, SignedDataPackage } from "../data-package/DataPackage";

export class MLDSASignedDataPackage extends SignedDataPackage {
  constructor(
    dataPackage: DataPackage,
    private readonly signatureInfo: Uint8Array,
    private readonly publicKeys: string[]
  ) {
    super(dataPackage, <Signature>{});
  }

  override serializeSignatureToBytes() {
    return this.signatureInfo;
  }

  override serializeSignatureToHex() {
    return hexlify(this.signatureInfo);
  }

  override recoverSignerAddress() {
    if (this.signatureInfo.length !== MLDSA_SIGNATURE_INFO_BS) {
      throw new Error(
        `ML-DSA signature info must be ${MLDSA_SIGNATURE_INFO_BS} bytes long but is ${this.signatureInfo.length}`
      );
    }
    const algType = this.signatureInfo[0];
    if (algType !== ALG_TYPE_MLDSA) {
      throw new Error(`Unsupported signature algorithm type: ${algType}`);
    }
    const pubKeyHash = hexlify(this.signatureInfo.subarray(-MLDSA_PUBKEY_HASH_BS));
    const publicKey = this.publicKeys.find(
      (candidate) => mldsaPublicKeyHash(candidate) === pubKeyHash
    );
    if (!publicKey) {
      throw new Error(`Unknown ML-DSA public key hash: ${pubKeyHash}`);
    }
    const signature = this.signatureInfo.subarray(
      MLDSA_ALG_TYPE_BS,
      MLDSA_ALG_TYPE_BS + MLDSA_SIGNATURE_BS
    );
    if (!mldsaVerifyDigest(publicKey, this.dataPackage.getSignableHash(), signature)) {
      throw new Error(`Invalid ML-DSA signature of ${pubKeyHash}`);
    }

    return pubKeyHash;
  }

  static sign(dataPackage: DataPackage, seed: BytesLike, extraEntropy?: false) {
    const { publicKey, pubKeyHash } = mldsaPublicKeyFromSeed(seed);
    const signature = mldsaSignDigest(seed, dataPackage.getSignableHash(), extraEntropy);

    return new MLDSASignedDataPackage(
      dataPackage,
      concat([[ALG_TYPE_MLDSA], signature, pubKeyHash]),
      [publicKey]
    );
  }
}
