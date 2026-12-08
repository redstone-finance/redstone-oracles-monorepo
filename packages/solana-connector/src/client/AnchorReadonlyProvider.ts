import { Provider, utils } from "@coral-xyz/anchor";
import { RedstoneCommon } from "@redstone-finance/utils";
import {
  Commitment,
  Connection,
  PublicKey,
  Signer,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { SolanaClient } from "./SolanaClient";
import { getRecentBlockhash } from "./get-recent-blockhash";
import { makeVersionedTransaction } from "./make-versioned-transaction";

export class AnchorReadonlyProvider implements Provider {
  readonly connection: Connection;

  constructor(
    private readonly client: SolanaClient,
    readonly publicKey?: PublicKey
  ) {
    this.connection = client.connection;
  }

  async simulate(
    tx: Transaction | VersionedTransaction,
    _signers?: Signer[],
    commitment?: Commitment,
    _includeAccounts?: boolean | PublicKey[]
  ): Promise<utils.rpc.SuccessfulTxSimulationResponse> {
    const versionedTransaction = await this.getVersionedTransaction(tx);
    const options = {
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment,
    };
    const result = await this.connection.simulateTransaction(versionedTransaction, options);

    if (result.value.err) {
      throw new Error(`Simulation failed: ${RedstoneCommon.stringifyError(result.value.err)}`);
    }

    return result.value;
  }

  async getVersionedTransaction(tx: Transaction | VersionedTransaction) {
    if ("version" in tx) {
      return tx;
    }

    tx.recentBlockhash = await getRecentBlockhash(this.client, "getVersionedTransaction");
    tx.feePayer = await this.findSomeAccountWithSol();
    const instructions = TransactionMessage.decompile(tx.compileMessage()).instructions;

    const message = new TransactionMessage({
      payerKey: tx.feePayer,
      recentBlockhash: tx.recentBlockhash,
      instructions,
    });

    return makeVersionedTransaction(message);
  }

  async findSomeAccountWithSol() {
    if (this.publicKey) {
      return this.publicKey;
    }

    const account = await this.connection.getSlotLeader();

    return new PublicKey(account);
  }
}
