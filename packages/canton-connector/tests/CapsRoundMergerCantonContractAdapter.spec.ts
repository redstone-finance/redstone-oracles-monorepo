import {
  CapsRoundMergerCantonContractAdapter,
  MERGE_CHOICE,
  ROUND_MERGER_TEMPLATE,
} from "../src/adapters/CapsRoundMergerCantonContractAdapter";
import contracts from "../src/canton-defs.json";
import { ROUND_INTERFACE } from "../src/utils/capsule-utils";
import {
  CAPS_ARCHIVER_ID,
  CAPS_LATEST_ROUND_ID,
  CAPS_OLD_AGE_MS,
  makeCapsContract,
  setUpCapsArchiver,
} from "./test-helpers";

const Defs = contracts.devnet;
const STALE_ROUND_ID = "round-1";
const POINTER_ROUND_NUMBER = 3;

describe("CapsRoundMergerCantonContractAdapter", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("merges the stale rounds but the genesis one with the round merger choice", async () => {
    const { sut, exerciseChoices } = setUpCapsArchiver(
      CapsRoundMergerCantonContractAdapter,
      ROUND_INTERFACE,
      [
        makeCapsContract("round-0", 0, CAPS_OLD_AGE_MS),
        makeCapsContract(STALE_ROUND_ID, 1, CAPS_OLD_AGE_MS),
        makeCapsContract("round-2", 2, 0),
      ],
      POINTER_ROUND_NUMBER
    );

    await sut.run();
    const [[, [command]]] = exerciseChoices.mock.calls;

    expect(command).toEqual({
      templateId: `${Defs.capsRoundArchiverId}:${ROUND_MERGER_TEMPLATE}`,
      contractId: CAPS_ARCHIVER_ID,
      choice: MERGE_CHOICE,
      choiceArgument: { latest: CAPS_LATEST_ROUND_ID, rounds: [STALE_ROUND_ID] },
    });
  });
});
