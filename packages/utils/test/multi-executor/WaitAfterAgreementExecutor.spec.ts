import { WaitAfterAgreementExecutor } from "../../src/multi-executor";
import { MockClient } from "./MockClient";

const QUORUM = 2;
const WAIT_AFTER_AGREEMENT_MS = 100;
const SINGLE_ATTEMPT_RETRY_CONFIG = { maxRetries: 1 };
const WITHIN_WAIT_MS = 50;
const AFTER_WAIT_MS = 200;
const ARG = "fees";
const FN_NAME = "someAsyncFunction";
const FIRST_IDENT = 1;
const LATER_IDENT = 2;
const FIRST_AGREED = `${FIRST_IDENT}#${ARG}`;
const LATER_AGREED = `${LATER_IDENT}#${ARG}`;
const THIRD_IDENT = 3;
const THIRD_RESULT = `${THIRD_IDENT}#${ARG}`;
const WAIT_CASES = [
  {
    name: "the later agreement with more votes when every RPC answers within the wait",
    fourthMs: WITHIN_WAIT_MS,
    fifthMs: WITHIN_WAIT_MS,
    expected: LATER_AGREED,
  },
  {
    name: "the higher agreement when both agreements have the same votes at the end of the wait",
    fourthMs: WITHIN_WAIT_MS,
    fifthMs: AFTER_WAIT_MS,
    expected: LATER_AGREED,
  },
  {
    name: "the first agreement when the fourth RPC answers after the wait",
    fourthMs: AFTER_WAIT_MS,
    fifthMs: AFTER_WAIT_MS,
    expected: FIRST_AGREED,
  },
];
const RPC_ERRORS = [new Error("first rpc is down"), new Error("second rpc is down")];
const ALL_RPCS_FAILED_MESSAGE = `All ${RPC_ERRORS.length} calls failed`;

describe("WaitAfterAgreementExecutor", () => {
  let sut: WaitAfterAgreementExecutor<string>;

  beforeEach(() => {
    sut = new StringWaitAfterAgreementExecutor(
      QUORUM,
      undefined,
      WAIT_AFTER_AGREEMENT_MS,
      SINGLE_ATTEMPT_RETRY_CONFIG
    );
  });

  for (const { name, fourthMs, fifthMs, expected } of WAIT_CASES) {
    it(`returns ${name}`, async () => {
      const clients = [
        new MockClient(FIRST_IDENT, 0),
        new MockClient(FIRST_IDENT, 0),
        new MockClient(LATER_IDENT, WITHIN_WAIT_MS),
        new MockClient(LATER_IDENT, fourthMs),
        new MockClient(LATER_IDENT, fifthMs),
      ];
      const functions = clients.map((client, index) => ({
        fn: () => client.someAsyncFunction(ARG),
        index,
        name: FN_NAME,
      }));

      expect(await sut.execute(functions)).toBe(expected);
    });
  }

  it("throws the errors of every RPC when all of them fail", async () => {
    const functions = RPC_ERRORS.map((error, index) => ({
      fn: () => Promise.reject(error),
      index,
      name: FN_NAME,
    }));

    await expect(sut.execute(functions)).rejects.toMatchObject({
      errors: [{ message: ALL_RPCS_FAILED_MESSAGE, errors: RPC_ERRORS }],
    });
  });

  it("takes the agreement of two of three RPCs, not the higher result", () => {
    const results = [FIRST_AGREED, LATER_AGREED, FIRST_AGREED];

    expect(sut.aggregate(results, results.length)).toBe(FIRST_AGREED);
  });

  it("takes the higher agreement even when the other one has more votes", () => {
    const results = [LATER_AGREED, LATER_AGREED, FIRST_AGREED, FIRST_AGREED, FIRST_AGREED];

    expect(sut.aggregate(results, results.length)).toBe(LATER_AGREED);
  });

  it("takes the median of the last attempt when no RPCs agree", async () => {
    const functions = [THIRD_RESULT, FIRST_AGREED, LATER_AGREED].map((result, index) => ({
      fn: () => Promise.resolve(result),
      index,
      name: FN_NAME,
    }));

    expect(await sut.execute(functions)).toBe(LATER_AGREED);
  });
});

class StringWaitAfterAgreementExecutor extends WaitAfterAgreementExecutor<string> {
  protected override isHigher(result: string, other: string) {
    return result > other;
  }

  protected override getMedian(results: string[]) {
    return [...results].sort()[Math.floor(results.length / 2)];
  }
}
