import { RedstoneCommon } from "@redstone-finance/utils";
import { expect } from "chai";
import { readFileSync } from "fs";
import hre from "hardhat";
import { expectCustomError } from "../../assertions.js";
import { deployContract } from "../../commons.js";
import { hardhatContractFactory, hardhatProvider } from "../../hre-utils.js";

const TEXT_ENCODING = "utf8";
const RUNTIME_FILE = new URL("../f1600_170.hex", import.meta.url);
const RUNTIME_HEX = `0x${readFileSync(RUNTIME_FILE, TEXT_ENCODING).trim()}`;
const CONTRACT_NAME = "F1600HelperRuntime";
const CHANGED_BYTE_INDEX = 0;
const BYTE_FLIP = 1;

describe(CONTRACT_NAME, function () {
  it("installs the pinned helper runtime as the contract code", async () => {
    const { address } = await deployContract(hre, CONTRACT_NAME, RUNTIME_HEX);
    const provider = await hardhatProvider(hre);

    expect(await provider.getCode(address)).to.equal(RUNTIME_HEX);
  });

  it("reverts with BadHelper on a changed runtime byte", async () => {
    const factory = await hardhatContractFactory(hre, CONTRACT_NAME);
    const changedRuntime = RedstoneCommon.arrayify(RUNTIME_HEX);
    changedRuntime[CHANGED_BYTE_INDEX] ^= BYTE_FLIP;

    await expectCustomError(factory, "BadHelper", () => factory.deploy(changedRuntime));
  });
});
