import { consts } from "@redstone-finance/protocol";
import chai, { expect } from "chai";
import chaiAsPromised from "chai-as-promised";
import { MockWrapper, type WrappableContract } from "../../src/index.js";
import { mockNumericPackages } from "../tests-common.js";

chai.use(chaiAsPromised);

type ValueReader = { getValueForDataFeedId(dataFeedId: string): Promise<unknown> };

const TARGET = "0x" + "1".repeat(40);
const ORIGINAL_DATA = "0x1234";
const DATA_FEED_ID = "0x00";
const REDSTONE_MARKER = consts.REDSTONE_MARKER_HEX.replace("0x", "");

describe("wrapContract (v5/v6 abstraction path)", () => {
  it("appends the redstone payload to populateTransaction data and preserves the tx", async () => {
    const wrapper = new MockWrapper(mockNumericPackages);
    const populatable: WrappableContract = {
      populateTransaction: {
        getValueForDataFeedId: () => Promise.resolve({ to: TARGET, data: ORIGINAL_DATA }),
      },
    };

    const wrapped = wrapper.overwriteEthersContract(populatable);

    const tx = await wrapped.populateTransaction.getValueForDataFeedId(DATA_FEED_ID);
    const expectedPayload = await wrapper.getBytesDataForAppending();

    expect(tx.to).to.equal(TARGET);
    expect(tx.data).to.equal(ORIGINAL_DATA + expectedPayload);
    expect(tx.data?.endsWith(REDSTONE_MARKER)).to.equal(true);
  });

  it("reads through callStaticWithData with the function name, arguments and redstone payload", async () => {
    const wrapper = new MockWrapper(mockNumericPackages);
    const readable = {
      callStatic: <ValueReader>{},
      callStaticWithData: (functionName: string, args: unknown[], dataToAppend: string) =>
        Promise.resolve({ functionName, args, dataToAppend }),
    };

    const wrapped = wrapper.overwriteEthersContract(readable);

    const result = await wrapped.callStaticWithData.getValueForDataFeedId(DATA_FEED_ID);

    expect(result).to.deep.equal({
      functionName: "getValueForDataFeedId",
      args: [DATA_FEED_ID],
      dataToAppend: await wrapper.getBytesDataForAppending(),
    });
  });

  it("rejects callStaticWithData on a contract without it", async () => {
    const wrapped = new MockWrapper(mockNumericPackages).overwriteEthersContract({
      callStatic: <ValueReader>{},
    });

    await expect(wrapped.callStaticWithData.getValueForDataFeedId(DATA_FEED_ID)).to.be.rejectedWith(
      "callStaticWithData.getValueForDataFeedId needs a contract with callStaticWithData"
    );
  });
});
