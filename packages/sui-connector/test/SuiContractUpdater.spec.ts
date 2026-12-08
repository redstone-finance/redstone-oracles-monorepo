import type { SuiClientTypes } from "@mysten/sui/client";
import { Secp256k1Keypair } from "@mysten/sui/keypairs/secp256k1";
import { ContractParamsProvider } from "@redstone-finance/sdk";
import { makeSuiClient, makeSuiConfig } from "../src";
import { SuiContractUpdater } from "../src/adapter/SuiContractUpdater";
import { GrpcSuiClient } from "../src/client/GrpcSuiClient";
import {
  ADAPTER_OBJECT_ID,
  DIGEST,
  FEED_ID,
  FEED_IDS,
  GAS_SUMMARY,
  makeParamsProvider,
  makePriceWriteEvent,
  makeUpdateErrorEvent,
  NETWORK,
  OTHER_FEED_ID,
  PACKAGE_ID,
  PAYLOAD_HEX,
  REFERENCE_GAS_PRICE,
  VALID_DURING_EXPIRATION,
} from "./fixtures";

const UPDATE_START_TIME_MS = 1790080056000;
const FIRST_ATTEMPT = 0;
const NEXT_ATTEMPT = 1;
const GAS_ERROR = "Out of gas";
const INSUFFICIENT_ADDRESS_BALANCE_ERROR =
  "Invalid%20withdraw%20reservation:%20Insufficient%20address%20balance%20of%20coin%20type%200x2::sui::SUI";
const RPC_ERROR = "Connection refused";

describe("SuiContractUpdater", () => {
  let paramsProvider: ContractParamsProvider;
  let signAndExecute: jest.SpyInstance;
  let sut: SuiContractUpdater;

  beforeEach(() => {
    paramsProvider = makeParamsProvider(FEED_IDS);
    jest
      .spyOn(paramsProvider, "prepareSplitPayloads")
      .mockResolvedValue({ [FEED_ID]: PAYLOAD_HEX, [OTHER_FEED_ID]: PAYLOAD_HEX });

    const client = new GrpcSuiClient(makeSuiClient(NETWORK));
    jest.spyOn(client, "getReferenceGasPrice").mockResolvedValue(REFERENCE_GAS_PRICE);
    jest.spyOn(client, "getValidDuringExpiration").mockResolvedValue(VALID_DURING_EXPIRATION);
    signAndExecute = jest.spyOn(client, "signAndExecute");

    sut = new SuiContractUpdater(
      client,
      Secp256k1Keypair.generate(),
      makeSuiConfig({ packageId: PACKAGE_ID, priceAdapterObjectId: ADAPTER_OBJECT_ID }),
      () => {
        stubExecution([makePriceWriteEvent(FEED_ID), makePriceWriteEvent(OTHER_FEED_ID)]);

        return Promise.resolve();
      }
    );
  });

  it("should let the next attempt write once the insufficient address balance is funded", async () => {
    signAndExecute.mockRejectedValue(INSUFFICIENT_ADDRESS_BALANCE_ERROR);

    const failedAttempt = await sut.update(paramsProvider, makeContext(), FIRST_ATTEMPT);
    const nextAttempt = await sut.update(paramsProvider, makeContext(), NEXT_ATTEMPT);

    expect(failedAttempt).toEqual({ success: false, err: INSUFFICIENT_ADDRESS_BALANCE_ERROR });
    expect(nextAttempt).toEqual({ success: true, ok: { transactionHash: DIGEST } });
  });

  it("should leave the address balance unfunded on other execution errors", async () => {
    signAndExecute.mockRejectedValue(RPC_ERROR);

    const failedAttempt = await sut.update(paramsProvider, makeContext(), FIRST_ATTEMPT);
    const nextAttempt = await sut.update(paramsProvider, makeContext(), NEXT_ATTEMPT);

    expect(failedAttempt).toEqual({ success: false, err: RPC_ERROR });
    expect(nextAttempt).toEqual({ success: false, err: RPC_ERROR });
  });

  it("should return the digest when every feed was written", async () => {
    stubExecution([makePriceWriteEvent(FEED_ID), makePriceWriteEvent(OTHER_FEED_ID)]);

    const result = await sut.update(paramsProvider, makeContext(), FIRST_ATTEMPT);

    expect(result).toEqual({ success: true, ok: { transactionHash: DIGEST } });
  });

  it("should return the digest when only some feeds failed", async () => {
    stubExecution([makePriceWriteEvent(FEED_ID), makeUpdateErrorEvent(OTHER_FEED_ID)]);

    const result = await sut.update(paramsProvider, makeContext(), FIRST_ATTEMPT);

    expect(result).toEqual({ success: true, ok: { transactionHash: DIGEST } });
  });

  it("should not retry a landed transaction in which every feed ended with an update error", async () => {
    stubExecution([makeUpdateErrorEvent(FEED_ID), makeUpdateErrorEvent(OTHER_FEED_ID)]);

    const result = await sut.update(paramsProvider, makeContext(), FIRST_ATTEMPT);

    expect(result).toEqual({ success: true, ok: { transactionHash: DIGEST } });
  });

  it("should fail when the transaction itself failed", async () => {
    stubExecution([makePriceWriteEvent(FEED_ID)], GAS_ERROR);

    const result = await sut.update(paramsProvider, makeContext(), FIRST_ATTEMPT);

    expect(result).toEqual({
      success: false,
      err: expect.stringContaining(GAS_ERROR) as string,
    });
  });

  function stubExecution(events: SuiClientTypes.Event[], failure?: string) {
    signAndExecute.mockResolvedValue({
      $kind: "Transaction",
      Transaction: {
        digest: DIGEST,
        effects: {
          status: failure
            ? { success: false, error: { message: failure, $kind: "Unknown", Unknown: null } }
            : { success: true, error: null },
          gasUsed: GAS_SUMMARY,
        },
        events,
      },
    });
  }

  function makeContext() {
    return { updateStartTimeMs: UPDATE_START_TIME_MS };
  }
});
