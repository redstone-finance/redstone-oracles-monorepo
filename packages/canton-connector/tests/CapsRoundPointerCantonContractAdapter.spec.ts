import { CantonClient } from "../src";
import { CapsRoundPointerCantonContractAdapter } from "../src/adapters/CapsRoundPointerCantonContractAdapter";
import {
  activeContract,
  CAPS_DEFINITION,
  CAPS_OPERATOR_PARTY_ID,
  makeTestCantonClient,
  spyOnFilteredActiveContracts,
} from "./test-helpers";

const OTHER_PARTY_ID = "RedStoneOracleViewer::1220ab";
const OTHER_DEFINITION = "definition-2";
const ROUND_ID = "round-6";
const ROUND_NUMBER = 6;
const POINTER_CREATED_AT = "2026-11-09T10:00:00Z";

describe("CapsRoundPointerCantonContractAdapter", () => {
  let client: CantonClient;

  beforeEach(() => {
    client = makeTestCantonClient();
    spyOnFilteredActiveContracts(client, "getActiveContractsData", [
      activeContract(
        "pointer-1",
        { definition: CAPS_DEFINITION, round: ROUND_ID, roundNumber: ROUND_NUMBER.toString() },
        { signatories: [CAPS_OPERATOR_PARTY_ID], createdAt: POINTER_CREATED_AT }
      ),
      activeContract(
        "pointer-of-other-definition",
        { definition: OTHER_DEFINITION, round: "round-1", roundNumber: "1" },
        { signatories: [CAPS_OPERATOR_PARTY_ID] }
      ),
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("acting as the signatory", () => {
    let sut: CapsRoundPointerCantonContractAdapter;

    beforeEach(() => {
      sut = new CapsRoundPointerCantonContractAdapter(
        client,
        CAPS_OPERATOR_PARTY_ID,
        CAPS_DEFINITION
      );
    });

    it("reads the latest round of the definition from its round pointer", async () => {
      expect(await sut.readRoundPointer()).toEqual({
        round: ROUND_ID,
        roundNumber: ROUND_NUMBER,
        createdAtMs: Date.parse(POINTER_CREATED_AT),
      });
    });
  });

  describe("acting as another party", () => {
    let sut: CapsRoundPointerCantonContractAdapter;

    beforeEach(() => {
      sut = new CapsRoundPointerCantonContractAdapter(client, OTHER_PARTY_ID, CAPS_DEFINITION);
    });

    it("expects the acting party to sign the round pointer", async () => {
      await expect(sut.readRoundPointer()).rejects.toThrow("Expected one round pointer, found 0");
    });
  });
});
