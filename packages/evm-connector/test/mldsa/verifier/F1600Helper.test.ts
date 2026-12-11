import { Web3Provider } from "@ethersproject/providers";
import { keccak256 } from "@redstone-finance/signing";
import { RedstoneCommon } from "@redstone-finance/utils";
import { expect } from "chai";
import { readFileSync } from "fs";
import hre from "hardhat";
import { hardhatContractFactory, hardhatProvider } from "../../hre-utils.js";

const TEXT_ENCODING = "utf8";
const DEPLOYED_HELPER_RUNTIME = `0x${readFileSync(new URL("../f1600_170.hex", import.meta.url), TEXT_ENCODING).trim()}`;
const DEPLOYED_HELPER_ADDRESS = "0x00000000000000000000000000000000000f1600";
const LANE_COUNT = 25;
const WORD_BS = 32;
const LANE_BS = 8;
const HASH_BS = 32;
const RAW_STATE_BS = LANE_COUNT * WORD_BS;
const SHAKE256_OUTPUT_BS = 136;
const RANDOM_STATE_COUNT = 50;
const CHAINED_PERMUTATION_COUNT = 20;
const MESSAGE_LENGTHS = [0, 1, 135, 136, 137, 271, 272, 273, 500, 799, 801, 1000, 1087, 1088, 1089];
const EMPTY_MESSAGE = "0x";
const SHAKE256_EMPTY_MESSAGE_PREFIX =
  "0x46b9dd2b0ba88d13233b3feb743eeb243fcd52ea62b81b82b50c27646ed5762f";

describe("F1600Helper", function () {
  let provider: Web3Provider;
  let sut: string;

  beforeEach(async () => {
    provider = await hardhatProvider(hre);
    await provider.send("hardhat_setCode", [DEPLOYED_HELPER_ADDRESS, DEPLOYED_HELPER_RUNTIME]);
    sut = (await (await hardhatContractFactory(hre, "F1600Helper")).deploy()).address;
  });

  it("permutes random 64-bit lanes and full words like the deployed helper", async () => {
    for (let index = 0; index < RANDOM_STATE_COUNT; index++) {
      const words = pseudoRandomBytes(`state-${index}`, RAW_STATE_BS);
      await expectSameOutput(RedstoneCommon.hexlify(words), RAW_STATE_BS);
      await expectSameOutput(RedstoneCommon.hexlify(lanesInWords(words)), RAW_STATE_BS);
    }
  });

  it(`permutes a state ${CHAINED_PERMUTATION_COUNT} times in a row like the deployed helper`, async () => {
    let state = RedstoneCommon.hexlify(lanesInWords(pseudoRandomBytes("chained", RAW_STATE_BS)));
    for (let round = 0; round < CHAINED_PERMUTATION_COUNT; round++) {
      state = await expectSameOutput(state, RAW_STATE_BS);
    }
  });

  it("hashes messages around the 136-byte rate like the deployed helper", async () => {
    for (const length of MESSAGE_LENGTHS) {
      const message = pseudoRandomBytes(`message-${length}`, length);
      await expectSameOutput(RedstoneCommon.hexlify(message), SHAKE256_OUTPUT_BS);
    }
  });

  it("hashes the empty message to the SHAKE256 known answer", async () => {
    const output = await provider.call({ to: sut, data: EMPTY_MESSAGE });

    expect(RedstoneCommon.hexlify(RedstoneCommon.arrayify(output).subarray(0, HASH_BS))).to.equal(
      SHAKE256_EMPTY_MESSAGE_PREFIX
    );
  });

  async function expectSameOutput(data: string, outputBs: number) {
    const deployedOutput = await provider.call({ to: DEPLOYED_HELPER_ADDRESS, data });
    const output = await provider.call({ to: sut, data });

    expect(RedstoneCommon.arrayify(output).length).to.equal(outputBs);
    expect(output).to.equal(deployedOutput);

    return output;
  }

  function pseudoRandomBytes(label: string, length: number) {
    const bytes = new Uint8Array(length);
    let block = keccak256(RedstoneCommon.formatBytes32String(label));
    for (let offset = 0; offset < length; offset += HASH_BS) {
      bytes.set(block.subarray(0, length - offset), offset);
      block = keccak256(block);
    }

    return bytes;
  }

  function lanesInWords(words: Uint8Array) {
    const lanes = new Uint8Array(words.length);
    for (let offset = WORD_BS - LANE_BS; offset < words.length; offset += WORD_BS) {
      lanes.set(words.subarray(offset, offset + LANE_BS), offset);
    }

    return lanes;
  }
});
