# Kismet v2: design doc

## Metadata

| Field | Value |
| --- | --- |
| Status | Draft, waiting for approval |
| Contract | `contracts/Kismet.sol` (new). v1 `LocLa.sol` stays deployed and untouched |
| Target chain | Arc Testnet (chain ID 5042002). Mainnet is out of scope until an independent audit exists |
| Toolchain | Solidity 0.8.28, EVM `cancun`, Foundry, OpenZeppelin 5.6.1 |
| Review preset | Maximum review depth (the contract custodies user funds) |

Review tracker:
- [ ] Design review (this document)
- [ ] Security review (two independent automated reviewers, then Slither)
- [ ] Independent third-party audit (required before any mainnet use, not part of this milestone)

## Action Items (living)

_None yet._

## Goals / Non-Goals

Goals
1. Keep what v1 does (bearer-code envelopes, Equal and Lucky split, refund) and add: permissionless refund, early cancel, extend and top-up, Timed mode, per-person codes with revoke, address lock, and more than one token (USDC and EURC).
2. No privileged role. Nobody, including the deployer, can move or freeze user funds.
3. Cheap to create envelopes for many people (one transaction, not N).

Non-Goals
- Upgradeability, pausing, fees, or any admin switch.
- Arbitrary ERC-20 tokens. The token list is fixed at deployment.
- An onchain PIN. A hashed PIN can be brute-forced instantly, so it would give false comfort. A passphrase is handled in the app (see Tradeoffs).
- Migration of v1 envelopes. They stay in v1 and keep working there.
- Mainnet deployment.

## Requirements

Functional
- F1. Create a shared-code envelope (Equal or Lucky), a locked envelope (one named recipient), or a per-code envelope (N codes, a fixed amount each).
- F2. Claim by signature (shared), by address (locked), or by signature plus Merkle proof (per-code).
- F3. After the effective expiry anyone may refund an envelope; the money always goes to its creator.
- F4. The creator may cancel before the first claim, extend the expiry before it passes, and top up a shared envelope before it expires.
- F5. Timed mode: a window of 60 seconds to 24 hours that starts at the first claim and is capped by the absolute expiry.
- F6. The creator may revoke an unused per-person code and get that code's amount back immediately.
- F7. USDC and EURC are accepted, each with its own minimum per spot (0.01 of the token).

Security (each is a testable assertion)
- S1. For every token, the contract's balance is at least the sum of `remainingAmount` of all open envelopes of that token.
- S2. `claimedCount <= slots` for every envelope, and a (envelope, recipient) pair claims at most once for shared and locked envelopes.
- S3. A code is used at most once (claimed or revoked), never both.
- S4. Cancelled and Refunded are terminal. No function reopens an envelope.
- S5. Funds only ever go to a validated recipient or to the envelope's creator. A caller can never redirect funds.
- S6. A claim signature is only valid for one envelope id, one recipient, this contract, and this chain.
- S7. No loop is unbounded, so no one can block another person's claim or refund.
- S8. A failing transfer for one envelope (for example a blocklisted creator) never blocks a batch refund of other envelopes.

## Terminology and Actors

- Envelope: funds locked for one or more recipients, with an expiry.
- Code: a secret generated in the browser. It derives a signing key. Only the key's address (`claimSigner`) is stored onchain.
- Effective expiry: the moment claims stop and refunds begin. The absolute expiry before the first claim; for Timed envelopes, `min(expiry, firstClaimAt + window)` after it.
- Per-person code: one entry in a Merkle tree of (signer address, amount).

| Actor | On/off-chain | Trust | What it can do |
| --- | --- | --- | --- |
| Creator | Both | Untrusted | Create, cancel (before any claim), extend, top up, revoke codes, refund own envelopes |
| Recipient / code holder | Both | Untrusted | Claim once with a valid code or as the locked address |
| Anyone | Onchain | Untrusted | Submit a claim for a signed recipient, trigger a refund (funds go to the creator), trigger a locked claim (funds go to the locked address) |
| Token issuer (Circle) | Onchain | Semi-trusted | Can pause or blocklist its own token (USDC, EURC). Out of our control |
| Deployer | Onchain | None after deploy | Has no role. Only supplies the token list to the constructor |

