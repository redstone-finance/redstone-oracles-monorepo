import { xdr } from "@stellar/stellar-sdk";

export function envelopeTransaction(envelope: xdr.TransactionEnvelope) {
  return isFeeBump(envelope) ? envelope.feeBump().tx().innerTx().v1().tx() : envelope.v1().tx();
}

export function envelopeMaxFee(envelope: xdr.TransactionEnvelope) {
  return isFeeBump(envelope)
    ? envelope.feeBump().tx().fee().toString()
    : String(envelope.v1().tx().fee());
}

function isFeeBump(envelope: xdr.TransactionEnvelope) {
  return envelope.switch() === xdr.EnvelopeType.envelopeTypeTxFeeBump();
}
