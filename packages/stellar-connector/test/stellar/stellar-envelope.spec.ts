import { Account, Contract, Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { envelopeMaxFee, envelopeTransaction } from "../../src/stellar/stellar-envelope";

const INNER_FEE = "100";
const FEE_BUMP_RATE = "1000";
const FEE_BUMP_FEE = "2000";
const XDR_ENCODING = "base64";
const OPERATION = new Contract("CA526Y2NQWGWVVQ7RFFPGAZMU66PSYJ3UC2MTVAV4ZU7OM5BOPHDXUSG").call(
  "write_prices"
);

describe("stellar-envelope", () => {
  const keypair = Keypair.random();
  const transaction = new TransactionBuilder(new Account(keypair.publicKey(), "1"), {
    fee: INNER_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(OPERATION)
    .setTimeout(0)
    .build();
  const innerTransactionXdr = transaction.toEnvelope().v1().tx().toXDR(XDR_ENCODING);
  const feeBump = TransactionBuilder.buildFeeBumpTransaction(
    keypair.publicKey(),
    FEE_BUMP_RATE,
    transaction,
    Networks.TESTNET
  );

  it("reads the transaction and fee of a plain envelope", () => {
    const envelope = transaction.toEnvelope();

    expect(envelopeTransaction(envelope).toXDR(XDR_ENCODING)).toBe(innerTransactionXdr);
    expect(envelopeMaxFee(envelope)).toBe(INNER_FEE);
  });

  it("reads the inner transaction and the outer fee of a fee bump", () => {
    const envelope = feeBump.toEnvelope();

    expect(envelopeTransaction(envelope).toXDR(XDR_ENCODING)).toBe(innerTransactionXdr);
    expect(envelopeMaxFee(envelope)).toBe(FEE_BUMP_FEE);
  });
});
