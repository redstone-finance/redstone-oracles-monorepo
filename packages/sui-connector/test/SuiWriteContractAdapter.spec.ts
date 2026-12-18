import { Secp256k1Keypair } from "@mysten/sui/keypairs/secp256k1";
import { ContractParamsProvider } from "@redstone-finance/sdk";
import { makeSuiClient, makeSuiConfig, SuiWriteContractAdapter } from "../src";
import { GrpcSuiClient } from "../src/client/GrpcSuiClient";
import {
  ADAPTER_OBJECT_ID,
  FEED_ID,
  FEED_IDS,
  INSUFFICIENT_ADDRESS_BALANCE_ERROR,
  makeParamsProvider,
  NETWORK,
  OTHER_FEED_ID,
  PACKAGE_ID,
  PAYLOAD_HEX,
  REFERENCE_GAS_PRICE,
  RPC_ERROR,
  VALID_DURING_EXPIRATION,
} from "./fixtures";

const MAX_TX_SEND_ATTEMPTS = 1;

describe("SuiWriteContractAdapter", () => {
  const keypair = Secp256k1Keypair.generate();
  let client: GrpcSuiClient;
  let paramsProvider: ContractParamsProvider;
  let requestedAddresses: string[];
  let sut: SuiWriteContractAdapter;

  beforeEach(() => {
    SuiWriteContractAdapter.contractUpdaterCache = new Map();
    requestedAddresses = [];
    paramsProvider = makeParamsProvider(FEED_IDS);
    jest
      .spyOn(paramsProvider, "prepareSplitPayloads")
      .mockResolvedValue({ [FEED_ID]: PAYLOAD_HEX, [OTHER_FEED_ID]: PAYLOAD_HEX });

    client = new GrpcSuiClient(makeSuiClient(NETWORK));
    jest.spyOn(client, "getReferenceGasPrice").mockResolvedValue(REFERENCE_GAS_PRICE);
    jest.spyOn(client, "getValidDuringExpiration").mockResolvedValue(VALID_DURING_EXPIRATION);
    jest.spyOn(client, "listCoins").mockResolvedValue({ objects: [], cursor: null });

    sut = new SuiWriteContractAdapter(
      client,
      keypair,
      makeSuiConfig({
        packageId: PACKAGE_ID,
        priceAdapterObjectId: ADAPTER_OBJECT_ID,
        maxTxSendAttempts: MAX_TX_SEND_ATTEMPTS,
        onInsufficientFunds: (address) => {
          requestedAddresses.push(address);

          return Promise.resolve();
        },
      })
    );
  });

  it.each([
    { error: INSUFFICIENT_ADDRESS_BALANCE_ERROR, asksForFunds: true },
    { error: RPC_ERROR, asksForFunds: false },
  ])(
    "asks for funds with the signer address only on an insufficient address balance: $asksForFunds",
    async ({ error, asksForFunds }) => {
      jest.spyOn(client, "signAndExecute").mockRejectedValue(error);

      await expect(sut.writePricesFromPayloadToContract(paramsProvider)).rejects.toThrow();
      expect(requestedAddresses).toEqual(asksForFunds ? [keypair.toSuiAddress()] : []);
    }
  );
});
