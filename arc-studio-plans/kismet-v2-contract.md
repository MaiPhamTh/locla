## Implementation Plan: Kismet v2 contract (Group C)

### Summary
Write, test, security-review and deploy the `Kismet` v2 contract on Arc Testnet with: permissionless refund, early cancel, extend and top-up, Timed mode, per-person codes (Merkle) with revoke, address lock, and multiple tokens (USDC, EURC). Then upgrade the app to work with v1 and v2 side by side. Old envelopes stay on v1.

### Key decisions (defaults, changeable before build)
- One immutable contract. No owner, no admin, no proxy, no pause. Token-level pause or blocklist by the issuer is documented as a risk.
- Token allowlist fixed at deploy (USDC `0x3600000000000000000000000000000000000000`, EURC `0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a` on Arc Testnet, both 6 decimals). Not arbitrary ERC-20s.
- Contract name `Kismet`, EIP-712 domain ("Kismet", "2"), new code prefix `KSM-` (v1 keeps `LUCK-`) because envelope ids overlap between contracts.
- No onchain PIN (a hashed PIN is brute-forced instantly). Optional client-side passphrase mixed into the signing key with a slow KDF; contract unchanged. Strong second factor onchain = `lockedTo`.
- Refund has no bounty. The app shows a one-tap "Refund all expired" banner; it never sends transactions silently.
- Testnet only. Mainnet requires an independent audit and explicit confirmation.

### Architecture
- Solidity 0.8.28, EVM cancun, Foundry, OpenZeppelin (EIP712, ECDSA, SafeERC20, ReentrancyGuard, MerkleProof).
- Envelope state: Active, Cancelled, Refunded (terminal). Effective expiry = `expiry` before the first claim; for Timed, `min(expiry, firstClaimAt + window)` after it.
- Kinds: Shared (one code, Equal or Lucky with seed commitment as in v1), Locked (1 spot, only `lockedTo` receives, no signature, anyone may trigger), PerCode (N codes, fixed amount each).
- PerCode: the contract builds the Merkle root from the submitted (signer, amount) lists, requires signers in strictly ascending order (no duplicates) and amounts summing exactly to the funded total, and emits `CodesPublished(id, signers, amounts)` so apps can rebuild proofs. Max 1,000 codes. Claim needs a proof plus a signature from the code's key. `revokeCode` (creator only, unused code, proof required) returns that code's amount to the creator.
- Write functions: createEnvelope, createPerCodeEnvelope, claim, claimLocked, claimCode, cancel (only before any claim), extend (only before expiry), topUp (Shared only, before expiry), refund (anyone, after effective expiry, funds always to the creator), refundMany (skips failing envelopes), revokeCode.
- Invariants: per token, contract balance >= sum of remaining of open envelopes; claimedCount <= slots; one claim per (envelope, recipient); terminal states never change; funds only go to a valid recipient or the creator.
- Arc specifics: use only the ERC-20 interface of USDC; transfers to or from blocklisted addresses revert, so a bad recipient only fails its own claim and a blocklisted creator cannot be refunded; batch refund must tolerate this; fork tests are required because local EVMs do not reproduce blocklist or the USDC precompile.
- App: contract registry (v1 and v2), code prefix selects the contract, all "USDC" strings become token-aware, proofs rebuilt from `CodesPublished`, one-tap refund banner, notifications and stats across both contracts.