## Language / Runtime

- Solidity 0.8.28 for built-in overflow checks; EVM `cancun` (matches `foundry.toml`).
- Base contracts from OpenZeppelin 5.6.1: `EIP712`, `ECDSA`, `ReentrancyGuard`, `SafeERC20`, `MerkleProof`. Preserved from v1: the signature scheme, the Lucky seed commitment, the balance-delta check on deposits. Changed: multi-token, states, new modes.

## Transaction and Execution Model

Every function is atomic. Every function that moves tokens is `nonReentrant` and follows checks, effects, interactions. The one deliberate exception is `refundMany`: it sets an envelope's state after a successful transfer, inside the reentrancy lock, so a failed transfer can be skipped without leaving the envelope half-updated.

## Chain Standards and Interfaces

- ERC-20 (USDC `0x3600000000000000000000000000000000000000`, EURC `0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a` on Arc Testnet, both 6 decimals). Only the ERC-20 interface of USDC is used, never its 18-decimal native view.
- EIP-712 typed data for claims. EIP-1271 is not supported (signers are keys derived in the browser).
- Arc rules that matter: a transfer to or from a blocklisted address reverts at runtime; the issuer can pause its token. Local EVMs do not reproduce this, so fork tests on Arc Testnet are required.

## Architecture Overview

```mermaid
sequenceDiagram
  participant C as Creator
  participant K as Kismet
  participant T as Token (USDC/EURC)
  participant R as Recipient
  C->>T: approve(Kismet, total)
  C->>K: createEnvelope / createPerCodeEnvelope
  K->>T: transferFrom(creator, Kismet, total)
  R->>K: claim / claimCode (signature) or claimLocked
  K->>T: transfer(recipient, amount)
  Note over K: after effective expiry
  C-->>K: refund (or anyone)
  K->>T: transfer(creator, remaining)
```

Flow of funds

| Step | Who moves what | Invariant |
| --- | --- | --- |
| Create | Creator to contract: exactly `total` (checked by balance delta) | remaining = total; contract balance rises by exactly `total` |
| Top up | Creator to contract: exactly `extra` | remaining and total rise by `extra` |
| Claim | Contract to recipient: `amount <= remaining` | remaining falls by `amount`; claimedCount rises by 1 |
| Revoke code | Contract to creator: that code's amount | remaining falls by that amount; code can never be claimed |
| Cancel | Contract to creator: all remaining | state = Cancelled; remaining = 0 |
| Refund | Contract to creator: all remaining | state = Refunded; remaining = 0 |

Resting-state invariant: for each token, `balanceOf(contract) >= sum(remainingAmount of non-terminal envelopes)`. Extra tokens sent to the contract by mistake stay there (no rescue role, by design).

Dependencies: the two token contracts and Arc's chain rules above.

## Contract Design

Roles: none. There is no owner, admin, pauser, rescuer, or proxy admin.

Constants: `MAX_SLOTS = 500` (shared), `MAX_CODES = 1000`, `MAX_DURATION = 365 days`, `MIN_WINDOW = 60`, `MAX_WINDOW = 86400`, `MAX_BLESSING = 120` bytes, `MAX_REFUND_BATCH = 50`, `MAX_TOKENS = 8`. Minimum per spot for a token = `10 ** (decimals - 2)` (so 0.01 unit; decimals must be 2 to 18).

Storage

| Variable | Type | Notes |
| --- | --- | --- |
| `tokenInfo` | `mapping(address => TokenInfo)` | `{bool allowed; uint8 decimals; uint128 minPerSlot}`, set once in the constructor |
| `_tokens` | `address[]` | allowed tokens in constructor order |
| `nextEnvelopeId` | `uint256` | starts at 1 |
| `envelopes` | `mapping(uint256 => Envelope)` | see below |
| `claimed` | `mapping(uint256 => mapping(address => bool))` | shared and locked envelopes: one claim per recipient |
| `codeState` | `mapping(uint256 => mapping(address => CodeState))` | per-code: `Unused, Claimed, Revoked` |
| `_envelopesOf` | `mapping(address => uint256[])` | creator index |

