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
 * loaded from `getMLDSAPublicKeyPointer`. Scope: one data feed, one data point per package.
 * Note: the inherited `extractTimestampsAndAssertAllAreEqual` assumes the 65B signature layout.
 * Note: the inherited `getOracleNumericValuesWithDuplicatesFromTxMsg` is not virtual and runs the secp256k1
 * parser; it is harmless here, as this consumer supports a single data feed and has no duplicates to read,
 * and it will be overridden here once `RedstoneConsumerNumericBase` makes it virtual.
 */
abstract contract RedstoneConsumerMLDSANumericBase is RedstoneConsumerNumericBase {
  uint256 internal constant MLDSA_DATA_PACKAGE_WITHOUT_DATA_POINTS_BS = 2454; // DATA_PACKAGE_WITHOUT_DATA_POINTS_AND_SIG_BS + SIG_INFO_BS
  uint256 internal constant MLDSA_REDSTONE_MARKER = 0x010002ed57011e0000;

  error OnlySingleDataPointPackagesSupported(uint256 dataPointsCount);
  error OnlySingleDataFeedSupported(uint256 dataFeedsCount);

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
    returns (uint256[] memory values, uint256 dataPackagesTimestamp)
  {
    if (dataFeedIds.length != 1) {
      revert OnlySingleDataFeedSupported(dataFeedIds.length);
    }
    values = new uint256[](1);
    (values[0], dataPackagesTimestamp) = _securelyExtractMLDSAValueAndTimestamp(dataFeedIds[0]);
  }

  function _securelyExtractMLDSAValueAndTimestamp(bytes32 dataFeedId)
    private
    view
    returns (uint256, uint256 dataPackagesTimestamp)
  {
    uint256 uniqueSignersThreshold = getUniqueSignersThreshold();
    uint256[] memory values = new uint256[](uniqueSignersThreshold);
    uint256 uniqueSignersCount;
    uint256 signersBitmap;

    uint256 calldataNegativeOffset = _extractByteSizeOfUnsignedMetadata();
    _assertMLDSARedstoneMarker();
    uint256 dataPackagesCount;
    (dataPackagesCount, calldataNegativeOffset) = _extractDataPackagesCountFromCalldata(calldataNegativeOffset);

    for (uint256 dataPackageIndex = 0; dataPackageIndex < dataPackagesCount;) {
      (
        bytes32 dataPointDataFeedId,
        uint256 dataPointValue,
        uint256 dataPackageTimestamp,
        uint256 dataPackageByteSize
      ) = _extractMLDSADataPackage(calldataNegativeOffset);

      if (dataPackageTimestamp == 0) {
        revert DataTimestampCannotBeZero();
      }
      if (dataPackagesTimestamp == 0) {
        dataPackagesTimestamp = dataPackageTimestamp;
      } else if (dataPackageTimestamp != dataPackagesTimestamp) {
        revert TimestampsMustBeEqual();
      }

      if (dataPointDataFeedId == dataFeedId && uniqueSignersCount < uniqueSignersThreshold) {
        uint256 sigInfoNegativeOffset = calldataNegativeOffset + MLDSASignatureLib.SIG_INFO_BS;
        address pubKeyHash = MLDSASignatureLib.extractPubKeyHash(sigInfoNegativeOffset);
        uint8 signerIndex = getAuthorisedSignerIndex(pubKeyHash);

        if (!BitmapLib.getBitFromBitmap(signersBitmap, signerIndex)) {
          MLDSASignatureLib.verify(
            _hashSignedMessage(calldataNegativeOffset, dataPackageByteSize),
            sigInfoNegativeOffset,
            pubKeyHash,
            getMLDSAPublicKeyPointer(signerIndex),
            getMLDSAVerifier()
          );
          signersBitmap = BitmapLib.setBitInBitmap(signersBitmap, signerIndex);
          values[uniqueSignersCount] = dataPointValue;
          uniqueSignersCount++;
        }
      }

      calldataNegativeOffset += dataPackageByteSize;
      unchecked {
        dataPackageIndex++;
      }
    }

    if (uniqueSignersCount < uniqueSignersThreshold) {
      revert InsufficientNumberOfUniqueSigners(uniqueSignersCount, uniqueSignersThreshold);
    }

    return (aggregateValues(values), dataPackagesTimestamp);
  }

  function _extractMLDSADataPackage(uint256 calldataNegativeOffset)
    private
    pure
    returns (
      bytes32 dataPointDataFeedId,
      uint256 dataPointValue,
      uint256 dataPackageTimestamp,
      uint256 dataPackageByteSize
    )
  {
    uint24 dataPointsCount;
    uint32 eachDataPointValueByteSize;
    uint48 packageTimestamp;
    uint256 calldataOffset = msg.data.length -
      (calldataNegativeOffset + MLDSASignatureLib.SIG_INFO_BS + STANDARD_SLOT_BS);
    assembly {
      dataPointsCount := calldataload(calldataOffset)
      calldataOffset := sub(calldataOffset, DATA_POINTS_COUNT_BS)
      eachDataPointValueByteSize := calldataload(calldataOffset)
      calldataOffset := sub(calldataOffset, DATA_POINT_VALUE_BYTE_SIZE_BS)
      packageTimestamp := calldataload(calldataOffset)
    }
    if (dataPointsCount != 1) {
      revert OnlySingleDataPointPackagesSupported(dataPointsCount);
    }

    dataPackageByteSize = DATA_POINT_SYMBOL_BS + eachDataPointValueByteSize + MLDSA_DATA_PACKAGE_WITHOUT_DATA_POINTS_BS;
    (dataPointDataFeedId, dataPointValue) = _extractDataPointValueAndDataFeedId(
      calldataNegativeOffset + dataPackageByteSize,
      eachDataPointValueByteSize
    );
    dataPackageTimestamp = packageTimestamp;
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
