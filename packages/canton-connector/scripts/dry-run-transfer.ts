// NETWORK=mainnet PARTY_ID=<party> AMOUNT=<cc> yarn dry-run-transfer - interprets, never submits

import { RedstoneCommon } from "@redstone-finance/utils";
import "dotenv/config";
import { z } from "zod";
import { makeDefaultClientWithValidator, readNetwork } from "./utils";

function extractPackageIds(preparedTransactionBase64: string) {
  const text = Buffer.from(preparedTransactionBase64, "base64").toString("latin1");
  const counts = new Map<string, number>();

  for (const match of text.matchAll(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g)) {
    counts.set(match[0], (counts.get(match[0]) ?? 0) + 1);
  }

  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

async function main() {
  const network = readNetwork();
  const recipientPartyId = RedstoneCommon.getFromEnv("PARTY_ID", z.string(), false);
  const amount = RedstoneCommon.getFromEnv(
    "AMOUNT",
    z.coerce.number().positive().default(1),
    false
  );

  const { client, validatorClient } = makeDefaultClientWithValidator(true);
  const walletPartyId = await validatorClient.getWalletPartyId();

  console.log(`network=${network} DRY RUN - nothing is submitted`);
  console.log(`from ${walletPartyId}`);
  console.log(`to   ${recipientPartyId}`);
  console.log(`amount ${amount} CC\n`);

  try {
    const prepared = await client.dryRunTransfer(walletPartyId, recipientPartyId, amount);
    const packages = extractPackageIds(prepared.preparedTransaction)
      .map(([packageId, count]) => `  ${packageId.slice(0, 12)}… ×${count}`)
      .join("\n");

    console.log(`\nOK - interpretation succeeded (hash ${prepared.preparedTransactionHash})`);
    console.log(`package ids in the prepared transaction:\n${packages || "  (none found)"}`);
  } catch (error) {
    const message = RedstoneCommon.stringifyError(error).replace(/\s+/g, " ");

    console.log(`\nFAILED - ${message.slice(0, 600)}`);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(RedstoneCommon.stringifyError(error));
  process.exit(1);
});
