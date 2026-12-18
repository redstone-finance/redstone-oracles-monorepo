import {
  Account,
  Contract,
  Keypair,
  Networks,
  rpc,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { configFromPartial, StellarClient, StellarTransactionExecutor } from "../../src";
import { StellarSigner } from "../../src/stellar/StellarSigner";

const GAS_BASE = 101;
const GAS_MULTIPLIER = 10.5;
const GAS_LIMIT = 50_000;
const TOO_LOW_GAS_MULTIPLIER = 9;
const CONFIRMATION_TIMEOUT_MS = 1_000;
const LATEST_LEDGER = 10;
const PROTOCOL_VERSION = "23";
const HASH_ENCODING = "hex";
const SEQUENCE = "1";
const FRESH_SEQUENCE = "2";
const FOREIGN_HASH = "ab".repeat(32);
const ERROR_STATUS = "ERROR";
const OPERATION = new Contract("CA526Y2NQWGWVVQ7RFFPGAZMU66PSYJ3UC2MTVAV4ZU7OM5BOPHDXUSG").call(
  "write_prices"
);

describe("StellarTransactionExecutor", () => {
  let client: StellarClient;
  let sut: StellarTransactionExecutor;
  let keypair: Keypair;
  let transaction: Transaction;
  let ownHash: string;
  let requestedAddresses: string[];

  beforeEach(() => {
    keypair = Keypair.random();
    transaction = buildTransaction(SEQUENCE);
    ownHash = transaction.hash().toString(HASH_ENCODING);
    requestedAddresses = [];

    const server = new rpc.Server("https://rpc.stellar.test");
    client = new StellarClient(server);
    sut = new StellarTransactionExecutor(
      new StellarSigner(keypair),
      client,
      configFromPartial({
        gasBase: GAS_BASE,
        gasMultiplier: GAS_MULTIPLIER,
        gasLimit: GAS_LIMIT,
        expectedTxDeliveryTimeInMs: CONFIRMATION_TIMEOUT_MS,
        onInsufficientFunds: (address) => {
          requestedAddresses.push(address);

          return Promise.resolve();
        },
      })
    );
    stubPreparedTransaction(transaction);
    jest.spyOn(client, "getNetworkStats").mockResolvedValue(undefined);
    jest.spyOn(server, "getNetwork").mockResolvedValue({
      passphrase: Networks.TESTNET,
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("confirms the transaction it signed", async () => {
    stubPendingResponse(ownHash);
    stubConfirmation();

    const { hash } = await sut.executeOperation(OPERATION, {});

    expect(hash).toBe(ownHash);
  });

  it("rejects a response carrying another transaction hash", async () => {
    stubPendingResponse(FOREIGN_HASH);
    const getTransaction = stubConfirmation();

    await expect(sut.executeOperation(OPERATION, {})).rejects.toThrow(FOREIGN_HASH);
    expect(getTransaction).toHaveBeenCalledTimes(0);
  });

  it("multiplies the base fee on each attempt, rounds it up and caps it at the gas limit", async () => {
    stubPendingResponse(ownHash);
    stubConfirmation();
    const expectedFees = [GAS_BASE, 1_061, 11_136, GAS_LIMIT];

    for (const [attempt, expectedFee] of expectedFees.entries()) {
      const { baseFee } = await sut.executeOperation(OPERATION, {}, attempt);

      expect(baseFee).toBe(expectedFee);
    }
  });

  it("rejects a multiplier below the network minimum", () => {
    expect(
      () =>
        new StellarTransactionExecutor(
          new StellarSigner(keypair),
          client,
          configFromPartial({
            gasBase: GAS_BASE,
            gasMultiplier: TOO_LOW_GAS_MULTIPLIER,
            gasLimit: GAS_LIMIT,
            expectedTxDeliveryTimeInMs: CONFIRMATION_TIMEOUT_MS,
          })
        )
    ).toThrow(String(TOO_LOW_GAS_MULTIPLIER));
  });

  it("fee-bumps the pending transaction on a retry", async () => {
    stubPendingResponse(feeBumpHash());
    stubConfirmation();

    const { hash } = await sut.executeOperation(OPERATION, pendingContext(), 1);

    expect(hash).toBe(ownHash);
  });

  it("sends a new transaction when the fee bump is not accepted", async () => {
    const freshTransaction = buildTransaction(FRESH_SEQUENCE);
    const freshHash = freshTransaction.hash().toString(HASH_ENCODING);
    stubPreparedTransaction(freshTransaction);
    stubPendingResponse(freshHash).mockResolvedValueOnce(sendResponse(ERROR_STATUS, feeBumpHash()));
    stubConfirmation();

    const { hash } = await sut.executeOperation(OPERATION, pendingContext(), 1);

    expect(hash).toBe(freshHash);
  });

  it.each([
    { result: xdr.TransactionResultResult.txInsufficientBalance(), asksForFunds: true },
    { result: xdr.TransactionResultResult.txBadSeq(), asksForFunds: false },
  ])(
    "asks for funds with the transaction source only on an insufficient balance: $asksForFunds",
    async ({ result, asksForFunds }) => {
      stubSendResponse({
        ...sendResponse(ERROR_STATUS, ownHash),
        errorResult: new xdr.TransactionResult({
          feeCharged: new xdr.Int64(GAS_BASE),
          result,
          ext: new xdr.TransactionResultExt(0),
        }),
      });

      await expect(sut.executeOperation(OPERATION, {})).rejects.toThrow(result.switch().name);
      expect(requestedAddresses).toEqual(asksForFunds ? [keypair.publicKey()] : []);
    }
  );

  function stubConfirmation() {
    return jest.spyOn(client, "getTransaction").mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.SUCCESS,
      cost: new xdr.Int64(GAS_LIMIT),
      value: undefined,
    });
  }

  function stubPendingResponse(hash: string) {
    return stubSendResponse(sendResponse("PENDING", hash));
  }

  function stubSendResponse(response: rpc.Api.SendTransactionResponse) {
    return jest.spyOn(client, "sendTransaction").mockResolvedValue(response);
  }

  function stubPreparedTransaction(preparedTransaction: Transaction) {
    jest.spyOn(client, "prepareSignedTransaction").mockResolvedValue(preparedTransaction);
  }

  function sendResponse(status: rpc.Api.SendTransactionStatus, hash: string) {
    return {
      status,
      hash,
      latestLedger: LATEST_LEDGER,
      latestLedgerCloseTime: LATEST_LEDGER,
    };
  }

  function pendingContext() {
    return { baseTxHash: ownHash, pendingTx: transaction };
  }

  function buildTransaction(sequence: string) {
    return new TransactionBuilder(new Account(keypair.publicKey(), sequence), {
      fee: String(GAS_BASE),
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(OPERATION)
      .setTimeout(0)
      .build();
  }

  function feeBumpHash() {
    return TransactionBuilder.buildFeeBumpTransaction(
      keypair.publicKey(),
      String(Math.ceil(GAS_BASE * GAS_MULTIPLIER)),
      transaction,
      Networks.TESTNET
    )
      .hash()
      .toString(HASH_ENCODING);
  }
});
