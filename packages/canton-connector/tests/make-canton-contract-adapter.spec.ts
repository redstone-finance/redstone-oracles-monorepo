import {
  CantonClient,
  CantonNetwork,
  JsonCantonApi,
  makeCantonContractAdapter,
  makeCapsRoundArchiver,
  PricesCantonContractAdapter,
} from "../src";
import { CapsOracleCantonContractAdapter } from "../src/adapters/CapsOracleCantonContractAdapter";
import { CapsRoundArchiverCantonContractAdapter } from "../src/adapters/CapsRoundArchiverCantonContractAdapter";
import { CapsRoundMergerCantonContractAdapter } from "../src/adapters/CapsRoundMergerCantonContractAdapter";
import contracts from "../src/canton-defs.json";
import {
  ADAPTER_CONFIG,
  CAPS_ARCHIVE_INTERVAL_MS,
  CAPS_DEFINITION,
  CAPS_OPERATOR_PARTY_ID,
  SIGNATORY,
} from "./test-helpers";

const Defs = contracts.devnet;
const JSON_API_URL = "http://localhost:7575";
const REQUESTED_INTERFACE_ID = "#redstone-interface-requested";
const ADAPTER_CONTRACT_ID = "adapter-1";

describe("makeCantonContractAdapter", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("makes the CAPS oracle adapter for the CAPS oracle package", () => {
    const sut = makeCantonContractAdapter(makeClient().client, ADAPTER_CONFIG, Defs.capsOracleId);

    expect(sut.constructor).toBe(CapsOracleCantonContractAdapter);
  });

  it("makes the prices adapter on the requested interface package", async () => {
    const { client, getActiveContractData } = makeClient();

    const sut = makeCantonContractAdapter(client, ADAPTER_CONFIG, REQUESTED_INTERFACE_ID);
    await sut.fetchContractData(SIGNATORY);
    const [[, interfaceId]] = getActiveContractData.mock.calls;

    expect([sut.constructor, interfaceId]).toEqual([
      PricesCantonContractAdapter,
      `${REQUESTED_INTERFACE_ID}:IRedStoneAdapter:IRedStoneAdapter`,
    ]);
  });

  it("makes the prices adapter on the interface package of the defs by default", async () => {
    const { client, getActiveContractData } = makeClient();

    const sut = makeCantonContractAdapter(client, ADAPTER_CONFIG);
    await sut.fetchContractData(SIGNATORY);
    const [[, interfaceId]] = getActiveContractData.mock.calls;

    expect([sut.constructor, interfaceId]).toEqual([
      PricesCantonContractAdapter,
      `${Defs.interfaceId}:IRedStoneAdapter:IRedStoneAdapter`,
    ]);
  });

  function makeClient() {
    const client = new CantonClient(new JsonCantonApi(JSON_API_URL));
    const getActiveContractData = jest
      .spyOn(client, "getActiveContractData")
      .mockResolvedValue({ contractId: ADAPTER_CONTRACT_ID, createArgument: {} });

    return { client, getActiveContractData };
  }
});

describe("makeCapsRoundArchiver", () => {
  it("makes the round merger when the round archiver package of the defs is the merger", () => {
    const sut = makeRoundArchiver("devnet");

    expect(sut.constructor).toBe(CapsRoundMergerCantonContractAdapter);
  });

  it("makes the round archiver for the round archiver package of the defs", () => {
    const sut = makeRoundArchiver("mainnet");

    expect(sut.constructor).toBe(CapsRoundArchiverCantonContractAdapter);
  });

  function makeRoundArchiver(network: CantonNetwork) {
    return makeCapsRoundArchiver(
      new CantonClient(new JsonCantonApi(JSON_API_URL), network),
      CAPS_OPERATOR_PARTY_ID,
      CAPS_ARCHIVE_INTERVAL_MS,
      CAPS_DEFINITION
    );
  }
});
