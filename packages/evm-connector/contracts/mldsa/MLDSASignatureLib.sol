// SPDX-License-Identifier: MIT

pragma solidity ^0.8.17;

/**
 * @title ML-DSA (EIP-8051) signature verification helpers
 * @dev Signature slot of a data package is the EIP-7932 `signature_info` container:
 *   [algType (1B) = 0x01][ML-DSA signature (2420B)][pubKeyHash (20B)]
 * where pubKeyHash = keccak256(algType || expandedPubKey)[12:], as in EIP-7932.
 * No EIP assigns 0x01 yet (EIP-8051 gives 0xD1, EIP-7932 requires types below 127), and a final
 * number changes every pubKeyHash.
 * The expanded public key is stored once per signer as contract code (SSTORE2 layout:
 * 0x00 STOP byte followed by data) and copied with EXTCODECOPY.
 * The 32-byte message passed to the precompile is the same keccak256 hash of the data
 * package that the secp256k1 flow signs.
 */
library MLDSASignatureLib {
  address internal constant VERIFY_MLDSA_PRECOMPILE = address(0x12);
  uint8 internal constant ALG_TYPE_MLDSA = 0x01;

  uint256 internal constant MSG_BS = 32;
  uint256 internal constant ALG_TYPE_BS = 1;
  uint256 internal constant MLDSA_SIG_BS = 2420;
  uint256 internal constant PUBKEY_HASH_OFFSET = 2421; // ALG_TYPE_BS + MLDSA_SIG_BS
  uint256 internal constant SIG_INFO_BS = 2441; // PUBKEY_HASH_OFFSET + 20B pubKeyHash
  // 20 polynomials (A_hat, then NTT(t1 * 2^d)) of a length word and 32 words, then a length word and tr (64B);
  // EIP-8051 text says 20512B with a 32B tr, FIPS-204 and the ZKNOX reference implementation use a 64B tr
  uint256 internal constant EXPANDED_PUBKEY_BS = 21216;
  uint256 internal constant PRECOMPILE_INPUT_BS = 23668; // MSG_BS + MLDSA_SIG_BS + EXPANDED_PUBKEY_BS
  uint256 internal constant PRECOMPILE_INPUT_PUBKEY_OFFSET = 2452; // MSG_BS + MLDSA_SIG_BS
  uint256 internal constant SSTORE2_DATA_OFFSET = 1;

  error UnsupportedSignatureAlgorithm(uint8 algType);
  error InvalidMLDSASignature(bytes32 signedHash);
  error MLDSAPublicKeyMismatch(address pubKeyPointer, address pubKeyHash);

  function extractPubKeyHash(uint256 sigInfoCalldataNegativeOffset)
    internal
    pure
    returns (address pubKeyHash)
  {
    uint8 algType;
    assembly {
      let start := sub(calldatasize(), sigInfoCalldataNegativeOffset)
      algType := byte(0, calldataload(start))
      pubKeyHash := shr(96, calldataload(add(start, PUBKEY_HASH_OFFSET)))
    }
    if (algType != ALG_TYPE_MLDSA) {
      revert UnsupportedSignatureAlgorithm(algType);
    }
  }

  function verify(
    bytes32 signedHash,
    uint256 sigInfoCalldataNegativeOffset,
    address pubKeyHash,
    address pubKeyPointer,
    address verifier
  ) internal view {
    uint256 input;
    uint256 pubKey;
    assembly {
      // Free memory is used as a scratch buffer without bumping the pointer,
      // so the same region is reused for every verification
      input := mload(0x40)
      pubKey := add(input, PRECOMPILE_INPUT_PUBKEY_OFFSET)
      extcodecopy(pubKeyPointer, pubKey, SSTORE2_DATA_OFFSET, EXPANDED_PUBKEY_BS)
    }
    if (pubKeyHashOf(pubKey) != pubKeyHash) {
      revert MLDSAPublicKeyMismatch(pubKeyPointer, pubKeyHash);
    }
    bool isValid;
    assembly {
      mstore(input, signedHash)
      calldatacopy(
        add(input, MSG_BS),
        add(sub(calldatasize(), sigInfoCalldataNegativeOffset), ALG_TYPE_BS),
        MLDSA_SIG_BS
      )
      mstore(0x00, 0)
      let success := staticcall(gas(), verifier, input, PRECOMPILE_INPUT_BS, 0x00, 0x20)
      isValid := and(success, and(eq(returndatasize(), 0x20), eq(mload(0x00), 1)))
    }
    if (!isValid) {
      revert InvalidMLDSASignature(signedHash);
    }
  }

  /**
   * @dev Writes the algorithm type into the memory byte just before the key
   */
  function pubKeyHashOf(uint256 expandedPubKeyPtr) internal pure returns (address pubKeyHash) {
    assembly {
      let algTypePtr := sub(expandedPubKeyPtr, ALG_TYPE_BS)
      mstore8(algTypePtr, ALG_TYPE_MLDSA)
      pubKeyHash := shr(96, shl(96, keccak256(algTypePtr, add(ALG_TYPE_BS, EXPANDED_PUBKEY_BS))))
    }
  }
}
