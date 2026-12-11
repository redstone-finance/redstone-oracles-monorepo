import { arrayify, hexConcat, hexDataSlice, hexlify } from "@ethersproject/bytes";
import { keccak256 } from "../../src";
import {
  mldsaPublicKeyFromSeed,
  mldsaPublicKeyHash,
  mldsaSeedBytes,
  mldsaSignDigest,
  mldsaVerifyDigest,
} from "../../src/mldsa/mldsa-signer";

const SIGNER_SEED = hexlify(keccak256("0x01"));
const HEX_PREFIX_LENGTH = 2;
const SIGNER_SEED_WITHOUT_PREFIX = SIGNER_SEED.slice(HEX_PREFIX_LENGTH);
const OTHER_SIGNER_SEED = hexlify(keccak256("0x02"));
const DIGEST = hexlify(keccak256("0x03"));
const OTHER_DIGEST = hexlify(keccak256("0x04"));
const EXTRA_BYTE = "0x00";
const TRUNCATED_DIGEST = hexDataSlice(DIGEST, 1);
const EXTENDED_DIGEST = hexConcat([DIGEST, EXTRA_BYTE]);
const EXTENDED_DIGEST_CASE = "an extended digest";
const TRUNCATED_PUBLIC_KEY_CASE = "a truncated public key";
const ALL_BITS_OF_BYTE = 0xff;
const MALFORMED_SEED = `${SIGNER_SEED}0`;
const MALFORMED_SEED_ERROR = "ML-DSA seed must be a byte array or an even-length hex string";
const NO_EXTRA_ENTROPY = false;

describe("mldsaVerifyDigest", () => {
  let publicKey: string;
  let otherPublicKey: string;
  let signature: string;

  const REJECTED_CASES: [string, () => [string, string, string]][] = [
    ["another digest", () => [publicKey, OTHER_DIGEST, signature]],
    [EXTENDED_DIGEST_CASE, () => [publicKey, EXTENDED_DIGEST, signature]],
    ["another signer's public key", () => [otherPublicKey, DIGEST, signature]],
    [
      "a signature with a flipped byte",
      () => [
        publicKey,
        DIGEST,
        hexConcat([[arrayify(signature)[0] ^ ALL_BITS_OF_BYTE], hexDataSlice(signature, 1)]),
      ],
    ],
    ["a truncated signature", () => [publicKey, DIGEST, hexDataSlice(signature, 1)]],
    [TRUNCATED_PUBLIC_KEY_CASE, () => [hexDataSlice(publicKey, 1), DIGEST, signature]],
  ];

  beforeAll(() => {
    ({ publicKey } = mldsaPublicKeyFromSeed(SIGNER_SEED));
    ({ publicKey: otherPublicKey } = mldsaPublicKeyFromSeed(OTHER_SIGNER_SEED));
    signature = mldsaSignDigest(SIGNER_SEED, DIGEST, NO_EXTRA_ENTROPY);
  });

  test("Should accept the signer's signature of the digest", () => {
    expect(mldsaVerifyDigest(publicKey, DIGEST, signature)).toBe(true);
  });

  test.each(REJECTED_CASES)("Should reject %s", (_, args) => {
    expect(mldsaVerifyDigest(...args())).toBe(false);
  });
});

describe("mldsaPublicKeyHash", () => {
  const { publicKey, pubKeyHash } = mldsaPublicKeyFromSeed(SIGNER_SEED);
  const REJECTED_PUBLIC_KEYS: [string, string, string][] = [
    [
      TRUNCATED_PUBLIC_KEY_CASE,
      hexDataSlice(publicKey, 1),
      "ML-DSA public key must be 1312 bytes long but is 1311",
    ],
    [
      "an extended public key",
      hexConcat([publicKey, EXTRA_BYTE]),
      "ML-DSA public key must be 1312 bytes long but is 1313",
    ],
  ];

  test("Should give the public key hash of the key generated from the seed", () => {
    expect(mldsaPublicKeyHash(publicKey)).toBe(pubKeyHash);
  });

  test.each(REJECTED_PUBLIC_KEYS)("Should reject %s", (_, rejectedPublicKey, message) => {
    expect(() => mldsaPublicKeyHash(rejectedPublicKey)).toThrow(message);
  });
});

describe("mldsaSignDigest", () => {
  const REJECTED_DIGESTS: [string, string, string][] = [
    ["a truncated digest", TRUNCATED_DIGEST, "ML-DSA digest must be 32 bytes long but is 31"],
    [EXTENDED_DIGEST_CASE, EXTENDED_DIGEST, "ML-DSA digest must be 32 bytes long but is 33"],
  ];

  test.each(REJECTED_DIGESTS)("Should reject %s", (_, digest, message) => {
    expect(() => mldsaSignDigest(SIGNER_SEED, digest)).toThrow(message);
  });

  test("Should sign deterministically without extra entropy", () => {
    expect(mldsaSignDigest(SIGNER_SEED, DIGEST, NO_EXTRA_ENTROPY)).toBe(
      mldsaSignDigest(SIGNER_SEED, DIGEST, NO_EXTRA_ENTROPY)
    );
  });
});

describe("ML-DSA seed", () => {
  const SEED_CONSUMERS: [string, (seed: string) => unknown][] = [
    ["mldsaPublicKeyFromSeed", (seed) => mldsaPublicKeyFromSeed(seed)],
    ["mldsaSignDigest", (seed) => mldsaSignDigest(seed, DIGEST)],
  ];

  test.each(SEED_CONSUMERS)("%s should reject a malformed seed without its value", (_, consume) => {
    expect(() => consume(MALFORMED_SEED)).toThrow(new Error(MALFORMED_SEED_ERROR));
  });

  test("Should read a hex seed without the 0x prefix", () => {
    expect(mldsaSeedBytes(SIGNER_SEED_WITHOUT_PREFIX)).toEqual(mldsaSeedBytes(SIGNER_SEED));
  });
});