`Envelope`: `creator`, `token`, `kind` (`Shared, Locked, PerCode`), `split` (`Equal, Lucky`), `state` (`Active, Cancelled, Refunded`), `slots`, `claimedCount`, `revokedCount`, `window`, `expiry`, `firstClaimAt`, `totalAmount`, `remainingAmount`, `claimSigner` (Shared), `lockedTo` (Locked), `seedHash` (Lucky), `codesRoot` (PerCode), `blessing`. The writer packs these for gas without changing behavior.

Constructor: `Kismet(address[] tokens)`. Requires 1 to 8 tokens, none zero, none repeated, each with `decimals()` between 2 and 18. Sets the EIP-712 domain to `("Kismet", "2")`. Emits `TokenAllowed` per token.

Write functions

| Function | Caller | State change | Events | Reverts when |
| --- | --- | --- | --- | --- |
| `createEnvelope(CreateParams)` where params are `token, kind (Shared or Locked), split, totalAmount, slots, expiry, window, claimSigner, seedHash, lockedTo, blessing` | Anyone | New envelope; pulls exactly `totalAmount` | `EnvelopeCreated` | token not allowed; `totalAmount < slots * minPerSlot`; expiry not in `(now, now + 365d]`; window not 0 or in `[60, 86400]`; blessing over 120 bytes; deposit not exactly received. Shared: slots not 1 to 500, `claimSigner == 0`, `lockedTo != 0`, Lucky with zero `seedHash`. Locked: slots != 1, `lockedTo == 0`, `claimSigner != 0`, Lucky, `window != 0` |
| `createPerCodeEnvelope(token, expiry, window, blessing, signers[], amounts[])` | Anyone | Computes the Merkle root from the lists, sums amounts, pulls the sum | `EnvelopeCreated`, `CodesPublished` | empty or over 1000 entries; length mismatch; signers not strictly ascending or any zero; any amount below `minPerSlot`; same token, expiry, window and blessing rules as above |
| `claim(id, recipient, seed, signature)` | Anyone | Pays the amount for the next spot; marks recipient; sets `firstClaimAt` on the first claim when `window > 0` | `EnvelopeClaimed` | not Shared; not Active; at or after effective expiry; no spots left; recipient zero; already claimed; Lucky seed wrong; signature invalid |
| `claimLocked(id)` | Anyone | Pays all remaining to `lockedTo` | `EnvelopeClaimed` | not Locked; not Active; at or after expiry; already claimed |
| `claimCode(id, recipient, signer, amount, proof[], signature)` | Anyone | Marks the code Claimed; pays `amount`; sets `firstClaimAt` on the first claim when `window > 0` | `EnvelopeClaimed` | not PerCode; not Active; at or after effective expiry; recipient zero; code not Unused; proof invalid; signature invalid; `amount > remaining` |
| `cancel(id)` | Creator | `state = Cancelled`; returns all remaining | `EnvelopeCancelled` | not creator; not Active; `claimedCount > 0` |
| `extend(id, newExpiry)` | Creator | Raises the absolute `expiry` | `EnvelopeExtended` | not creator; not Active; effective expiry already reached; `newExpiry <= expiry` or beyond `now + 365d` |
| `topUp(id, extraAmount, extraSlots)` | Creator | Adds tokens and/or spots to a Shared envelope | `EnvelopeToppedUp` | not creator; not Shared; not Active; effective expiry reached; both extras zero; slots would exceed 500; remaining would fall below `slotsLeft * minPerSlot`; deposit not exactly received |
| `refund(id)` | Anyone | `state = Refunded`; sends remaining to the creator | `EnvelopeRefunded` (includes the caller) | not Active; effective expiry not reached; nothing to refund; transfer fails |
| `refundMany(ids[])` | Anyone | Refunds every eligible id; skips the rest and any failing transfer; returns the count | one `EnvelopeRefunded` per success | more than 50 ids |
| `revokeCode(id, signer, amount, proof[])` | Creator | Marks the code Revoked; returns that amount to the creator | `CodeRevoked` | not creator; not PerCode; not Active; code not Unused; proof invalid |

