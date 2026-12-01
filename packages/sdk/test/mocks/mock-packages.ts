import {
  DataPackage,
  NumericDataPoint,
  RedstonePayload,
  SignedDataPackage,
} from "@redstone-finance/protocol";

const MOCK_SIGNATURE =
  "NX5yd/Cs8HzVdNchrM59uOoSst7n9KK5Ou9pA6S5GTM0RwghGlFjA0S+SVfb85ipg4HzUTKATBZSqPXlWldEEhw=";

export const MOCK_TIMESTAMP = 1654353400000;

// Each mock package is signed by a different key, so every package has a unique signer (as in prod)
const MOCK_PRIVATE_KEYS = [1, 2, 3, 4].map((i) => `0x${i.toString(16).repeat(64)}`);

const makeSignedMockObjects = (dataFeedId: string, values: number[]) =>
  values.map((value, index) => {
    const signedDataPackage = new DataPackage(
      [new NumericDataPoint({ dataFeedId, value })],
      MOCK_TIMESTAMP,
      dataFeedId
    ).sign(MOCK_PRIVATE_KEYS[index]);

    return {
      ...signedDataPackage.toObj(),
      dataServiceId: "service-1",
      signerAddress: signedDataPackage.getSignerAddress(),
    };
  });

const ethSignedDataPackagesObjects = makeSignedMockObjects("ETH", [1000, 1000, 990, 1002]);
const btcSignedDataPackagesObjects = makeSignedMockObjects("BTC", [20000, 20000, 20000, 20000]);

export const MOCK_SIGNER_ADDRESSES = ethSignedDataPackagesObjects.map((dp) => dp.signerAddress);

export const mockSignedDataPackages = {
  ETH: ethSignedDataPackagesObjects,
  BTC: btcSignedDataPackagesObjects,
};

export const mockSignedDataPackagesResponse = {
  ETH: ethSignedDataPackagesObjects.map(SignedDataPackage.fromObj),
  BTC: btcSignedDataPackagesObjects.map(SignedDataPackage.fromObj),
};

export const MOCK_FAST_PACKAGE_ID = "__FAST__";
export const mockFastMediumPackages = ethSignedDataPackagesObjects
  .map((ethPackage, index) => {
    const btcPackage = btcSignedDataPackagesObjects[index];

    return {
      ...ethPackage,
      dataPoints: [...ethPackage.dataPoints, ...btcPackage.dataPoints],
      dataPackageId: MOCK_FAST_PACKAGE_ID,
    };
  })
  .map(SignedDataPackage.fromObj);

export const mockPayload = RedstonePayload.prepare(
  Object.values(mockSignedDataPackagesResponse).flatMap((dataPackage) => dataPackage),
  ""
);

export const makeMockSignedDataPackage = (
  feedId: string,
  value: number,
  timestamp = MOCK_TIMESTAMP
) =>
  SignedDataPackage.fromObj({
    dataPoints: [{ dataFeedId: feedId, value }],
    timestampMilliseconds: timestamp,
    dataPackageId: feedId,
    signature: MOCK_SIGNATURE,
  });
