// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

bytes32 constant KECCAK_RUNTIME_HASH = 0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b;

/// Deploy the exact Keccak permutation runtime distributed with the verifier.
contract F1600HelperRuntime {
    error BadHelper();

    constructor(bytes memory runtime) {
        if (keccak256(runtime) != KECCAK_RUNTIME_HASH) revert BadHelper();
        assembly ("memory-safe") {
            return(add(runtime, 32), mload(runtime))
        }
    }
}
