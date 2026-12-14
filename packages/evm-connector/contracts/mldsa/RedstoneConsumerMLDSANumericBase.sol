// SPDX-License-Identifier: BUSL-1.1

pragma solidity ^0.8.17;

import "../core/RedstoneConsumerNumericBase.sol";
import "../libs/BitmapLib.sol";
import "./MLDSASignatureLib.sol";

/**
 * @title Post-quantum alternative of RedstoneConsumerNumericBase (ML-DSA, EIP-8051)
 * @dev Same RedStone payload envelope (0x01-marker, unsigned metadata, data packages count) and
 * the same signed bytes per data package; only the 65B secp256k1 signature is replaced with
 * the 2441B EIP-7932 `signature_info` (see MLDSASignatureLib). ML-DSA has no public key
 * recovery, so the signer is identified by `pubKeyHash` and its expanded public key is
 * loaded from `getMLDSAPublicKeyPointer`.
 * Note: the inherited `extractTimestampsAndAssertAllAreEqual` assumes the 65B signature layout.
 * Note: the inherited `getOracleNumericValuesWithDuplicatesFromTxMsg` is not virtual and runs the secp256k1
 * parser, so it must not be used with ML-DSA payloads; it will be overridden here once
 * `RedstoneConsumerNumericBase` makes it virtual.
 */
