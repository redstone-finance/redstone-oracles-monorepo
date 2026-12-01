import type { TransactionRequest } from "@ethersproject/abstract-provider";
import { hexlify } from "@ethersproject/bytes";
import { recoverAddress, serialize, type UnsignedTransaction } from "@ethersproject/transactions";
import { Wallet as EthersWallet } from "@ethersproject/wallet";
import { signatureImport, signatureNormalize } from "secp256k1";
import { keccak256 } from "./keccak";

const RECOVERY_PARAMS = [0, 1];

export function signTransaction(transaction: TransactionRequest, privateKey: string) {
  return new EthersWallet(privateKey).signTransaction(transaction);
}

export type DerDigestSigner = (digest: Uint8Array) => Promise<Uint8Array>;

export async function signTransactionWithDerSigner(
  transaction: TransactionRequest,
  address: string,
  signDigestDer: DerDigestSigner
) {
  const { from, ...unsigned } = transaction;
  if (from !== undefined && from.toLowerCase() !== address.toLowerCase()) {
    throw new Error(`The transaction is from ${from}, the signer is ${address}`);
  }
  const tx = unsigned as UnsignedTransaction;
  const digest = keccak256(serialize(tx));
  const rs = signatureNormalize(signatureImport(await signDigestDer(digest)));
  const r = hexlify(rs.subarray(0, 32));
  const s = hexlify(rs.subarray(32));

  for (const recoveryParam of RECOVERY_PARAMS) {
    const signature = { r, s, recoveryParam };
    if (recoverAddress(digest, signature).toLowerCase() === address.toLowerCase()) {
      return serialize(tx, signature);
    }
  }

  throw new Error(`The signature does not recover to ${address}`);
}
