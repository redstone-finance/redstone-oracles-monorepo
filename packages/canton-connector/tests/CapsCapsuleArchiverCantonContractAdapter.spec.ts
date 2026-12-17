import {
  ARCHIVE_CHOICE,
  CAPSULE_ARCHIVER_TEMPLATE,
  CapsCapsuleArchiverCantonContractAdapter,
} from "../src/adapters/CapsCapsuleArchiverCantonContractAdapter";
import contracts from "../src/canton-defs.json";
import { CAPSULE_INTERFACE } from "../src/utils/capsule-utils";
import {
  CAPS_ARCHIVER_ID,
  CAPS_OLD_AGE_MS,
  CAPS_OPERATOR_PARTY_ID,
  makeCapsContract,
  setUpCapsArchiver,
} from "./test-helpers";

const Defs = contracts.devnet;
const STALE_CAPSULE_ID = "capsule-1";
const LATEST_CAPSULE_ID = "capsule-3";
const POINTER_ROUND_NUMBER = 3;

describe("CapsCapsuleArchiverCantonContractAdapter", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("archives the stale capsules with the capsule archiver choice", async () => {
    const { sut, exerciseChoices } = setUpCapsArchiver(
      CapsCapsuleArchiverCantonContractAdapter,
      CAPSULE_INTERFACE,
      [
        makeCapsContract(STALE_CAPSULE_ID, 1, CAPS_OLD_AGE_MS),
        makeCapsContract("capsule-2", 2, 0),
        makeCapsContract(LATEST_CAPSULE_ID, POINTER_ROUND_NUMBER, 0),
      ],
      POINTER_ROUND_NUMBER
    );

    await sut.run();
    const [[, [command]]] = exerciseChoices.mock.calls;

    expect(command).toEqual({
      templateId: `${Defs.capsCapsuleArchiverId}:${CAPSULE_ARCHIVER_TEMPLATE}`,
      contractId: CAPS_ARCHIVER_ID,
      choice: ARCHIVE_CHOICE,
      choiceArgument: {
        actor: CAPS_OPERATOR_PARTY_ID,
        latest: LATEST_CAPSULE_ID,
        capsules: [STALE_CAPSULE_ID],
      },
    });
  });
});