Lucky payout (unchanged from v1 apart from the per-token minimum): for the last spot the payout is everything left; for Equal it is `remaining / slotsLeft`; for Lucky it is `min + keccak256(seed, claimedCount) % (cap - min + 1)` with `cap = min(2 * remaining / slotsLeft, remaining - (slotsLeft - 1) * min)`. The payout depends only on the committed seed, claim order, and the current remaining amount, never on the recipient or the timing. After `topUp` the remaining amount changes, so later payouts change; the seed does not.

Merkle tree (must match the TypeScript implementation byte for byte)
- Leaf: `keccak256(bytes.concat(keccak256(abi.encode(signer, amount))))` (double hash).
- Build: leaves in the given (ascending signer) order. Reduce by pairing neighbours with the sorted-pair hash (`OpenZeppelin Hashes.commutativeKeccak256`). An odd last node moves up unchanged. Repeat until one node remains. That node is `codesRoot`.
- Proof for a leaf: the sibling at each level where one exists. Verify with `MerkleProof.verify`.
- Shared test vectors live in `contracts/test/vectors/merkle.json` and are checked by both Solidity and TypeScript tests.

Read functions: `getEnvelope(id)`, `effectiveExpiry(id)`, `claimDigest(id, recipient)`, `hasClaimed(id, addr)`, `codeStatus(id, signer)`, `envelopesOf(creator)`, `allowedTokens()`, `tokenInfo(token)`, and the inherited `eip712Domain()`.

Modifiers: `nonReentrant` on every function that moves tokens. Creator-only checks are inline (`msg.sender == creator`).

Events

| Event | Parameters (indexed first) | When |
| --- | --- | --- |
| `TokenAllowed` | `token, decimals, minPerSlot` | constructor |
| `EnvelopeCreated` | `id, creator, token, kind, split, totalAmount, slots, expiry, window, claimSigner, lockedTo, blessing` | create |
| `CodesPublished` | `id, signers[], amounts[]` | per-code create (apps rebuild proofs from this) |
| `EnvelopeClaimed` | `id, recipient, amount` | any claim |
| `EnvelopeCancelled` | `id, creator, amount` | cancel |
| `EnvelopeExtended` | `id, newExpiry` | extend |
| `EnvelopeToppedUp` | `id, extraAmount, extraSlots` | top up |
| `EnvelopeRefunded` | `id, creator, caller, amount` | refund |
| `CodeRevoked` | `id, signer, amount` | revoke |

## Deployment and Initialization

Constructor-only initialization, no `initialize`, no proxy. The deploying key has no role afterward. Arc Testnet constructor argument: the two token addresses above. The initial token list cannot change; adding a token means deploying a new contract. Verify the source on the Arc Testnet explorer (Blockscout) with solc 0.8.28, EVM cancun, optimizer 200 runs.

## Upgradeability

None. Migration story: a new version is a new contract at a new address. The app treats contracts side by side; the code prefix (`LUCK-` for v1, `KSM-` for v2) says which contract a code belongs to, because envelope ids overlap. Old envelopes stay on their contract until claimed or refunded.

## Key Management and Signing

There are no administrative keys. Claims use EIP-712: `Claim(uint256 envelopeId,address recipient)` under the domain `("Kismet", "2", chainId, verifyingContract)`. The key that signs is derived in the browser from the code, so a code holder can authorize any recipient. Replay protection: the id is in the signed data, the domain separates contracts and chains, and a spent claim or code cannot be used again. There is no signature deadline; a signature is limited by the envelope's expiry. `ECDSA.tryRecover` rejects malleable (high-s) signatures.

## Security Considerations