abstract contract RedstoneConsumerMLDSANumericBase is RedstoneConsumerNumericBase {
  uint256 internal constant MLDSA_DATA_PACKAGE_WITHOUT_DATA_POINTS_BS = 2454; // DATA_PACKAGE_WITHOUT_DATA_POINTS_AND_SIG_BS + SIG_INFO_BS
  uint256 internal constant MLDSA_REDSTONE_MARKER = 0x010002ed57011e0000;

  /**
   * @return Address of the contract whose code is 0x00 || expandedPubKey of the signer
   */
  function getMLDSAPublicKeyPointer(uint8 signerIndex) public view virtual returns (address);

  function getMLDSAVerifier() public view virtual returns (address) {
    return MLDSASignatureLib.VERIFY_MLDSA_PRECOMPILE;
  }

  function getOracleNumericValuesFromTxMsg(bytes32[] memory dataFeedIds)
    internal
    view
    virtual
    override
    returns (uint256[] memory)
  {
    (uint256[] memory values, uint256 dataPackagesTimestamp) = getOracleNumericValuesAndTimestampFromTxMsg(dataFeedIds);
    validateTimestamp(dataPackagesTimestamp);

    return values;
  }

  function getOracleNumericValuesAndTimestampFromTxMsg(bytes32[] memory dataFeedIds)
    internal
    view
    virtual
    override
    returns (uint256[] memory, uint256 dataPackagesTimestamp)
  {
    uint256[] memory uniqueSignerCountForDataFeedIds = new uint256[](dataFeedIds.length);
    uint256[] memory signersBitmapForDataFeedIds = new uint256[](dataFeedIds.length);
    uint256[][] memory valuesForDataFeeds = new uint256[][](dataFeedIds.length);
    for (uint256 i = 0; i < dataFeedIds.length;) {
      valuesForDataFeeds[i] = new uint256[](getUniqueSignersThreshold());
      unchecked {
        i++;
      }
    }

    uint256 calldataNegativeOffset = _extractByteSizeOfUnsignedMetadata();
    _assertMLDSARedstoneMarker();
    uint256 dataPackagesCount;
    (dataPackagesCount, calldataNegativeOffset) = _extractDataPackagesCountFromCalldata(calldataNegativeOffset);

    for (uint256 dataPackageIndex = 0; dataPackageIndex < dataPackagesCount;) {
      uint256 dataPackageTimestamp;
      (calldataNegativeOffset, dataPackageTimestamp) = _readMLDSADataPackage(
        dataFeedIds,
        uniqueSignerCountForDataFeedIds,
        signersBitmapForDataFeedIds,
        valuesForDataFeeds,
        calldataNegativeOffset
      );

      if (dataPackageTimestamp == 0) {
        revert DataTimestampCannotBeZero();
      }
      if (dataPackagesTimestamp == 0) {
        dataPackagesTimestamp = dataPackageTimestamp;
      } else if (dataPackageTimestamp != dataPackagesTimestamp) {
        revert TimestampsMustBeEqual();
      }
      unchecked {
        dataPackageIndex++;
      }
    }

    return (_aggregateMLDSAValues(valuesForDataFeeds, uniqueSignerCountForDataFeedIds), dataPackagesTimestamp);
  }

  function _readMLDSADataPackage(
    bytes32[] memory dataFeedIds,
    uint256[] memory uniqueSignerCountForDataFeedIds,
    uint256[] memory signersBitmapForDataFeedIds,
    uint256[][] memory valuesForDataFeeds,
    uint256 calldataNegativeOffset
  ) private view returns (uint256 nextCalldataNegativeOffset, uint256 dataPackageTimestamp) {
    uint256 dataPointsCount;
    uint256 eachDataPointValueByteSize;
    uint256 dataPackageByteSize;
    (dataPointsCount, eachDataPointValueByteSize, dataPackageTimestamp, dataPackageByteSize) = _extractMLDSADataPackage(
      calldataNegativeOffset
    );
    nextCalldataNegativeOffset = calldataNegativeOffset + dataPackageByteSize;
    uint8 signerIndex = _verifyMLDSADataPackage(calldataNegativeOffset, dataPackageByteSize);

    calldataNegativeOffset += MLDSA_DATA_PACKAGE_WITHOUT_DATA_POINTS_BS;
    for (uint256 dataPointIndex = 0; dataPointIndex < dataPointsCount;) {
      calldataNegativeOffset += DATA_POINT_SYMBOL_BS + eachDataPointValueByteSize;
      (bytes32 dataPointDataFeedId, uint256 dataPointValue) = _extractDataPointValueAndDataFeedId(
        calldataNegativeOffset,
        eachDataPointValueByteSize
      );
      for (uint256 dataFeedIdIndex = 0; dataFeedIdIndex < dataFeedIds.length;) {
        if (dataPointDataFeedId == dataFeedIds[dataFeedIdIndex]) {
          uint256 uniqueSignerCount = uniqueSignerCountForDataFeedIds[dataFeedIdIndex];
          if (
            !BitmapLib.getBitFromBitmap(signersBitmapForDataFeedIds[dataFeedIdIndex], signerIndex) &&
            uniqueSignerCount < valuesForDataFeeds[dataFeedIdIndex].length
          ) {
            valuesForDataFeeds[dataFeedIdIndex][uniqueSignerCount] = dataPointValue;
            uniqueSignerCountForDataFeedIds[dataFeedIdIndex] = uniqueSignerCount + 1;
            signersBitmapForDataFeedIds[dataFeedIdIndex] = BitmapLib.setBitInBitmap(
              signersBitmapForDataFeedIds[dataFeedIdIndex],
              signerIndex
            );
          }
          break;
        }
        unchecked {
          dataFeedIdIndex++;
        }
      }
      unchecked {
        dataPointIndex++;
      }
    }
  }

  function _verifyMLDSADataPackage(uint256 calldataNegativeOffset, uint256 dataPackageByteSize)
    private
    view
    returns (uint8 signerIndex)
  {
    uint256 sigInfoNegativeOffset = calldataNegativeOffset + MLDSASignatureLib.SIG_INFO_BS;
    address pubKeyHash = MLDSASignatureLib.extractPubKeyHash(sigInfoNegativeOffset);
    signerIndex = getAuthorisedSignerIndex(pubKeyHash);
    MLDSASignatureLib.verify(
      _hashSignedMessage(calldataNegativeOffset, dataPackageByteSize),
      sigInfoNegativeOffset,
      pubKeyHash,
      getMLDSAPublicKeyPointer(signerIndex),
      getMLDSAVerifier()
    );
  }

  function _aggregateMLDSAValues(
    uint256[][] memory valuesForDataFeeds,
    uint256[] memory uniqueSignerCountForDataFeedIds
  ) private view returns (uint256[] memory aggregatedValues) {
    aggregatedValues = new uint256[](valuesForDataFeeds.length);
    for (uint256 dataFeedIndex = 0; dataFeedIndex < valuesForDataFeeds.length;) {
      if (uniqueSignerCountForDataFeedIds[dataFeedIndex] < valuesForDataFeeds[dataFeedIndex].length) {
        revert InsufficientNumberOfUniqueSigners(
          uniqueSignerCountForDataFeedIds[dataFeedIndex],
          valuesForDataFeeds[dataFeedIndex].length
        );
      }
      aggregatedValues[dataFeedIndex] = aggregateValues(valuesForDataFeeds[dataFeedIndex]);
      unchecked {
        dataFeedIndex++;
      }
    }
  }

  function _extractMLDSADataPackage(uint256 calldataNegativeOffset)
    private
    pure
    returns (
      uint256 dataPointsCount,
      uint256 eachDataPointValueByteSize,
      uint256 dataPackageTimestamp,
      uint256 dataPackageByteSize
    )
  {
    uint24 dataPointsCount_;
    uint32 eachDataPointValueByteSize_;
    uint48 dataPackageTimestamp_;
    uint256 calldataOffset = msg.data.length -
      (calldataNegativeOffset + MLDSASignatureLib.SIG_INFO_BS + STANDARD_SLOT_BS);
    assembly {
      dataPointsCount_ := calldataload(calldataOffset)
      calldataOffset := sub(calldataOffset, DATA_POINTS_COUNT_BS)
      eachDataPointValueByteSize_ := calldataload(calldataOffset)
      calldataOffset := sub(calldataOffset, DATA_POINT_VALUE_BYTE_SIZE_BS)
      dataPackageTimestamp_ := calldataload(calldataOffset)
    }

    dataPointsCount = dataPointsCount_;
    eachDataPointValueByteSize = eachDataPointValueByteSize_;
    dataPackageTimestamp = dataPackageTimestamp_;
    dataPackageByteSize =
      dataPointsCount * (DATA_POINT_SYMBOL_BS + eachDataPointValueByteSize) + MLDSA_DATA_PACKAGE_WITHOUT_DATA_POINTS_BS;
  }

  function _hashSignedMessage(uint256 calldataNegativeOffset, uint256 dataPackageByteSize)
    private
    pure
    returns (bytes32 signedHash)
  {
    uint256 signedMessageBytesCount = dataPackageByteSize - MLDSASignatureLib.SIG_INFO_BS;
    uint256 signedMessageCalldataOffset = msg.data.length - (calldataNegativeOffset + dataPackageByteSize);
    assembly {
      let ptr := mload(FREE_MEMORY_PTR)
      calldatacopy(ptr, signedMessageCalldataOffset, signedMessageBytesCount)
      signedHash := keccak256(ptr, signedMessageBytesCount)
    }
  }

  function _assertMLDSARedstoneMarker() private pure {
    uint256 redstoneMarker;
    assembly {
      redstoneMarker := shr(
        sub(256, mul(8, REDSTONE_MARKER_BS)),
        calldataload(sub(calldatasize(), REDSTONE_MARKER_BS))
      )
    }
    if (redstoneMarker != MLDSA_REDSTONE_MARKER) {
      revert CalldataMustHaveValidPayload();
    }
  }
}