### Files to Create/Modify
1. `contracts/Kismet-design.md` (new): design doc for review before code (goals, actors, trust model, flow of funds, security table, failure scenarios, rejected alternatives).
2. `contracts/Kismet.sol` (new): the v2 contract.
3. `contracts/test/Kismet.t.sol` (new): unit tests.
4. `contracts/test/Kismet.invariants.t.sol` (new): invariant tests with a handler.
5. `contracts/test/KismetFork.t.sol` (new): fork tests on Arc Testnet (real USDC and EURC, blocklisted test address).
6. `contracts/test/mocks/MockERC20.sol`, `FeeOnTransferToken.sol`, `RevertingToken.sol` (new).
7. `contracts/test/vectors/merkle.json` (new): shared vectors so Solidity and TypeScript build the same tree.
8. `foundry.toml` (modify): Arc Testnet endpoint for fork tests.
9. `src/lib/kismet.ts`, `src/lib/contracts.ts` (new): v2 ABI and the v1/v2 registry.
10. `src/lib/merkle.ts` (new): tree and proof building identical to the contract.
11. `src/lib/tokens.ts` (new): token info and formatting.
12. `src/lib/loc.ts`, `src/lib/claims.ts`, `src/lib/stats.ts` (modify): `KSM-` codes, per-contract events, per-token totals.
13. `src/components/CreateEnvelope.tsx` (modify): token choice, Timed, address lock, optional passphrase.
14. `src/components/ClaimEnvelope.tsx` (modify): Locked and PerCode claims.
15. `src/components/MyEnvelopes.tsx` (modify): cancel, extend, top-up, revoke, refund, v1 and v2 together.
16. `src/components/GiftList.tsx` (modify): one PerCode envelope instead of N envelopes.
17. `src/hooks/useExpiredRefunds.ts`, `src/components/RefundBanner.tsx` (new): find expired envelopes and refund in one transaction.
18. `src/hooks/useClaimNotifications.ts`, `src/hooks/useUsdc.ts` (modify): both contracts, per-token balances.
19. `src/i18n/en.ts` (modify): new strings.
20. `tests/merkle.test.ts`, `tests/tokens.test.ts`, `tests/codePrefix.test.ts` (new).
21. `README.md`, `AGENTS.md`, `.env` (modify): docs, `VITE_KISMET_ADDRESS`, verify command.

### Build Sequence
1. Spec: write `contracts/Kismet-design.md`, run its reviewability checklist, stop for the user's approval.
2. Core contract: multi-token, Shared and Locked, permissionless refund, cancel, extend, top-up, Timed. Compile.
3. Core unit tests until clean.
4. PerCode module and revoke; `src/lib/merkle.ts`; shared vectors; cross-check Solidity and TypeScript.
5. Invariant tests, fuzzing of payout sums, fork tests on Arc Testnet.
6. Maximum-severity security review with both reviewers, fix loop (at most three rounds, each change stated before it is made), then Slither.
7. Deploy to Arc Testnet and verify with `forge verify-contract` (Blockscout). Record the address in `.env`.
8. App integration: registry, `KSM-` codes, create and claim for the new kinds, management actions, refund banner, EURC, Gift List as one envelope.
9. App tests, `bun run check`, `bun run test`, build smoke test, docs.
10. Deploy to Netlify and announce, only when asked.

Test list: invalid create params (token not allowed, slots, expiry, minimum, lock with several spots, bad Merkle data, unsorted signers), fee-on-transfer token rejected; claims (signature, recipient binding, double claim, exact expiry boundary, Equal and Lucky sum to total, last spot takes remainder, wrong seed); Timed (first claim starts the window, late claims rejected, refund at window end, absolute expiry still caps); cancel, extend, top-up (permissions, valid states, no revival after expiry, claim-then-cancel rejected, Lucky after top-up); refund (anyone can call, funds always to creator, double refund, early refund rejected, `refundMany` skips failures such as a blocklisted creator); PerCode (valid and invalid proofs, reused code, revoke, revoke after use, exact total, 1,000 codes within gas); multi-token on fork (USDC and EURC, no mixing); invariants (balance covers remaining, no over-claim, terminal states final).

### Done When
- [ ] The design doc is approved before any contract code is written.
- [ ] `forge test` is clean (unit, invariant, fork) with a gas report for a 1,000-code envelope.
- [ ] Both security reviewers report no material findings and Slither has no unaddressed findings.
- [ ] The contract is deployed on Arc Testnet and verified (`is_verified: true`).
- [ ] Shared Merkle vectors pass in Solidity and TypeScript.
- [ ] The app can create and claim Equal, Lucky, Timed, Locked and PerCode envelopes in USDC and EURC.
- [ ] Creators can cancel, extend, top up and revoke from the app; the one-tap refund banner works for expired envelopes.
- [ ] v1 envelopes still view, claim and refund; `LUCK-` and `KSM-` codes open the right contract.
- [ ] `bun run check`, `bun run test` and the build smoke test are clean; all new strings are in `en.ts`; light and dark both correct.
- [ ] README and AGENTS.md document the risks (bearer codes, issuer pause or blocklist, no independent audit) and the conditions for considering mainnet.

## Ready to build?
