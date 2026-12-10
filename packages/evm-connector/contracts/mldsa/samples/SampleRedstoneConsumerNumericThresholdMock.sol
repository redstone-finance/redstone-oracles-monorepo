// SPDX-License-Identifier: MIT

pragma solidity ^0.8.17;

import "../../samples/SampleRedstoneConsumerNumericMock.sol";
import "../../core/RedstoneDefaultsLib.sol";

// secp256k1 baseline with the same threshold as SampleRedstoneConsumerMLDSANumericMock
contract SampleRedstoneConsumerNumericThresholdMock is SampleRedstoneConsumerNumericMock {
  uint8 internal immutable uniqueSignersThreshold;

  constructor(uint8 _uniqueSignersThreshold) {
    uniqueSignersThreshold = _uniqueSignersThreshold;
  }

  function getUniqueSignersThreshold() public view override returns (uint8) {
    return uniqueSignersThreshold;
  }

  function validateTimestamp(uint256 receivedTimestampMilliseconds) public view override {
    RedstoneDefaultsLib.validateTimestamp(receivedTimestampMilliseconds);
  }
}
