import { CantonClient, JsonCantonApi } from "../src";
import { CapsRoundPointerCantonContractAdapter } from "../src/adapters/CapsRoundPointerCantonContractAdapter";
import { activeContract, spyOnFilteredActiveContracts } from "./test-helpers";

const OPERATOR_PARTY_ID = "RedStoneOracleUpdater::1220ab";
const OTHER_PARTY_ID = "RedStoneOracleViewer::1220ab";
const DEFINITION = "definition-1";
const OTHER_DEFINITION = "definition-2";
const ROUND_ID = "round-6";
const ROUND_NUMBER = 6;
const POINTER_CREATED_AT = "2026-11-09T10:00:00Z";

describe("CapsRoundPointerCantonContractAdapter", () => {
  let client: CantonClient;

  beforeEach(() => {
    client = new CantonClient(new JsonCantonApi("http://localhost:7575"));
    spyOnFilteredActiveContracts(client, "getActiveContractsData", [
      activeContract(
        "pointer-1",
        { definition: DEFINITION, round: ROUND_ID, roundNumber: ROUND_NUMBER.toString() },
        { signatories: [OPERATOR_PARTY_ID], createdAt: POINTER_CREATED_AT }
      ),
      activeContract(
        "pointer-of-other-definition",
        { definition: OTHER_DEFINITION, round: "round-1", roundNumber: "1" },
        { signatories: [OPERATOR_PARTY_ID] }
      ),
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("acting as the signatory", () => {
    let sut: CapsRoundPointerCantonContractAdapter;

    beforeEach(() => {
      sut = new CapsRoundPointerCantonContractAdapter(client, OPERATOR_PARTY_ID, DEFINITION);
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
      sut = new CapsRoundPointerCantonContractAdapter(client, OTHER_PARTY_ID, DEFINITION);
    });

    it("expects the acting party to sign the round pointer", async () => {
      await expect(sut.readRoundPointer()).rejects.toThrow("Expected one round pointer, found 0");
    });
  });
});
