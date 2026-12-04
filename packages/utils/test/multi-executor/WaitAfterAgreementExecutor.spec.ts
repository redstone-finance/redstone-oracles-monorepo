import { WaitAfterAgreementExecutor } from "../../src/multi-executor";
import { MockClient } from "./MockClient";

const QUORUM = 2;
const RESOLVE_UNAGREED = true;
const WAIT_AFTER_AGREEMENT_MS = 100;
const WITHIN_WAIT_MS = 50;
const AFTER_WAIT_MS = 200;
const ARG = "fees";
const FIRST_IDENT = 1;
const LATER_IDENT = 2;
const FIRST_AGREED = `${FIRST_IDENT}#${ARG}`;
const LATER_AGREED = `${LATER_IDENT}#${ARG}`;
const WAIT_CASES = [
  {
    name: "the later agreement with more votes when every RPC answers within the wait",
    fourthMs: WITHIN_WAIT_MS,
    fifthMs: WITHIN_WAIT_MS,
    expected: LATER_AGREED,
  },
  {
    name: "no agreement when both agreements have the same votes at the end of the wait",
    fourthMs: WITHIN_WAIT_MS,
    fifthMs: AFTER_WAIT_MS,
    expected: undefined,
  },
  {
    name: "the first agreement when the fourth RPC answers after the wait",
    fourthMs: AFTER_WAIT_MS,
    fifthMs: AFTER_WAIT_MS,
    expected: FIRST_AGREED,
  },
];

describe("WaitAfterAgreementExecutor", () => {
  let sut: WaitAfterAgreementExecutor<string>;

  beforeEach(() => {
    sut = new WaitAfterAgreementExecutor<string>(
      QUORUM,
      undefined,
      RESOLVE_UNAGREED,
      WAIT_AFTER_AGREEMENT_MS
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
        name: "someAsyncFunction",
      }));

      expect(await sut.execute(functions)).toBe(expected);
    });
  }
});
