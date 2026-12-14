# ML-DSA (EIP-8051) alternative to secp256k1 — numeric

Additive only: no existing contract is modified. Same RedStone payload envelope
(`[dataPackages][count 2B][unsignedMetadata][size 3B][marker 9B]`) and the same signed bytes per
data package; the 65 B ECDSA signature is replaced with the EIP-7932 `signature_info` and the marker
is `0x010002ed57011e0000` instead of `0x000002ed57011e0000`, so the consumer rejects a secp256k1
payload.

## Data package layout

```text
M × ([dataFeedId 32B][value xB])[timestamp 6B][valueByteSize=x 4B][dataPointCount=M 3B]   <- signed, keccak256 -> 32B msg
[algType 0x01 1B][ML-DSA signature 2420B][pubKeyHash 20B]                                 <- signature_info (2441B)
```

`pubKeyHash = keccak256(algType || expandedPubKey)[12:]`, the address derivation of EIP-7932. ML-DSA
has no key recovery, so the contract maps `pubKeyHash -> signerIndex` and loads the signer's
expanded public key (the ZKNOX_dilithium44 layout: 20 polynomials, `A_hat` then `NTT(t1 * 2^d)`, of
a length word and 32 words, then a length word and `tr`, 21216 B) via `EXTCODECOPY` from a pointer
contract (SSTORE2 layout: `0x00 || key`), reverts with `MLDSAPublicKeyMismatch` unless the loaded
key hashes to that `pubKeyHash`, then calls the verifier from `getMLDSAVerifier()`, by default the
`VERIFY_MLDSA` precompile `0x12`, with `msg(32) || sig(2420) || expandedPubKey(21216)`.

The contract checks only that the loaded key hashes to `pubKeyHash`, not that it was expanded from a
FIPS-204 public key: with a hand-made key (e.g. zero `A_hat` and `t1`) anyone can forge a signature.
Register only keys expanded from the signer's 1312 B FIPS-204 public key, as `mldsaPublicKeyFromSeed`
does.

## Transaction payload

![ML-DSA transaction payload](img/mldsa-payload.svg)

| Part                             | secp256k1                                          | ML-DSA                                                                                    |
| -------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Signature in a data package      | 65 B (`r`, `s`, `v`)                               | 2441 B `signature_info`: algorithm type 1 B, signature 2420 B, public key hash 20 B       |
| Data package with one data point | 142 B                                              | 2518 B                                                                                    |
| RedStone marker                  | `0x000002ed57011e0000`                             | `0x010002ed57011e0000`                                                                    |
| Signer identified by             | address recovered from the signature (`ecrecover`) | public key hash; the 21216 B key is loaded from a pointer contract and checked against it |
| Signature verified by            | precompile `0x01` (`ecrecover`)                    | precompile `0x12` (`VERIFY_MLDSA`), until a chain has it the stand-in from `verifier/`    |

## Status

1. The precompile stand-in in `verifier/`, built on the verifier copied from the ZKNOX ETHDILITHIUM
   repository, has not been audited yet.
