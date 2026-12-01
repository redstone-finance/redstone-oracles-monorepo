import { arrayify, hexlify, hexZeroPad } from "@ethersproject/bytes";
import { ecdsaSign, signatureExport } from "secp256k1";
import {
  addressFromPrivateKey,
  parseSignedTransaction,
  signTransaction,
  signTransactionWithDerSigner,
} from "../src";

const PRIVATE_KEY_FOR_TESTS = "0x1111111111111111111111111111111111111111111111111111111111111111";

describe("signTransaction", () => {
  const transaction = {
    to: "0x2222222222222222222222222222222222222222",
    data: "0xabcdef",
    chainId: 1,
    nonce: 7,
    gasLimit: 21_000,
    maxFeePerGas: 1_000_000_000,
    maxPriorityFeePerGas: 100_000_000,
    type: 2,
  };

  test("Should sign a transaction recoverable to the private key address", async () => {
    const serialized = await signTransaction(transaction, PRIVATE_KEY_FOR_TESTS);
    const parsed = parseSignedTransaction(serialized);

    expect(parsed.from).toBe(addressFromPrivateKey(PRIVATE_KEY_FOR_TESTS));
    expect(parsed.to).toBe(transaction.to);
    expect(parsed.nonce).toBe(transaction.nonce);
    expect(parsed.chainId).toBe(transaction.chainId);
  });
});

describe("signTransactionWithDerSigner", () => {
  const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const address = addressFromPrivateKey(PRIVATE_KEY_FOR_TESTS);
  const transaction = {
    to: "0x2222222222222222222222222222222222222222",
    data: "0x8456cb59",
    chainId: 1,
    nonce: 7,
    gasLimit: 60_000n,
    maxFeePerGas: 30_000_000_000n,
    maxPriorityFeePerGas: 2_000_000_000n,
    type: 2,
  };

  const derSigner =
    (privateKey: string, highS = false) =>
    (digest: Uint8Array) => {
      const rs = ecdsaSign(digest, arrayify(privateKey)).signature;
      if (highS) {
        const s = SECP256K1_N - BigInt(hexlify(rs.subarray(32)));
        rs.set(arrayify(hexZeroPad(`0x${s.toString(16)}`, 32)), 32);
      }

      return Promise.resolve(signatureExport(rs));
    };

  test.each([false, true])("Should sign as the key itself would (high s: %s)", async (highS) => {
    const signed = await signTransactionWithDerSigner(
      { ...transaction, from: address },
      address,
      derSigner(PRIVATE_KEY_FOR_TESTS, highS)
    );

    expect(signed).toBe(await signTransaction(transaction, PRIVATE_KEY_FOR_TESTS));
  });

  test("Should refuse a transaction from another address", async () => {
    await expect(
      signTransactionWithDerSigner(
        { ...transaction, from: "0x2222222222222222222222222222222222222222" },
        address,
        derSigner(PRIVATE_KEY_FOR_TESTS)
      )
    ).rejects.toThrow("the signer is");
  });

  test("Should refuse a signature by another key", async () => {
    await expect(
      signTransactionWithDerSigner(transaction, address, derSigner(`0x${"22".repeat(32)}`))
    ).rejects.toThrow("does not recover");
  });
});
