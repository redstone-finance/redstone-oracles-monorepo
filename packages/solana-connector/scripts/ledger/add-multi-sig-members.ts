import { PublicKey, TransactionMessage } from "@solana/web3.js";
import "dotenv/config";
import { makeVersionedTransaction } from "../../src/client/make-versioned-transaction";
import { makeConnection } from "../utils";
import { LEDGER_ACCOUNT, SQUAD_ADDRESS } from "./config";
import { makeSolana } from "./ledger-utils";
import { SquadsMultisig } from "./multi-sig-utils";

const NEW_MEMBERS = [new PublicKey("BDE2fFGSPvxv2aAqd7Naf48ZbsTGoLFF9kNiUKmVWvkC")];
const NEW_THRESHOLD = 2;

async function addMember(squadAddress: PublicKey, members: PublicKey[], newThreshold: number) {
  const connection = makeConnection();
  const solanaLedger = await makeSolana(LEDGER_ACCOUNT);
  const squadUtils = new SquadsMultisig(squadAddress, connection);
  const publicKey = (await solanaLedger.getPublicKey()).ed;

  const ix = await squadUtils.addMembers(publicKey, members, newThreshold);

  const tx = makeVersionedTransaction(
    new TransactionMessage({
      payerKey: publicKey,
      recentBlockhash: (await connection.getLatestBlockhash()).blockhash,
      instructions: [ix],
    })
  );

  await solanaLedger.signTransaction(tx);
  console.log(await connection.sendTransaction(tx));
}

void addMember(SQUAD_ADDRESS, NEW_MEMBERS, NEW_THRESHOLD);
