import { ContractUpdateContext } from "@redstone-finance/multichain-kit";
import { loggerFactory, RedstoneCommon } from "@redstone-finance/utils";
import { FeeBumpTransaction, Operation, rpc, Transaction, xdr } from "@stellar/stellar-sdk";
import { StellarClient } from "../client/StellarClient";
import { StellarSigner } from "../stellar/StellarSigner";
import { getLedgerCloseDate } from "../utils";
import { StellarTxDeliveryManConfig } from "./StellarTxDeliveryManConfig";

export type StellarOperationContext = { baseTxHash?: string; pendingTx?: Transaction };
export type StellarContractUpdateContext = ContractUpdateContext & StellarOperationContext;
type StellarOperation = xdr.Operation<Operation.InvokeHostFunction>;

const SLEEP_TIME_MS = 1_000;
const ACCEPTED_STATUSES = ["PENDING", "DUPLICATE"];
const MIN_FEE_BUMP_MULTIPLIER = 10;
const INSUFFICIENT_BALANCE = xdr.TransactionResultCode.txInsufficientBalance().name;

export class StellarTransactionExecutor {
  private readonly logger = loggerFactory("stellar-transaction-executor");

  constructor(
    private readonly signer: StellarSigner,
    private readonly client: StellarClient,
    private readonly config: StellarTxDeliveryManConfig
  ) {
    RedstoneCommon.assert(
      config.gasMultiplier >= MIN_FEE_BUMP_MULTIPLIER,
      `gasMultiplier ${config.gasMultiplier} is below ${MIN_FEE_BUMP_MULTIPLIER}, the minimum fee bump the network accepts`
    );
  }

  async executeOperation(
    operation: StellarOperation,
    context: StellarOperationContext,
    attempt = 0
  ) {
    void this.logNetworkStats();

    const fee = this.computeFee(attempt);
    const waitingHash = await this.bumpOrSend(operation, context, fee);

    this.logger.info(`Waiting for transaction: ${waitingHash}`);
    const confirmedTx = await this.waitForConfirmation(waitingHash);

    const result = {
      hash: waitingHash,
      cost: confirmedTx.cost.toBigInt(),
      baseFee: fee,
    };

    this.logger.log(
      `Transaction successful: ${result.hash}, cost: ${result.cost} stroops, baseFee: ${result.baseFee} stroops`
    );
    void this.logNetworkStats();

    return result;
  }

  async getPublicKey() {
    return await this.signer.publicKey();
  }

  private computeFee(attempt: number) {
    const { gasBase, gasMultiplier, gasLimit } = this.config;

    return Math.ceil(Math.min(gasBase * gasMultiplier ** attempt, gasLimit));
  }

  private async bumpOrSend(
    operation: StellarOperation,
    context: StellarOperationContext,
    fee: number
  ) {
    if (
      context.baseTxHash &&
      context.pendingTx &&
      (await this.sendFeeBump(context.pendingTx, fee))
    ) {
      return context.baseTxHash;
    }

    return await this.sendTransaction(operation, context, fee);
  }

  private async sendTransaction(
    operation: StellarOperation,
    context: StellarOperationContext,
    fee: number
  ) {
    const transaction = await this.client.prepareSignedTransaction(
      operation,
      this.signer,
      fee.toString()
    );
    const response = await this.submit(transaction);

    if (response.status === "TRY_AGAIN_LATER") {
      return context.baseTxHash ?? response.hash;
    }

    this.validateTransactionResponse(response);
    context.baseTxHash = response.hash;
    context.pendingTx = transaction;

    return response.hash;
  }

  private async sendFeeBump(pendingTx: Transaction, fee: number) {
    const feeBumpTx = await this.client.prepareSignedFeeBumpTransaction(
      pendingTx,
      this.signer,
      fee.toString()
    );
    const response = await this.submit(feeBumpTx);
    const isAccepted = ACCEPTED_STATUSES.includes(response.status);

    if (!isAccepted) {
      this.logger.warn(
        `Fee bump ${response.hash} not accepted with status ${response.status}, sending a new transaction`
      );
    }

    return isAccepted;
  }

  private async submit(transaction: Transaction | FeeBumpTransaction) {
    const transactionHash = transaction.hash().toString("hex");
    const response = await this.client.sendTransaction(transaction);

    this.logger.log(
      `Transaction ${response.hash} sent with status ${response.status}, ` +
        `latestLedger: ${response.latestLedger} closed on ${getLedgerCloseDate(response.latestLedgerCloseTime).toISOString()}`
    );
    RedstoneCommon.assert(
      response.hash === transactionHash,
      `RPC returned hash ${response.hash} for transaction ${transactionHash}`
    );

    if (response.errorResult?.result().switch().name === INSUFFICIENT_BALANCE) {
      void this.config.onInsufficientFunds?.(
        "feeSource" in transaction ? transaction.feeSource : transaction.source
      );
    }

    return response;
  }

  private validateTransactionResponse(response: rpc.Api.SendTransactionResponse) {
    if (ACCEPTED_STATUSES.includes(response.status)) {
      return;
    }

    void this.logNetworkStats();

    if (!response.errorResult) {
      throw new Error(`Transaction failed with status: ${response.status}`);
    }

    const error = response.errorResult.result().switch().name;
    const cost = response.errorResult.feeCharged().toBigInt();

    throw new Error(
      `Transaction failed: ${response.status}, error: ${error}, cost: ${cost} stroops`
    );
  }

  private async waitForConfirmation(hash: string) {
    const maxRetries = Math.max(
      1,
      Math.floor(this.config.expectedTxDeliveryTimeInMs / SLEEP_TIME_MS)
    );

    return await RedstoneCommon.retry({
      fn: async () => {
        const response = await this.client.getTransaction(hash);

        if (response.status === rpc.Api.GetTransactionStatus.SUCCESS) {
          return response;
        }

        if (response.status === rpc.Api.GetTransactionStatus.FAILED) {
          throw new RedstoneCommon.UnrecoverableError(`Transaction ${hash} failed.`);
        }

        throw new Error(`Transaction ${hash} status: ${response.status}`);
      },
      fnName: `waitForConfirmation ${hash}`,
      maxRetries,
      waitBetweenMs: SLEEP_TIME_MS,
    })();
  }

  private async logNetworkStats() {
    try {
      const stats = await this.client.getNetworkStats(true);

      this.logger.info(
        `Network utilization: ${stats?.ledger_capacity_usage} (ledger: ${stats?.last_ledger})`,
        stats
      );
    } catch (error) {
      this.logger.warn(`Could not fetch network stats: ${RedstoneCommon.stringifyError(error)}`);
    }
  }
}
