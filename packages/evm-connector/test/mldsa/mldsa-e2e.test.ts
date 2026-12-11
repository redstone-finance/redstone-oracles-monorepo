import { BigNumber } from "@ethersproject/bignumber";
import { Contract } from "@ethersproject/contracts";
import { Web3Provider } from "@ethersproject/providers";
import {
  consts,
  DataPackage,
  DataPoint,
  NumericDataPoint,
  utils,
} from "@redstone-finance/protocol";
import { keccak256 } from "@redstone-finance/signing";
import {
  ALG_TYPE_MLDSA,
  mldsaPublicKeyFromSeed,
  mldsaSignDigest,
} from "@redstone-finance/signing/mldsa";
import { MathUtils, RedstoneCommon } from "@redstone-finance/utils";
import { expect } from "chai";
import { readFileSync } from "fs";
import hre from "hardhat";
import { MOCK_PRIVATE_KEYS } from "../../src/index.js";
import { hardhatContractFactory, hardhatProvider } from "../hre-utils.js";

interface MLDSAKey {
  seed: Uint8Array;
  expandedPubKey: string;
  pubKeyHash: string;
}

interface KnownAnswer {
  expandedPubKey: string;
  msgHash: string;
  signature: string;
}

interface GasRow {
  name: string;
  executionGas: number;
  calldataBytes: number;
  calldataGas: number;
  txGasStandard: number;
  txGasEip7976Floor: number;
  txGasUsedOnHardhat: number | string;
}

const VERIFY_MLDSA = "0x0000000000000000000000000000000000000012";
const EIP8051_PRECOMPILE_GAS = 4500;
const EIP2780_ZERO_VALUE_CALL_GAS = 15000;
const EIP7976_FLOOR_GAS_PER_CALLDATA_BYTE = 64;
const ACCEPT_ALL_PRECOMPILE_CODE = "0x600160005260206000f3";
const ACCEPT_ALL_PRECOMPILE_EXEC_GAS = 18;
const COLD_MINUS_WARM_ACCOUNT_ACCESS = 2600 - 100;
const UNSUPPORTED_ALG_TYPE = "0xd2";
const TEXT_ENCODING = "utf8";
const F1600_HELPER_RUNTIME = `0x${readFileSync(new URL("./f1600_170.hex", import.meta.url), TEXT_ENCODING).trim()}`;
const MLDSA_REDSTONE_MARKER_HEX = "0x010002ed57011e0000";
const DATA_FEED_ID = "ETH";
const KNOWN_ANSWER = <KnownAnswer>(
  JSON.parse(readFileSync(new URL("./mldsa44-known-answer.json", import.meta.url), TEXT_ENCODING))
);
const NO_EXTRA_ENTROPY = false;
const VALID_SIGNATURE_RESULT = 1;
const INVALID_SIGNATURE_RESULT = 0;
const MLDSA_Q = 8380417;
const FIRST_KEY_FIELD_OFFSET = 60;
const GET_VALUE_METHOD = "getValueForDataFeedId";
const GET_VALUES_METHOD = "getValuesForDataFeedIds";
const SHIM_NAMES = ["MLDSAPrecompileShim"];
const MLDSA_CONSUMER_NAME = "SampleRedstoneConsumerMLDSANumericMock";
const SIGNER_THRESHOLDS = [1, 3];
const FIRST_SIGNER_INDEX = 0;
const UNKNOWN_SIGNER_INDEX = 5;
const EMPTY_CODE = "0x";
const INVALID_SIGNATURE_ERROR = "InvalidMLDSASignature";
const OTHER_DATA_FEED_ID = "BTC";
const OTHER_DATA_FEED_VALUE = 1000;
const OTHER_DATA_FEED_SIGNER_INDEX = 4;
const SHORT_VALUE_BS = 8;
const TIMESTAMP_SHIFT_MS = 1000;
const STALE_TIMESTAMP_SHIFT_MS = 4 * 60 * 1000;
const FUTURE_TIMESTAMP_SHIFT_MS = 2 * 60 * 1000;
const INVALID_TIMESTAMPS = [
  {
    name: "stale",
    toTimestampMs: (nowMs: number) => nowMs - STALE_TIMESTAMP_SHIFT_MS,
    errorName: "TimestampIsTooOld",
  },
  {
    name: "future",
    toTimestampMs: (nowMs: number) => nowMs + FUTURE_TIMESTAMP_SHIFT_MS,
    errorName: "TimestampFromTooLongFuture",
  },
  { name: "zero", toTimestampMs: () => 0, errorName: "DataTimestampCannotBeZero" },
];
const REJECTED_VERIFIER_CODES = [
  { name: "the chain has no EIP-8051 precompile", code: EMPTY_CODE },
  { name: "the verifier returns 64 bytes", code: "0x600160005260406000f3" },
];
const SSTORE2_STOP_BYTE = "0x00";
const ALG_TYPE_BS = 1;
const C_TILDE_BS = 32;
const MLDSA_SIG_BS = 2420;
const BYTE_MASK = 0xff;
const CORRUPTED_SIGNATURE_PARTS = [
  { part: "cTilde", signatureByteIndex: 0 },
  { part: "z", signatureByteIndex: C_TILDE_BS },
  { part: "h", signatureByteIndex: MLDSA_SIG_BS - 1 },
];
const TEST_CASES = SHIM_NAMES.flatMap((shimName) =>
  SIGNER_THRESHOLDS.map((threshold) => ({ shimName, threshold }))
);
const GAS_ROWS = new Map<number, Map<string, GasRow>>();

