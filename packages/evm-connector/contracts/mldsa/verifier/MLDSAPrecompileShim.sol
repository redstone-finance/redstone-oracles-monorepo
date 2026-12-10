// SPDX-License-Identifier: MIT
pragma solidity ^0.8.25;

import {checkKeyFieldsCalldata, KEY_BYTES, KEY_POLYS} from "./zknox/dilithium44/ZKNOX_dilithium44_core_packed.sol";
import {ZKNOX_dilithium44} from "./zknox/dilithium44/ZKNOX_dilithium44.sol";
import {ISigVerifier} from "./zknox/InterfaceVerifier/IVerifier.sol";

/**
 * @title Test-only stand-in for the EIP-8051 VERIFY_MLDSA precompile (0x12)
 * @dev Input: msg (32B) || signature (2420B) || expanded public key in the ZKNOX_dilithium44 layout (21216B).
 * Output: 1 in 32 bytes for a valid signature, 0 otherwise. Verification is ZKNOX_dilithium44.verify(pk, msg, sig)
 * from the for-audit branch, commit 2510ec1 (https://github.com/ZKNoxHQ/ETHDILITHIUM, MIT), with
 * mPrime = 0x00 || 0x00 || msg (FIPS-204, empty ctx); SHAKE256 runs on the Keccak-f[1600] helper bound by code hash.
 * @custom:security Test only and not audited, like the ZKNOX code under zknox/; published in npm as part of contracts/.
 */
contract MLDSAPrecompileShim {
    uint256 private constant SIG_OFFSET = 32;
    uint256 private constant PK_OFFSET = 2452;
    uint256 private constant INPUT_BS = PK_OFFSET + KEY_BYTES;

    ZKNOX_dilithium44 private immutable verifier;

    constructor(ZKNOX_dilithium44 zknoxVerifier) {
        verifier = zknoxVerifier;
    }

    fallback(bytes calldata input) external returns (bytes memory) {
        bool isValid = input.length == INPUT_BS && checkKeyFieldsCalldata(input[PK_OFFSET:], KEY_POLYS)
            && verifier.verify(input[PK_OFFSET:], bytes32(input[0:SIG_OFFSET]), input[SIG_OFFSET:PK_OFFSET])
                == ISigVerifier.verify.selector;

        return abi.encode(isValid ? uint256(1) : uint256(0));
    }
}
