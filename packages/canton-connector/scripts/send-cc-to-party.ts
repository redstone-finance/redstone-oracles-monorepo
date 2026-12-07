// NETWORK=mainnet PARTY_ID=<party> AMOUNT=<cc> [CONFIRM=yes] yarn send-cc-to-party

import { RedstoneCommon } from "@redstone-finance/utils";
import "dotenv/config";
import { once } from "node:events";
import { createInterface } from "node:readline/promises";
import { z } from "zod";
import { CantonClient } from "../src";
import { describeError, makeScanApi, upstreamStatus } from "./canton-scan";
import { makeDefaultClientWithValidator, readNetwork } from "./utils";

type TransferPreapprovalResponse = { transfer_preapproval: { contract: { contract_id: string } } };

type PreapprovalLookup =
  | { state: "found"; contractId: string }
  | { state: "not-found" }
  | { state: "unknown"; reason: string };

async function lookupTransferPreapproval(receiverPartyId: string): Promise<PreapprovalLookup> {
  const { api } = makeScanApi();

  try {
    const { data } = await api.requestWithProxy<TransferPreapprovalResponse>(
      `/v0/transfer-preapprovals/by-party/${encodeURIComponent(receiverPartyId)}`
    );

    return { state: "found", contractId: data.transfer_preapproval.contract.contract_id };
  } catch (error) {
    const { status, message } = describeError(error);

    if (status === 404 || upstreamStatus(message) === 404) {
      return { state: "not-found" };
    }

    return { state: "unknown", reason: message };
  }
}

function describePreapproval(lookup: PreapprovalLookup) {
  switch (lookup.state) {
    case "found":
      return `immediate - recipient has a TransferPreapproval (${lookup.contractId})`;
    case "not-found":
      return "OFFER - scan reports no TransferPreapproval, the recipient must accept it";
    default:
      return `UNKNOWN - could not check the recipient's TransferPreapproval: ${lookup.reason}`;
  }
}

const partyIdSchema = z
  .string()
  .refine((value) => value.split("::").length === 2 && value.split("::").every(Boolean), {
    message: "PARTY_ID must have the <hint>::<fingerprint> shape",
  });

async function confirm(question: string) {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });

  try {
    const answer = await Promise.race([
      prompt.question(`\n${question} `),
      once(prompt, "close").then(() => ""),
    ]);

    return answer.trim().toLowerCase();
  } finally {
    prompt.close();
  }
}

async function readSnapshotBalance(client: CantonClient, partyId: string) {
  try {
    return `${await client.getAmuletBalance(partyId)} CC`;
  } catch (error) {
    return `unavailable (${RedstoneCommon.stringifyError(error).slice(0, 120)})`;
  }
}

async function main() {
  const network = readNetwork();
  const recipientPartyId = RedstoneCommon.getFromEnv("PARTY_ID", partyIdSchema, false);
  const amount = RedstoneCommon.getFromEnv("AMOUNT", z.coerce.number().positive(), false);
  const isConfirmed = RedstoneCommon.getFromEnv(
    "CONFIRM",
    z
      .string()
      .optional()
      .transform((value) => value?.toLowerCase() === "yes"),
    false
  );

  const { client, validatorClient } = makeDefaultClientWithValidator(true);

  const walletPartyId = await validatorClient.getWalletPartyId();

  if (!walletPartyId) {
    throw new Error(
      "The authenticated user has no wallet - use the wallet credentials (walletUsername/walletPassword), not the relayer ones"
    );
  }

  const snapshotBalance = await readSnapshotBalance(client, walletPartyId);

  const preapproval = await lookupTransferPreapproval(recipientPartyId);

  console.log(`Network:    ${network}`);
  console.log(`From:       ${walletPartyId}`);
  console.log(`Balance:    ${snapshotBalance} (scan snapshot, can be hours stale)`);
  console.log(`To:         ${recipientPartyId}`);
  console.log(`Amount:     ${amount} CC`);
  console.log(`Settlement: ${describePreapproval(preapproval)}`);

  if (!isConfirmed) {
    const answer = await confirm("Send this transfer? [y/N]:");

    if (answer !== "y" && answer !== "yes") {
      console.log("Aborted, nothing was sent.");

      return;
    }
  }

  const result = await client.sendAmulet(walletPartyId, recipientPartyId, amount);

  console.log(`Transfer successful. updateId=${result.updateId}`);
  console.log(
    `Verify with: NETWORK=${network} UPDATE_IDS=${result.updateId} yarn check-cc-transfer`
  );
}

main().catch((error: unknown) => {
  console.error(RedstoneCommon.stringifyError(error));
  process.exit(1);
});