describe("ML-DSA (EIP-8051) RedStone consumer - e2e", function () {
  after(() => {
    for (const [threshold, rows] of GAS_ROWS) {
      console.log(`gas, ${threshold} signer(s)`);
      console.table([...rows.values()]);
    }
  });

  for (const { shimName, threshold } of TEST_CASES) {
    describe(`${shimName}, ${threshold} signer(s)`, function () {
      const values = [41, 42, 43].slice(0, threshold);
      let provider: Web3Provider;
      let keys: MLDSAKey[];
      let signers: MLDSAKey[];
      let unauthorisedKey: MLDSAKey;
      let consumer: Contract;
      let gasMeter: Contract;
      let shimCode: string;
      let timestampMs: number;
      let pointers: string[];

      before(async () => {
        provider = await hardhatProvider(hre);
        keys = [0, 1, 2, 3, 4].map(mldsaKeygen);
        signers = keys.slice(0, threshold);
        unauthorisedKey = mldsaKeygen(99);

        pointers = [];
        for (const key of keys) {
          pointers.push(await deployRawCode(hexConcat([SSTORE2_STOP_BYTE, key.expandedPubKey])));
        }
        consumer = await (
          await hardhatContractFactory(hre, MLDSA_CONSUMER_NAME)
        ).deploy(pointers, threshold);
        gasMeter = await (await hardhatContractFactory(hre, "GasMeter")).deploy();

        const f1600Helper = await deployRawCode(F1600_HELPER_RUNTIME);
        const verifier = await (
          await hardhatContractFactory(hre, "ZKNOX_dilithium44")
        ).deploy(f1600Helper);
        const shim = await (await hardhatContractFactory(hre, shimName)).deploy(verifier.address);
        shimCode = await provider.getCode(shim.address);
        await setPrecompileCode(shimCode);

        timestampMs = (await provider.getBlock("latest")).timestamp * 1000;
      });

      it(`verifies ${threshold} ML-DSA signature(s) and returns the median`, async () => {
        expect(await callConsumer(packages(signers))).to.equal(MathUtils.getMedian(values));
      });

      it(`accepts any ${threshold} of 5 authorised signers and ignores extra packages`, async () => {
        const vals = [10, 20, 30, 40, 50];
        const subset = [keys[4], keys[2], keys[0]].slice(0, threshold);
        expect(await callConsumer(packages(subset, vals))).to.equal(
          MathUtils.getMedian(vals.slice(0, threshold))
        );
        expect(await callConsumer(packages(keys, vals))).to.equal(
          MathUtils.getMedian(vals.slice(5 - threshold))
        );
      });

      it("skips a package of another data feed", async () => {
        const otherFeedPackage = signedPackage(
          keys[OTHER_DATA_FEED_SIGNER_INDEX],
          dataPackage(OTHER_DATA_FEED_VALUE, timestampMs, OTHER_DATA_FEED_ID)
        );
        expect(await callConsumer([...packages(signers), otherFeedPackage])).to.equal(
          MathUtils.getMedian(values)
        );
      });

      it(`reads values of ${SHORT_VALUE_BS} bytes`, async () => {
        const shortValuePackages = signers.map((key, i) =>
          signedPackage(key, dataPackage(values[i], timestampMs, DATA_FEED_ID, SHORT_VALUE_BS))
        );
        expect(await callConsumer(shortValuePackages)).to.equal(MathUtils.getMedian(values));
      });

      it("reverts on tampered value", async () => {
        const pkgs = packages(signers);
        const { sigInfo } = mldsaDataPackage(keys[0], dataPackage(values[0], timestampMs));
        pkgs[0] = hexConcat([signableDataPackage(values[0] + 1, timestampMs), sigInfo]);
        await expectRevert(pkgs, INVALID_SIGNATURE_ERROR);
      });

      it("reverts on a signature presented under another authorised signer's pubKeyHash", async () => {
        const pkgs = packages(signers);
        const { signable, sigInfo } = mldsaDataPackage(
          keys[3],
          dataPackage(values[0], timestampMs)
        );
        pkgs[0] = hexConcat([signable, sigInfo.slice(0, -40), keys[0].pubKeyHash]);
        await expectRevert(pkgs, INVALID_SIGNATURE_ERROR);
      });

      it("reverts for unauthorised signer", async () => {
        await expectRevert(packages([...signers.slice(1), unauthorisedKey]), "SignerNotAuthorised");
      });

      it(`reverts with fewer than ${threshold} unique signer(s)`, async () => {
        const pkgs = threshold === 1 ? [] : packages(Array<MLDSAKey>(threshold).fill(keys[0]));
        await expectRevert(pkgs, "InsufficientNumberOfUniqueSigners");
      });

      it("reverts on non-ML-DSA algorithm type", async () => {
        const pkgs = packages(signers);
        const sigInfoStart = hexDataLength(signableDataPackage(values[0], timestampMs));
        pkgs[0] = hexConcat([
          pkgs[0].slice(0, 2 + 2 * sigInfoStart),
          UNSUPPORTED_ALG_TYPE,
          "0x" + pkgs[0].slice(4 + 2 * sigInfoStart),
        ]);
        await expectRevert(pkgs, "UnsupportedSignatureAlgorithm");
      });

      for (const { part, signatureByteIndex } of CORRUPTED_SIGNATURE_PARTS) {
        it(`reverts on a corrupted ${part} part of the signature`, async () => {
          const pkgs = packages(signers);
          const { signable, sigInfo } = mldsaDataPackage(
            keys[0],
            dataPackage(values[0], timestampMs)
          );
          const corruptedSigInfo = RedstoneCommon.arrayify(sigInfo);
          corruptedSigInfo[ALG_TYPE_BS + signatureByteIndex] ^= BYTE_MASK;
          pkgs[0] = hexConcat([signable, RedstoneCommon.hexlify(corruptedSigInfo)]);
          await expectRevert(pkgs, INVALID_SIGNATURE_ERROR);
        });
      }

      it("reverts on data packages with different timestamps", async () => {
        const shiftedPackages = packages(
          [keys[threshold]],
          values,
          timestampMs + TIMESTAMP_SHIFT_MS
        );
        await expectRevert([...packages(signers), ...shiftedPackages], "TimestampsMustBeEqual");
      });

      for (const { name, toTimestampMs, errorName } of INVALID_TIMESTAMPS) {
        it(`reverts on a ${name} timestamp`, async () => {
          await expectRevert(packages(signers, values, toTimestampMs(timestampMs)), errorName);
        });
      }

      it("reverts on a multi-point data package", async () => {
        const pkgs = packages(signers);
        const { sigInfo } = mldsaDataPackage(keys[0], dataPackage(values[0], timestampMs));
        const [dataPoint] = dataPackage(values[0], timestampMs).dataPoints;
        const multiPointPackage = new DataPackage(
          [dataPoint, new DataPoint(OTHER_DATA_FEED_ID, dataPoint.value)],
          timestampMs,
          DATA_FEED_ID
        );
        pkgs[0] = hexConcat([RedstoneCommon.hexlify(multiPointPackage.toBytes()), sigInfo]);
        await expectRevert(pkgs, "OnlySingleDataPointPackagesSupported");
      });

      it("reverts when two data feeds are requested", async () => {
        const data = hexConcat([
          consumer.interface.encodeFunctionData(GET_VALUES_METHOD, [
            [DATA_FEED_ID, OTHER_DATA_FEED_ID].map((dataFeedId) =>
              utils.convertStringToBytes32(dataFeedId)
            ),
          ]),
          redstonePayload(packages(signers)),
        ]);
        await expectCallRevert(data, "OnlySingleDataFeedSupported");
      });

      it("accepts the ETHDILITHIUM known-answer signature of a 32-byte hash", async () => {
        expect(await verifyKnownAnswer(KNOWN_ANSWER.expandedPubKey)).to.equal(
          VALID_SIGNATURE_RESULT
        );
      });

      it("rejects the known-answer key with q added to one of its fields", async () => {
        const key = RedstoneCommon.arrayify(KNOWN_ANSWER.expandedPubKey);
        const view = new DataView(key.buffer, key.byteOffset, key.byteLength);
        view.setUint32(FIRST_KEY_FIELD_OFFSET, view.getUint32(FIRST_KEY_FIELD_OFFSET) + MLDSA_Q);

        expect(await verifyKnownAnswer(RedstoneCommon.hexlify(key))).to.equal(
          INVALID_SIGNATURE_RESULT
        );
      });

      it("reverts on the secp256k1 RedStone marker", async () => {
        await expectRevert(
          packages(signers),
          "CalldataMustHaveValidPayload",
          consts.REDSTONE_MARKER_HEX
        );
      });

      for (const { name, code } of REJECTED_VERIFIER_CODES) {
        it(`reverts when ${name}`, async () => {
          await setPrecompileCode(code);
          try {
            await expectRevert(packages(signers), INVALID_SIGNATURE_ERROR);
          } finally {
            await setPrecompileCode(shimCode);
          }
        });
      }

      it("reverts when a signer's public key pointer holds no code", async () => {
        const pointer = <string>(
          await consumer.callStatic.getMLDSAPublicKeyPointer(FIRST_SIGNER_INDEX)
        );
        const pointerCode = await provider.getCode(pointer);
        await setCode(pointer, EMPTY_CODE);
        try {
          await expectRevert(packages(signers), "MLDSAPublicKeyMismatch");
        } finally {
          await setCode(pointer, pointerCode);
        }
      });

      it("reverts on a public key pointer index past the 5 signers", async () => {
        await expectCallRevert(
          consumer.interface.encodeFunctionData("getMLDSAPublicKeyPointer", [UNKNOWN_SIGNER_INDEX]),
          "UnknownSignerIndex"
        );
      });

      it("reverts on deploying the sample with a pointer that holds no key", async () => {
        const notAKeyPointer = await deployRawCode(SSTORE2_STOP_BYTE);
        const factory = await hardhatContractFactory(hre, MLDSA_CONSUMER_NAME);
        const { data } = factory.getDeployTransaction(
          [notAKeyPointer, ...pointers.slice(1)],
          threshold
        );
        const revertData = await provider.call({ data });
        expect(consumer.interface.parseError(revertData).name).to.equal(
          "InvalidMLDSAPublicKeyPointer"
        );
      });

      it(`gas: ${threshold} signer(s) - secp256k1 vs ML-DSA (EIP-8051 precompile estimate)`, async () => {
        const ecdsaConsumer = await (
          await hardhatContractFactory(hre, "SampleRedstoneConsumerNumericThresholdMock")
        ).deploy(threshold);
        const ecdsaPackages = MOCK_PRIVATE_KEYS.slice(0, threshold).map((k, i) =>
          RedstoneCommon.hexlify(dataPackage(values[i], timestampMs).sign(k).toBytes())
        );
        const mldsaPackages = packages(signers);

        const ecdsa = await measureExecutionGas(
          ecdsaConsumer,
          ecdsaPackages,
          consts.REDSTONE_MARKER_HEX
        );
        const ecdsaTx = await sendTx(ecdsaConsumer, ecdsaPackages, consts.REDSTONE_MARKER_HEX);

        const solidityVerifier = await measureExecutionGas(consumer, mldsaPackages);

        await setPrecompileCode(ACCEPT_ALL_PRECOMPILE_CODE);
        let stub, stubTx;
        try {
          stub = await measureExecutionGas(consumer, mldsaPackages);
          stubTx = await sendTx(consumer, mldsaPackages);
        } finally {
          await setPrecompileCode(shimCode);
        }
        const precompileAdjustment =
          threshold * (EIP8051_PRECOMPILE_GAS - ACCEPT_ALL_PRECOMPILE_EXEC_GAS) -
          COLD_MINUS_WARM_ACCOUNT_ACCESS;
        const mldsaExec = stub.gasUsed + precompileAdjustment;
        const mldsaTx = stubTx + precompileAdjustment;

        const row = (name: string, exec: number, data: string, tx?: number) => {
          const cd = calldataGas(data);

          return {
            name,
            executionGas: exec,
            calldataBytes: hexDataLength(data),
            calldataGas: cd.standard,
            txGasStandard: EIP2780_ZERO_VALUE_CALL_GAS + cd.standard + exec,
            txGasEip7976Floor: EIP2780_ZERO_VALUE_CALL_GAS + cd.eip7976Floor,
            txGasUsedOnHardhat: tx ?? "-",
          };
        };
        const rows = GAS_ROWS.get(threshold) ?? new Map<string, GasRow>();
        for (const gasRow of [
          row("secp256k1 (existing)", ecdsa.gasUsed, ecdsa.data, ecdsaTx),
          row("ML-DSA, EIP-8051 precompile (est.)", mldsaExec, stub.data, mldsaTx),
          row(`ML-DSA, ${shimName}`, solidityVerifier.gasUsed, solidityVerifier.data),
        ]) {
          rows.set(gasRow.name, gasRow);
        }
        GAS_ROWS.set(threshold, rows);
      });

      async function verifyKnownAnswer(expandedPubKey: string) {
        const result = await provider.call({
          to: VERIFY_MLDSA,
          data: hexConcat([KNOWN_ANSWER.msgHash, KNOWN_ANSWER.signature, expandedPubKey]),
        });

        return BigNumber.from(result).toNumber();
      }

      async function setCode(address: string, code: string) {
        await provider.send("hardhat_setCode", [address, code]);
      }

      async function setPrecompileCode(code: string) {
        await setCode(VERIFY_MLDSA, code);
      }

      async function deployRawCode(code: string) {
        const initCode = hexConcat([
          "0x61",
          uintBytes(hexDataLength(code), 2),
          "0x80600c6000396000f3",
          code,
        ]);
        const tx = await provider.getSigner().sendTransaction({ data: initCode });

        return (await tx.wait()).contractAddress;
      }

      function wrappedCalldata(
        contract: Contract,
        method: string,
        dataPackages: string[],
        marker = MLDSA_REDSTONE_MARKER_HEX
      ) {
        return hexConcat([
          contract.interface.encodeFunctionData(method, [
            utils.convertStringToBytes32(DATA_FEED_ID),
          ]),
          redstonePayload(dataPackages, marker),
        ]);
      }

      function redstonePayload(dataPackages: string[], marker = MLDSA_REDSTONE_MARKER_HEX) {
        return hexConcat([
          ...dataPackages,
          uintBytes(dataPackages.length, consts.DATA_PACKAGES_COUNT_BS),
          uintBytes(0, consts.UNSIGNED_METADATA_BYTE_SIZE_BS),
          marker,
        ]);
      }

      async function callConsumer(dataPackages: string[]) {
        const data = wrappedCalldata(consumer, GET_VALUE_METHOD, dataPackages);

        return BigNumber.from(await provider.call({ to: consumer.address, data }))
          .div(10 ** consts.DEFAULT_NUM_VALUE_DECIMALS)
          .toNumber();
      }

      async function expectRevert(
        dataPackages: string[],
        errorName: string,
        marker = MLDSA_REDSTONE_MARKER_HEX
      ) {
        await expectCallRevert(
          wrappedCalldata(consumer, GET_VALUE_METHOD, dataPackages, marker),
          errorName
        );
      }

      async function expectCallRevert(data: string, errorName: string) {
        const revertData = await provider.call({ to: consumer.address, data });
        expect(consumer.interface.parseError(revertData).name).to.equal(errorName);
      }

      async function measureExecutionGas(
        contract: Contract,
        dataPackages: string[],
        marker = MLDSA_REDSTONE_MARKER_HEX
      ) {
        const data = wrappedCalldata(contract, GET_VALUE_METHOD, dataPackages, marker);
        const [gasUsed, success] = <[BigNumber, boolean]>(
          await gasMeter.callStatic.measure(contract.address, data)
        );
        expect(success).to.equal(true);

        return { gasUsed: gasUsed.toNumber(), data };
      }

      async function sendTx(
        contract: Contract,
        dataPackages: string[],
        marker = MLDSA_REDSTONE_MARKER_HEX
      ) {
        const data = wrappedCalldata(
          contract,
          "saveOracleValueInContractStorage",
          dataPackages,
          marker
        );
        const tx = await provider
          .getSigner()
          .sendTransaction({ to: contract.address, data, gasLimit: 30_000_000 });

        return (await tx.wait()).gasUsed.toNumber();
      }

      function packages(pkgSigners: MLDSAKey[], vals = values, packagesTimestampMs = timestampMs) {
        return pkgSigners.map((key, i) =>
          signedPackage(key, dataPackage(vals[i], packagesTimestampMs))
        );
      }
    });
  }

  function mldsaKeygen(index: number) {
    const seed = keccak256(RedstoneCommon.formatBytes32String(`redstone-mldsa-signer-${index}`));

    return { seed, ...mldsaPublicKeyFromSeed(seed) };
  }

  function uintBytes(value: number, byteSize: number) {
    return RedstoneCommon.hexlify(utils.convertIntegerNumberToBytes(value, byteSize));
  }

  function dataPackage(
    value: number,
    timestampMs: number,
    dataFeedId = DATA_FEED_ID,
    valueByteSize?: number
  ) {
    return new DataPackage(
      [new NumericDataPoint({ dataFeedId, value, valueByteSize })],
      timestampMs,
      dataFeedId
    );
  }

  function signableDataPackage(value: number, timestampMs: number) {
    return RedstoneCommon.hexlify(dataPackage(value, timestampMs).toBytes());
  }

  function mldsaDataPackage(key: MLDSAKey, unsignedPackage: DataPackage) {
    const signature = mldsaSignDigest(
      key.seed,
      unsignedPackage.getSignableHash(),
      NO_EXTRA_ENTROPY
    );

    return {
      signable: RedstoneCommon.hexlify(unsignedPackage.toBytes()),
      sigInfo: hexConcat([RedstoneCommon.hexlify([ALG_TYPE_MLDSA]), signature, key.pubKeyHash]),
    };
  }

  function signedPackage(key: MLDSAKey, unsignedPackage: DataPackage) {
    const { signable, sigInfo } = mldsaDataPackage(key, unsignedPackage);

    return hexConcat([signable, sigInfo]);
  }

  function calldataGas(data: string) {
    const bytes = RedstoneCommon.arrayify(data);
    const zeros = bytes.filter((b) => b === 0).length;
    const tokens = zeros + 4 * (bytes.length - zeros);

    return {
      standard: 4 * tokens,
      eip7976Floor: EIP7976_FLOOR_GAS_PER_CALLDATA_BYTE * bytes.length,
    };
  }

  function hexConcat(items: string[]) {
    return RedstoneCommon.hexlify(utils.concat(items.map((item) => RedstoneCommon.arrayify(item))));
  }

  function hexDataLength(data: string) {
    return RedstoneCommon.arrayify(data).length;
  }
});
