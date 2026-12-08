import {
  AddressLookupTableAccount,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

export function makeVersionedTransaction(
  message: TransactionMessage,
  addressLookupTableAccounts?: AddressLookupTableAccount[]
) {
  return new VersionedTransaction(
    addressLookupTableAccounts?.length
      ? message.compileToV0Message(addressLookupTableAccounts)
      : message.compileToLegacyMessage()
  );
}
