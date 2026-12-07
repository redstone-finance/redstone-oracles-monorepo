// NETWORK=mainnet PARTY_ID=<party> AMOUNT=<cc> yarn inspect-transfer-context

import { RedstoneCommon } from "@redstone-finance/utils";
import "dotenv/config";
import { z } from "zod";
import { makeDefaultClientWithValidator } from "./utils";

async function main() {
  const recipientPartyId = RedstoneCommon.getFromEnv("PARTY_ID", z.string(), false);
  const amount = RedstoneCommon.getFromEnv(
    "AMOUNT",
    z.coerce.number().positive().default(1),
    false
  );

  const { client, validatorClient } = makeDefaultClientWithValidator(true);
  const walletPartyId = await validatorClient.getWalletPartyId();

  const context = await client.describeTransferContext(walletPartyId, recipientPartyId, amount);

  console.log(`admin (DSO):   ${context.admin}`);
  console.log(`command:       ${context.commandTemplateId}`);
  console.log(`on contract:   ${context.commandContractId}\n`);
  console.log("disclosed contracts:");

  for (const contract of context.disclosedContracts) {
    console.log(`  ${contract.templateId}`);
    console.log(`    ${contract.contractId}`);
  }

  console.log("\ninput holdings (what the transfer spends):");

  const expectedStakeholders = new Set([walletPartyId, context.admin]);
  const extraStakeholders = new Set<string>();

  for (const holding of context.inputHoldings) {
    const stakeholders = [...holding.signatories, ...holding.observers, ...holding.lockHolders];

    stakeholders
      .filter((party) => !expectedStakeholders.has(party))
      .forEach((party) => extraStakeholders.add(party));

    console.log(`  ${holding.templateId ?? "(not found among our holdings)"}`);
    console.log(`    ${holding.contractId}`);
    console.log(`    amount=${holding.amount ?? "?"}`);
    console.log(`    signatories=${holding.signatories.join(", ") || "-"}`);
    console.log(`    observers=${holding.observers.join(", ") || "-"}`);
    if (holding.lockHolders.length || holding.lockExpiresAt) {
      console.log(
        `    LOCK holders=${holding.lockHolders.join(", ") || "-"} expiresAt=${holding.lockExpiresAt ?? "-"}`
      );
    }
  }

  console.log(
    extraStakeholders.size
      ? `\n=> stakeholders besides us and the DSO: ${[...extraStakeholders].join(", ")}\n` +
          "   their participants must have vetted the package the transfer runs on"
      : "\n=> no stakeholders besides us and the DSO on the input holdings"
  );
}

main().catch((error: unknown) => {
  console.error(RedstoneCommon.stringifyError(error));
  process.exit(1);
});
