// SPDX-License-Identifier: MIT

pragma solidity ^0.8.17;

import "../RedstoneConsumerMLDSANumericBase.sol";

contract SampleRedstoneConsumerMLDSANumericMock is RedstoneConsumerMLDSANumericBase {
  error InvalidMLDSAPublicKeyPointer(address pointer);
  error UnknownSignerIndex(uint8 signerIndex);

  address internal immutable pubKeyHash0;
  address internal immutable pubKeyHash1;
  address internal immutable pubKeyHash2;
  address internal immutable pubKeyHash3;
  address internal immutable pubKeyHash4;
  address internal immutable pubKeyPointer0;
  address internal immutable pubKeyPointer1;
  address internal immutable pubKeyPointer2;
  address internal immutable pubKeyPointer3;
  address internal immutable pubKeyPointer4;

  uint8 internal immutable uniqueSignersThreshold;

  uint256 public latestSavedValue;

  constructor(address[5] memory pubKeyPointers, uint8 _uniqueSignersThreshold) {
    uniqueSignersThreshold = _uniqueSignersThreshold;
    address[5] memory pubKeyHashes;
    for (uint256 i = 0; i < 5; i++) {
      pubKeyHashes[i] = _pubKeyHashFromPointer(pubKeyPointers[i]);
    }
    (pubKeyHash0, pubKeyHash1, pubKeyHash2, pubKeyHash3, pubKeyHash4) =
      (pubKeyHashes[0], pubKeyHashes[1], pubKeyHashes[2], pubKeyHashes[3], pubKeyHashes[4]);
    (pubKeyPointer0, pubKeyPointer1, pubKeyPointer2, pubKeyPointer3, pubKeyPointer4) =
      (pubKeyPointers[0], pubKeyPointers[1], pubKeyPointers[2], pubKeyPointers[3], pubKeyPointers[4]);
  }

  function getUniqueSignersThreshold() public view override returns (uint8) {
    return uniqueSignersThreshold;
  }

  function getAuthorisedSignerIndex(address pubKeyHash) public view override returns (uint8) {
    if (pubKeyHash == pubKeyHash0) {
      return 0;
    } else if (pubKeyHash == pubKeyHash1) {
      return 1;
    } else if (pubKeyHash == pubKeyHash2) {
      return 2;
    } else if (pubKeyHash == pubKeyHash3) {
      return 3;
    } else if (pubKeyHash == pubKeyHash4) {
      return 4;
    }
    revert SignerNotAuthorised(pubKeyHash);
  }

  function getMLDSAPublicKeyPointer(uint8 signerIndex) public view override returns (address) {
    if (signerIndex == 0) return pubKeyPointer0;
    if (signerIndex == 1) return pubKeyPointer1;
    if (signerIndex == 2) return pubKeyPointer2;
    if (signerIndex == 3) return pubKeyPointer3;
    if (signerIndex == 4) return pubKeyPointer4;
    revert UnknownSignerIndex(signerIndex);
  }

  function getValueForDataFeedId(bytes32 dataFeedId) public view returns (uint256) {
    return getOracleNumericValueFromTxMsg(dataFeedId);
  }

  function getValuesForDataFeedIds(bytes32[] memory dataFeedIds) public view returns (uint256[] memory) {
    return getOracleNumericValuesFromTxMsg(dataFeedIds);
  }

  function saveOracleValueInContractStorage(bytes32 dataFeedId) public {
    latestSavedValue = getOracleNumericValueFromTxMsg(dataFeedId);
  }

  function _pubKeyHashFromPointer(address pointer) private view returns (address) {
    bytes memory code = pointer.code;
    if (code.length != MLDSASignatureLib.EXPANDED_PUBKEY_BS + MLDSASignatureLib.SSTORE2_DATA_OFFSET || code[0] != 0x00) {
      revert InvalidMLDSAPublicKeyPointer(pointer);
    }
    uint256 expandedPubKeyPtr;
    assembly {
      expandedPubKeyPtr := add(code, 33)
    }
    return MLDSASignatureLib.pubKeyHashOf(expandedPubKeyPtr);
  }
}
