import {
  arrayify,
  BytesLike,
  concat,
  hexDataSlice,
  hexlify,
  isBytesLike,
} from "@ethersproject/bytes";
import { shake128, shake256 } from "@noble/hashes/sha3";
import { ml_dsa44 } from "@noble/post-quantum/ml-dsa.js";
import { keccak256 } from "../keccak";

export const ALG_TYPE_MLDSA = 0x01;
export const MLDSA_ALG_TYPE_BS = 1;
export const MLDSA_SIGNATURE_BS = 2420;
export const MLDSA_PUBKEY_HASH_BS = 20;
export const MLDSA_SIGNATURE_INFO_BS =
  MLDSA_ALG_TYPE_BS + MLDSA_SIGNATURE_BS + MLDSA_PUBKEY_HASH_BS;
const N = 256;
const Q = 8380417;
const D = 13;
const K = 4;
const L = 4;
const ROOT_OF_UNITY = 1753;
const ZETA_INDEX_BITS = 8;
const RHO_BS = 32;
const PUBLIC_KEY_BS = 1312;
const T1_COEFF_BITS = 10;
const T1_POLY_BS = (N * T1_COEFF_BITS) / 8;
const TR_BS = 64;
const SAMPLE_BS = 3;
const SAMPLE_MASK = 0x7fffff;
const SAMPLE_BLOCK_BS = 168;
const BYTE_BITS = 8;
const COEFF_BS = 4;
const COEFFS_PER_WORD = 8;
const WORD_BS = 32;
const POLY_WORDS = N / COEFFS_PER_WORD;
const POLY_BS = WORD_BS + POLY_WORDS * WORD_BS;
const TR_OFFSET = (K * L + K) * POLY_BS;
const EXPANDED_PUBKEY_BS = TR_OFFSET + WORD_BS + TR_BS;
const PUBKEY_HASH_OFFSET = 12;
const DIGEST_BS = 32;
const MALFORMED_SEED_ERROR = "ML-DSA seed must be a byte array or an even-length hex string";
const HEX_PREFIX = "0x";

export function mldsaPublicKeyFromSeed(seed: BytesLike) {
  const { publicKey } = ml_dsa44.keygen(mldsaSeedBytes(seed));
  const expandedPubKey = expandPublicKey(publicKey);

  return {
    publicKey: hexlify(publicKey),
    expandedPubKey: hexlify(expandedPubKey),
    pubKeyHash: expandedPublicKeyHash(expandedPubKey),
  };
}

export function mldsaPublicKeyHash(publicKey: BytesLike) {
  const publicKeyBytes = arrayify(publicKey);
  if (publicKeyBytes.length !== PUBLIC_KEY_BS) {
    throw new Error(
      `ML-DSA public key must be ${PUBLIC_KEY_BS} bytes long but is ${publicKeyBytes.length}`
    );
  }

  return expandedPublicKeyHash(expandPublicKey(publicKeyBytes));
}

export function mldsaSignDigest(seed: BytesLike, digest: BytesLike, extraEntropy?: false) {
  const digestBytes = arrayify(digest);
  if (digestBytes.length !== DIGEST_BS) {
    throw new Error(`ML-DSA digest must be ${DIGEST_BS} bytes long but is ${digestBytes.length}`);
  }
  const { secretKey } = ml_dsa44.keygen(mldsaSeedBytes(seed));

  return hexlify(ml_dsa44.sign(digestBytes, secretKey, { extraEntropy }));
}

export function mldsaVerifyDigest(publicKey: BytesLike, digest: BytesLike, signature: BytesLike) {
  const publicKeyBytes = arrayify(publicKey);
  const digestBytes = arrayify(digest);
  const signatureBytes = arrayify(signature);
  if (
    publicKeyBytes.length !== PUBLIC_KEY_BS ||
    digestBytes.length !== DIGEST_BS ||
    signatureBytes.length !== MLDSA_SIGNATURE_BS
  ) {
    return false;
  }

  return ml_dsa44.verify(signatureBytes, digestBytes, publicKeyBytes);
}

export function mldsaSeedBytes(seed: BytesLike) {
  const prefixedSeed =
    typeof seed === "string" && !seed.startsWith(HEX_PREFIX) ? `${HEX_PREFIX}${seed}` : seed;
  if (!isBytesLike(prefixedSeed)) {
    throw new Error(MALFORMED_SEED_ERROR);
  }

  return arrayify(prefixedSeed);
}