2. The final shape of EIP-8051 is not known: its draft gives a 20512 B expanded key with a 32 B
   `tr`, while FIPS-204 and ZKNOX use a 64 B `tr`, and with the 32 B `tr` a FIPS-204 signature
   cannot be verified ([ethereum/EIPs#12856](https://github.com/ethereum/EIPs/pull/12856)).
3. ZKNOX, the authors of the stand-in verifier, keep only the NIST verifiers (`VERIFY_MLDSA`,
   precompile `0x12`) on their `for-audit` branch.
4. The stand-in is expensive: ~0.99M execution gas for 1 signer, ~2.93M for 3.
5. The algorithm type `0x01` is not assigned by any EIP yet: EIP-8051 gives `0xD1`, EIP-7932
   requires types below 127 and assigns only `0x00` (secp256k1). The type is part of every
   `pubKeyHash`, so a final number changes the first byte of `signature_info` and all key hashes.

## Files

| File                                                     | Purpose                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MLDSASignatureLib.sol`                                  | parse `signature_info`, check the loaded key against `pubKeyHash`, call the verifier                                                                                                                                                                                                                                                                |
| `RedstoneConsumerMLDSANumericBase.sol`                   | consumer base: threshold, unique signers, timestamp, median                                                                                                                                                                                                                                                                                         |
| `samples/SampleRedstoneConsumerMLDSANumericMock.sol`     | 5 authorised signers, threshold set in constructor                                                                                                                                                                                                                                                                                                  |
| `samples/SampleRedstoneConsumerNumericThresholdMock.sol` | secp256k1 baseline, threshold set in constructor (gas comparison)                                                                                                                                                                                                                                                                                   |
| `verifier/MLDSAPrecompileShim.sol`, `verifier/zknox/*`   | stand-in for the precompile `0x12` until a chain has it (in the e2e test through `hardhat_setCode`): the ML-DSA-44 verifier of the ETHDILITHIUM `for-audit` branch (`2510ec1`) with `zknox/InterfaceVerifier/` from the InterfaceVerifier repository (`5ec0596`), SHAKE256 on the Keccak-f[1600] helper of `../../test/mldsa/f1600_170.hex`         |
| `verifier/F1600HelperRuntime.sol`                        | deploys the helper: the constructor checks the code hash of `../../test/mldsa/f1600_170.hex` passed as its argument and returns those bytes as the contract code; the source of [`KeccakHelper`](https://eth-sepolia.blockscout.com/address/0x11056179Ce86BAa98633D893396ca04D86C0ad16?tab=contract) verified on Sepolia, with the contract renamed |
| `verifier/F1600Helper.sol`                               | Solidity source of the Keccak-f[1600] helper, recovered from `../../test/mldsa/f1600_170.hex`: the same results on both of its entry points, other bytecode, so the verifier's code hash pin does not accept it                                                                                                                                     |
| `packages/signing/src/mldsa/mldsa-signer.ts`             | off-chain keygen/sign/verify on `@noble/post-quantum` and the key expansion: `mldsaPublicKeyFromSeed`, `mldsaSignDigest`, `mldsaVerifyDigest` from `@redstone-finance/signing/mldsa`                                                                                                                                                                |
| `../../test/mldsa/mldsa-e2e.test.ts`                     | e2e for 1 and 3 signers: keygen -> sign -> payload -> on-chain verify, negative cases, gas                                                                                                                                                                                                                                                          |
| `../../test/mldsa/verifier/F1600Helper.test.ts`          | `F1600Helper` against `f1600_170.hex`: permutations and SHAKE256 around the 136-byte rate, the SHAKE256 known answer of the empty message                                                                                                                                                                                                           |

## Run

```sh
yarn workspace @redstone-finance/evm-connector hardhat test test/mldsa/mldsa-e2e.test.ts
yarn workspace @redstone-finance/evm-connector hardhat test test/mldsa/verifier/F1600Helper.test.ts
```

## Gas, 1 and 3 signers (Hardhat, consumers on solc 0.8.17 with 10,000 optimizer runs)

| Variant                            | Signers | Execution gas | Calldata | Tx gas (15000 + calldata + exec) | Tx gas with EIP-7976 floor |
| ---------------------------------- | :-----: | ------------: | -------: | -------------------------------: | -------------------------: |
| secp256k1 (existing)               |    1    |          ~13k |    192 B |                             ~30k |                       ~30k |
| secp256k1 (existing)               |    3    |          ~27k |    476 B |                             ~47k |                       ~47k |
| ML-DSA, EIP-8051 precompile (est.) |    1    |          ~27k |  2,568 B |                             ~82k |                      ~180k |
| ML-DSA, EIP-8051 precompile (est.) |    3    |          ~62k |  7,604 B |                            ~200k |                      ~500k |
| ML-DSA, `for-audit` ZKNOX verifier |    1    |        ~0.99M |  2,568 B |                           ~1.04M |                     ~1.04M |
| ML-DSA, `for-audit` ZKNOX verifier |    3    |        ~2.93M |  7,604 B |                           ~3.07M |                     ~3.07M |

Tx gas follows the rules live on Sepolia since Glamsterdam: a zero-value call starts at 15,000 gas
(EIP-2780) and costs at least 64 gas per calldata byte on top of that (EIP-7976).

The EIP-8051 rows are measured with a stub at `0x12` and corrected to 4,500 gas per call and warm
precompile access. Per extra signer: 4,500 precompile, ~4.6k `EXTCODECOPY` of a 21.2 KB key, ~4.0k
`KECCAK256` of that key, 2,441 B of calldata. Calldata dominates the tx cost. The verifier is
compiled with solc 0.8.30, via-IR and 1,000,000 optimizer runs.