| Vulnerability | Applicable? | Mitigation |
| --- | --- | --- |
| Reentrancy | Yes (token calls) | `nonReentrant` plus effects before interactions. `refundMany` updates state after a successful transfer under the lock |
| Access control | Yes | Only creator functions: `cancel`, `extend`, `topUp`, `revokeCode`; each checks `msg.sender == creator`. No admin |
| Integer overflow | Checked arithmetic | No `unchecked` blocks planned. Amounts are `uint128`; sums are checked on creation |
| Unchecked external call | Yes | `SafeERC20`; `trySafeTransfer` only in `refundMany`, where a failure means "skip" |
| Fee-on-transfer and rebasing tokens | Yes | Fixed token allowlist; balance-delta check on every deposit |
| Signature replay | Yes | Domain separator with chain and contract, envelope id in the data, claimed and code state |
| Front-running and MEV | Yes | Claims bind the recipient. Claim vs cancel: whoever lands first wins, and a claim before cancel leaves the creator the post-expiry refund. Revoke vs claim: first wins. Refund vs claim at the boundary: claim requires `now < effectiveExpiry`, refund requires `now >= effectiveExpiry`, so they never overlap |
| Price oracle or flash loans | No | No prices used |
| Denial of service | Yes | Loops are bounded (1000 codes at creation, 50 ids in a batch). Everything else is O(1). A blocklisted creator only blocks their own envelopes |
| Delegatecall or proxy | No | Not used |
| Timestamp dependence | Yes | Used for expiry and the Timed window. A validator can skew a timestamp by seconds; not used for randomness |
| Approval persistence | Yes | The contract never approves anyone. The app approves exact amounts |
| Centralization | Token level only | The issuer can pause or blocklist its token. Documented as a risk for creators and recipients |
| Blocklisted addresses (Arc) | Yes | A blocklisted recipient only fails their own claim. A blocklisted creator cannot be refunded or cancelled out; funds stay locked. We do not work around issuer compliance |
| Merkle second-preimage | Yes | Double-hashed leaves, sorted pairs, signers strictly ascending |
| Randomness | Yes | No block data. Lucky uses a committed seed and claim order, as in v1 |
| Rounding dust | Yes | Equal gives the last spot the remainder; Lucky is bounded so every spot gets at least the minimum |
| Stray tokens | Yes | No rescue role. Documented |
| Code guessing | Yes | 80-bit secrets (the app); each envelope signer is independent |
| Public data | Yes | Per-code signers and amounts are public in `CodesPublished`; Lucky seed is revealed by the first Lucky claim |

## Trust Model and Threat Analysis

| Privileged party | Worst case if compromised or malicious | Mitigation | Detection |
| --- | --- | --- | --- |
| Creator | Cancels before any claim, extends, tops up, revokes unused codes, refunds own money | These are the creator's own funds. Recipients have no claim before they claim | Events |
| Code holder | Claims any open spot, including for a stranger's address | Bearer by design; share codes privately; per-person codes and address lock reduce the risk | `EnvelopeClaimed` |
| Deployer | None | No role is created | N/A |
| Token issuer | Pauses or blocklists, freezing claims and refunds for that token | Out of our control; stated in the docs | Token events |

## Emergency Response and Circuit Breakers

None by design. There is no pause or rescue because either would be a privileged role over user funds. The only emergency path is a new contract and moving the app to it; existing envelopes remain refundable by anyone after expiry.

## Failure Scenarios

- A claim transfer reverts (blocklisted recipient, paused token): the whole claim reverts; the spot stays open and `remaining` is unchanged.
- `refundMany` meets a failing transfer: that envelope is skipped and stays Active (or its state is unchanged); others succeed.
- A creator funds a per-code envelope: the contract builds the root and sum itself, so the funds always equal the codes' total; an under-funded per-code envelope cannot exist.
- Someone claims just before a cancel: the cancel reverts (a claim exists); the creator refunds after expiry.
- Timed envelope, nobody claims: the absolute expiry applies, then anyone can refund.

## Priorities and Tradeoffs

