import hardhatMocha from "@nomicfoundation/hardhat-mocha";
import { defineConfig } from "hardhat/config";
import { type EdrNetworkUserConfig } from "hardhat/types/config";

const SIMULATED_NETWORK = {
  type: "edr-simulated",
  blockGasLimit: 0x1fffffffffffff,
  transactionGasCap: false,
} satisfies EdrNetworkUserConfig;

export default defineConfig({
  plugins: [hardhatMocha],
  solidity: {
    compilers: [
      {
        version: "0.8.17",
        settings: {
          optimizer: {
            enabled: true,
            runs: 10000, // it slightly increases gas for contract deployment but decreases for user interactions
          },
        },
      },
    ],
    overrides: {
      ...Object.fromEntries(
        [
          "MLDSAPrecompileShim.sol",
          "zknox/InterfaceVerifier/IVerifier.sol",
          "zknox/ZKNOX_NTT_dilithium_dot.sol",
          "zknox/ZKNOX_NTT_dilithium_mont.sol",
          "zknox/ZKNOX_dilithium_phase_hint.sol",
          "zknox/ZKNOX_dilithium_utils.sol",
          "zknox/ZKNOX_shake_compact.sol",
          "zknox/ZKNOX_shake_fast.sol",
          "zknox/dilithium44/ZKNOX_dilithium44.sol",
          "zknox/dilithium44/ZKNOX_dilithium44_core_dot.sol",
          "zknox/dilithium44/ZKNOX_dilithium44_core_packed.sol",
          "zknox/dilithium65/ZKNOX_dilithium65_core_packed.sol",
        ].map((file) => [
          `contracts/mldsa/verifier/${file}`,
          {
            version: "0.8.30",
            settings: {
              evmVersion: "cancun",
              viaIR: true,
              optimizer: { enabled: true, runs: 1_000_000 },
            },
          },
        ])
      ),
      "contracts/mldsa/verifier/F1600HelperRuntime.sol": {
        version: "0.8.39",
        settings: {
          evmVersion: "cancun",
          viaIR: true,
          optimizer: { enabled: true, runs: 20_000 },
          metadata: { bytecodeHash: "none" },
        },
      },
      "contracts/mldsa/verifier/F1600Helper.sol": {
        version: "0.8.30",
        settings: {
          evmVersion: "cancun",
          optimizer: { enabled: true, runs: 10_000 },
        },
      },
    },
  },
  test: {
    mocha: {
      timeout: 300_000, // 300 seconds
    },
  },
  networks: {
    default: SIMULATED_NETWORK,
  },
});
