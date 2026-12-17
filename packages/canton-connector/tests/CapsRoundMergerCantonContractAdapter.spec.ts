import { RedstoneCommon } from "@redstone-finance/utils";
import { ActiveContract, CantonClient, JsonCantonApi } from "../src";
import {
  CapsRoundMergerCantonContractAdapter,
  MERGE_CHOICE,
  ROUND_MERGER_TEMPLATE,
} from "../src/adapters/CapsRoundMergerCantonContractAdapter";
import contracts from "../src/canton-defs.json";
import { ROUND_INTERFACE } from "../src/utils/capsule-utils";
import {
  activeContract,
  CAPS_ARCHIVE_INTERVAL_MS,
  CAPS_ARCHIVE_PAID_TRAFFIC_COST,
  CAPS_DEFINITION,
  CAPS_KEEP_PERIOD_MICROSECONDS,
  CAPS_KEPT_ROUNDS,
  CAPS_LATEST_ROUND_ID,
  CAPS_OLD_AGE_MS,
  CAPS_OPERATOR_PARTY_ID,
  makeCapsContract,
  spyOnCapsArchiverLedger,
} from "./test-helpers";

const Defs = contracts.devnet;
const MERGER_TEMPLATE_ID = `${Defs.capsRoundArchiverId}:${ROUND_MERGER_TEMPLATE}`;
const MERGER_ID = "merger-1";
const OTHER_DEFINITION = "definition-2";
const KEEP_PERIOD_MS = RedstoneCommon.microsecsToMs(CAPS_KEEP_PERIOD_MICROSECONDS);
const ROUND_AGES_MS = [CAPS_OLD_AGE_MS, 90_000, 61_000, KEEP_PERIOD_MS, 30_000, 0];

describe("CapsRoundMergerCantonContractAdapter", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("merges the rounds outside the kept range when the operator has a round merger", async () => {
    const { sut, exerciseChoices } = makeAdapter([merger(CAPS_DEFINITION)]);

    await sut.run();
    const [[, [command]]] = exerciseChoices.mock.calls;

    expect(command).toEqual({
      templateId: MERGER_TEMPLATE_ID,
      contractId: MERGER_ID,
      choice: MERGE_CHOICE,
      choiceArgument: retireArgument([roundId(0), roundId(1), roundId(2), roundId(3)]),
    });
  });

  it("merges nothing when the operator has no round merger of its definition", async () => {
    const { sut } = makeAdapter([merger(OTHER_DEFINITION)]);

    expect(await sut.run()).toBeUndefined();
  });

  it("returns the traffic paid by the merge", async () => {
    const { sut } = makeAdapter([merger(CAPS_DEFINITION)]);

    expect(await sut.run()).toBe(CAPS_ARCHIVE_PAID_TRAFFIC_COST);
  });

  function makeAdapter(mergers: ActiveContract[]) {
    const client = new CantonClient(new JsonCantonApi("http://localhost:7575"));
    const exerciseChoices = spyOnCapsArchiverLedger(
      client,
      ROUND_INTERFACE,
      ROUND_AGES_MS.map((ageMs, roundNumber) =>
        makeCapsContract(roundId(roundNumber), roundNumber, ageMs)
      ),
      ROUND_AGES_MS.length - 1
    );
    jest
      .spyOn(client, "getActiveTemplateContractsData")
      .mockImplementation((...[, templateId, filter]) =>
        Promise.resolve(
          templateId === MERGER_TEMPLATE_ID
            ? mergers.filter(
                ({ createdEvent }) =>
                  filter?.(createdEvent.createArgument, createdEvent.signatories) ?? true
              )
            : []
        )
      );

    return {
      sut: new CapsRoundMergerCantonContractAdapter(
        client,
        CAPS_OPERATOR_PARTY_ID,
        CAPS_ARCHIVE_INTERVAL_MS,
        CAPS_DEFINITION
      ),
      exerciseChoices,
    };
  }

  function merger(definition: string) {
    return activeContract(
      MERGER_ID,
      { definition, keptRounds: CAPS_KEPT_ROUNDS.toString() },
      { signatories: [CAPS_OPERATOR_PARTY_ID] }
    );
  }

  function retireArgument(rounds: string[]) {
    return { latest: CAPS_LATEST_ROUND_ID, rounds };
  }

  function roundId(roundNumber: number) {
    return `round-${roundNumber}`;
  }
});