| Decision | Tradeoff | Rationale and rejected options |
| --- | --- | --- |
| Immutable, no admin | Cannot fix a bug in place | A new contract is cheap on testnet; a proxy or owner is a privileged role over user funds |
| Fixed token allowlist | Adding a token needs a new contract | Arbitrary tokens can have hooks, fees, or pauses we cannot reason about |
| Permissionless refund, no bounty | No keeper incentive | A bounty invites MEV games; the app offers a one-tap refund instead |
| Contract builds the Merkle root | Creation cost grows with the number of codes | Takes away "root and funding do not match" bugs; storing each code would cost about 22,000 gas per code, while creating 1,000 codes this way costs about 4.7M gas in total |
| Codes published in an event | Public amounts and signer addresses | Links stay short; recipients rebuild proofs. A separate off-chain store would need a server |
| No onchain PIN | Weaker second factor | Hashed PINs are brute-forced instantly. The app offers an optional passphrase mixed into the signing key with a slow key-derivation function; the contract is unchanged. Short PINs only slow an attacker. The strong option is the address lock |
| Cancel only before any claim | Creator cannot pull back after a partial claim | Matches user expectation and Binance; the creator still gets the post-expiry refund |
| Top-up changes later Lucky payouts | Not a fixed schedule any more | Creators asked for live top-ups; the seed and order rules are unchanged |

## Testing Strategy

- Coverage target: at least 95% line and 90% branch for `Kismet.sol` (`forge coverage`).
- Unit tests: every function, every revert, exact time boundaries, Equal and Lucky payouts summing to the total, Timed windows, cancel, extend, top-up, refund, revoke, address lock, multi-token, fee-on-transfer token rejected, signature binding, Merkle proofs good and bad.
- Fuzz: payout sums, create parameters, amounts near the minimum, long proofs.
- Invariants (handler-based): S1 to S5 and S7, with several creators, recipients and tokens, random time jumps.
- Fork tests on Arc Testnet: real USDC and EURC, the seeded blocklisted address (`0x70997970C51812dc3A010C7d01b50e0d17dc79C8`), batch refund with a blocklisted creator, an expired and a paused-style failure path.
- Cross-implementation: the TypeScript tree builder passes the same vectors as Solidity.
- Static analysis: Slither. Gates: unit and invariant tests clean, both automated reviewers with no material findings, Slither with no unaddressed findings, then deploy. Command: `forge test`, then `forge coverage`.
- A maximum-depth automated review is not a substitute for an independent audit; one is required before any mainnet use.

## Third-party libraries

| Library | Version | Already a dependency? | Why | Reviewed? |
| --- | --- | --- | --- | --- |
| OpenZeppelin Contracts | 5.6.1 | Yes | EIP712, ECDSA, ReentrancyGuard, SafeERC20, MerkleProof, Hashes | Widely audited |
| forge-std | repo copy | Yes | Foundry tests | Test only |

## Monitoring and Alerting

| Event | Threshold | Severity | Action |
| --- | --- | --- | --- |
| `EnvelopeCreated` with a very large `totalAmount` | Above an agreed limit | Info | Watch |
| Repeated failed `refundMany` | Many skips for the same token | Medium | Check whether the issuer paused the token |
| `EnvelopeClaimed` spikes on one envelope | Many claims in one block | Info | Possible leaked code |

## Cross-Functional Stakeholders

Contract design (this doc), security review (automated now, independent later), app (frontend integration), operations (explorer verification and release notes).

## Common Patterns / Worked Examples

1. Timed lucky drop: creator creates a Shared Lucky envelope with `window = 600` and a 3-day absolute expiry, and shows the QR code. The first claim sets `firstClaimAt`. Claims stop at `firstClaimAt + 600 s`, then anyone calls `refund` and the rest returns to the creator.
2. Gift list in one transaction: the app generates 20 codes, sorts the signer addresses, and calls `createPerCodeEnvelope`. The contract computes the root, sums the amounts, pulls the funds, and emits `CodesPublished`. Each person scans their code; the app rebuilds the proof from the event and calls `claimCode`. The creator revokes one unused code and gets that amount back at once.
3. Direct gift: `createEnvelope` with `kind = Locked` and `lockedTo = friend`. Anyone (including the app) can call `claimLocked`; the money goes to the friend.