function expandedPublicKeyHash(expandedPubKey: Uint8Array) {
  return hexDataSlice(keccak256(concat([[ALG_TYPE_MLDSA], expandedPubKey])), PUBKEY_HASH_OFFSET);
}

function expandPublicKey(publicKey: Uint8Array) {
  const rho = publicKey.slice(0, RHO_BS);
  const aHat = Array.from({ length: K * L }, (_, index) => {
    const xof = shake128.create().update(Uint8Array.of(...rho, index % L, Math.floor(index / L)));

    return rejectionSampleNttPoly(() => xof.xof(SAMPLE_BLOCK_BS));
  });
  const zetas = nttZetas();
  const t1Hat = Array.from({ length: K }, (_, row) => {
    const t1Offset = RHO_BS + row * T1_POLY_BS;
    const t1 = unpackCoeffs(publicKey.slice(t1Offset, t1Offset + T1_POLY_BS), T1_COEFF_BITS);

    return ntt(
      t1.map((coeff) => coeff << D),
      zetas
    );
  });
  const expandedPubKey = new Uint8Array(EXPANDED_PUBKEY_BS);
  const view = new DataView(expandedPubKey.buffer);
  [...aHat, ...t1Hat].forEach((poly, polyIndex) => packPoly(view, polyIndex * POLY_BS, poly));
  view.setUint32(TR_OFFSET + WORD_BS - COEFF_BS, TR_BS);
  expandedPubKey.set(shake256(publicKey, { dkLen: TR_BS }), TR_OFFSET + WORD_BS);

  return expandedPubKey;
}

function rejectionSampleNttPoly(nextBlock: () => Uint8Array) {
  const coeffs: number[] = [];
  while (coeffs.length < N) {
    const block = nextBlock();
    for (let offset = 0; coeffs.length < N && offset < block.length; offset += SAMPLE_BS) {
      const coeff =
        (block[offset] | (block[offset + 1] << 8) | (block[offset + 2] << 16)) & SAMPLE_MASK;
      if (coeff < Q) {
        coeffs.push(coeff);
      }
    }
  }

  return coeffs;
}

function unpackCoeffs(bytes: Uint8Array, coeffBits: number) {
  const coeffMask = (1 << coeffBits) - 1;
  const coeffs: number[] = [];
  let buffer = 0;
  let bufferBits = 0;
  for (const byte of bytes) {
    buffer |= byte << bufferBits;
    bufferBits += BYTE_BITS;
    while (bufferBits >= coeffBits) {
      coeffs.push(buffer & coeffMask);
      buffer >>= coeffBits;
      bufferBits -= coeffBits;
    }
  }

  return coeffs;
}

function nttZetas() {
  const zetas = new Array<number>(N);
  let power = 1;
  for (let exponent = 0; exponent < N; exponent++) {
    zetas[reverseBits(exponent)] = power;
    power = (power * ROOT_OF_UNITY) % Q;
  }

  return zetas;
}

function reverseBits(value: number) {
  let reversed = 0;
  for (let bit = 0; bit < ZETA_INDEX_BITS; bit++) {
    reversed |= ((value >> bit) & 1) << (ZETA_INDEX_BITS - 1 - bit);
  }

  return reversed;
}

function ntt(coeffs: number[], zetas: number[]) {
  const result = [...coeffs];
  let zetaIndex = 0;
  for (let length = N / 2; length > 0; length >>= 1) {
    for (let start = 0; start < N; start += 2 * length) {
      const zeta = zetas[++zetaIndex];
      for (let j = start; j < start + length; j++) {
        const product = (zeta * result[j + length]) % Q;
        result[j + length] = (result[j] - product + Q) % Q;
        result[j] = (result[j] + product) % Q;
      }
    }
  }

  return result;
}

function packPoly(view: DataView, offset: number, coeffs: number[]) {
  view.setUint32(offset + WORD_BS - COEFF_BS, POLY_WORDS);
  coeffs.forEach((coeff, index) => {
    const wordEnd = offset + WORD_BS + (Math.floor(index / COEFFS_PER_WORD) + 1) * WORD_BS;
    view.setUint32(wordEnd - COEFF_BS * ((index % COEFFS_PER_WORD) + 1), coeff);
  });
}
