import { FallbackExecutor } from "../../src/multi-executor";

const FUNCTION_NAME = "call";
const REJECTED_DESCRIPTION = "https://rpc-rejected.example.com";
const ELIGIBLE_DESCRIPTION = "https://rpc-eligible.example.com";
const REJECTED_VALUE = "0xrejected";
const ELIGIBLE_VALUE = "0xeligible";

describe("FallbackExecutor", () => {
  let sut: FallbackExecutor<string>;

  beforeEach(() => {
    sut = new FallbackExecutor<string>();
  });

  it("skips a function its eligibility rejects", async () => {
    const result = await sut.execute([
      {
        name: FUNCTION_NAME,
        index: 0,
        description: REJECTED_DESCRIPTION,
        isEligible: (description) => description !== REJECTED_DESCRIPTION,
        fn: () => Promise.resolve(REJECTED_VALUE),
      },
      {
        name: FUNCTION_NAME,
        index: 1,
        description: ELIGIBLE_DESCRIPTION,
        fn: () => Promise.resolve(ELIGIBLE_VALUE),
      },
    ]);

    expect(result).toBe(ELIGIBLE_VALUE);
  });
});
