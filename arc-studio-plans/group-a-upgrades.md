## Implementation Plan: Kismet Group A Upgrades

### Summary
Nine upgrades that need no contract change: occasion templates, recoverable codes from a wallet signature, gift lists, claim notifications, sender stats, smaller bundle, PWA, in-app QR scanner, and bridging USDC to Arc Testnet.

Scope notes versus the original group A table:
- Card onramp is out of scope: it needs a server session route and a server-only API key, and the site is static on Netlify. Moved to group D.
- EURC swap is deferred: the contract only accepts USDC, so it only makes sense with a multi-token contract v2 (group C). "Add funds" is bridge-only (USDC, browser-side, no kit key).
- Bundle reduction carries risk (production-only chunk errors). Measure first, change conservatively, revert if the target is missed or an error appears.

### Architecture
- Blockchain / contract: Arc Testnet; `LocLa` unchanged. Features only read existing events or call existing functions.
- Occasion templates: General, Diwali, Eid, Christmas, New Year, Birthday, Thank you. Each has envelope palette, seal word, suggested blessings, and share-card variant. The template travels in the share link as `#LUCK-...&t=diwali` (code stays after `#`) and is stored locally for the sender. Missing param falls back to General (cosmetic only).
- Recoverable codes: one `personal_sign` of a clearly worded "Kismet backup key v1" message (not a transaction). Code i = keccak256(signature, i), i = position of the envelope in the creator's list. Restore tries an index window and verifies every derived key against the on-chain `claimSigner`. Signature held in memory only. EOA wallets only; smart-contract or non-deterministic wallets fall back to random codes with a notice. Old random-code envelopes are not recoverable.
- Gift list: paste up to 20 lines `name, amount`. One USDC approval for the total, then one single-slot envelope per line, sequentially, with per-row progress and resume on failure. CSV export (name, code, link) with CSV-injection protection (cells starting with = + - @ are prefixed).
- Notifications: periodic check of claimed counts on the sender's open envelopes vs last-seen values stored locally; toast "0x..ab claimed 1.20 USDC from #N" and a dot badge on the "My envelopes" tab.
- Sender stats: total sent, waiting to be claimed, open envelopes, claim rate (sum claims / sum slots), all from existing `getEnvelope` data.
- Bundle: measure with a bundle report; lazy-load share card, QR, scanner, bridge; refine manual chunks so wallet SDKs that are only dynamically imported load on demand. Target: at least 30% less initial transfer, else keep the current setup.
- PWA: web manifest, PNG icons generated from one SVG, hand-written service worker (network-first HTML, cache-first hashed assets, same-origin GET only, never RPC or explorer), registered in production only.
- QR scanner: `BarcodeDetector` when present, lazy `jsqr` fallback; explicit states for denied permission, no camera, insecure context; camera tracks always stopped on close or detection.
- Add funds (bridge): `@circle-fin/bridge-kit` with the Viem adapter for browser wallets (Bridge Kit >= 1.16.0, adapter-viem-v2 >= 1.19.2 for Arc Testnet). Show source chain, amount, fees, and recipient; user click is the confirmation; step tracking and retry on soft failure; link to the Circle faucet for source-chain test USDC.
- UI: semantic theme tokens, all strings in `src/i18n/en.ts`, verified in light and dark.
- Wallet: ConnectKit unchanged.

### Files to Create/Modify
1. `src/lib/occasions.ts`: templates, palettes, seal words, blessings, `&t=` parsing.
2. `src/components/EnvelopeArt.tsx` (modify): `occasion` prop for colors and seal word.
3. `src/lib/envelopeCard.ts` (modify): per-occasion share card.
4. `src/lib/loc.ts` (modify): parse code with occasion, store occasion with secret.
5. `src/lib/backupKey.ts` (new): message, derive code i, restore window, verify against `claimSigner`.
6. `src/components/CreateEnvelope.tsx` (modify): occasion picker, recoverable-code option.
7. `src/components/ClaimEnvelope.tsx` (modify): occasion rendering, scan-QR button.
8. `src/components/MyEnvelopes.tsx` (modify): stats strip, "Restore codes", notification badge.
9. `src/lib/giftList.ts` (new): parsing, validation, CSV with injection protection.
10. `src/components/GiftList.tsx` (new): gift list screen.
11. `src/hooks/useClaimNotifications.ts` (new): polling and toasts.
12. `src/lib/stats.ts` (new) and `src/components/SenderStats.tsx` (new).
13. `src/components/QrScanner.tsx` (new, lazy).
14. `src/components/AddFunds.tsx` and `src/lib/bridge.ts` (new, lazy).
15. `src/App.tsx` (modify): navigation for Gift list and Add funds, lazy tabs.
16. `vite.deploy.config.ts` (modify): chunk strategy.
17. `public/manifest.webmanifest`, `public/sw.js`, `public/icon.svg`, `public/icons/*.png`, `scripts/make-icons.ts` (new).
18. `index.html`, `src/main.tsx` (minimal modify; preserve the user's edits): manifest link, production-only service worker registration.
19. `src/i18n/en.ts` (modify): all new strings.
20. `package.json` (modify): add `@circle-fin/bridge-kit`, `@circle-fin/adapter-viem-v2`, `jsqr`, and an icon-generation dev dependency.
21. `tests/occasions.test.ts`, `tests/backupKey.test.ts`, `tests/giftList.test.ts`, `tests/stats.test.ts`, `tests/qrPayload.test.ts` (new): pure-function tests.
22. `README.md`, `AGENTS.md` (modify): document the features and rules.

### Build Sequence
1. Milestone 1: occasion templates, sender stats, claim notifications. Test; check light and dark.
2. Milestone 2: recoverable codes and "Restore codes", then gift list with CSV export. Test the full loop: create on one device, clear local data, restore.
3. Milestone 3: in-app QR scanner and bridge (both lazy).
4. Milestone 4: bundle measurement and chunk changes, then PWA (manifest, icons, service worker). Compare sizes before and after. Build and deploy to Netlify so the production build can be opened and checked.
5. After each milestone: `bun run check`, `bun run test`, update docs, and report what was verified and what needs a manual check.

### Done When
- [ ] Seven occasion templates selectable at creation; envelope and share card follow it; the share link carries it and recipients see it.
- [ ] Codes created with recoverable mode can be restored on another device from the wallet alone and always match the on-chain `claimSigner`; unsupported wallets get a clear notice.
- [ ] Gift list creates the right number of single-slot envelopes with per-row progress, resume on failure, and safe CSV export.
- [ ] A toast and a badge appear when an open envelope gets new claims.
- [ ] Stats strip matches the connected account's real data.
- [ ] In-app QR scanner opens the right envelope; every camera error state has a clear message and the camera is always released.
- [ ] Bridging USDC from a testnet source chain to Arc Testnet completes, with fees and confirmation shown before sending, step tracking, and retry.
- [ ] The app installs to the home screen, reloads quickly, and never serves a stale build after a deploy.
- [ ] Initial transfer size drops by at least 30% with no ReferenceError on the deployed site; otherwise the current chunk setup is kept.
- [ ] All new strings are in `en.ts`; correct in light and dark; `bun run check` and `bun run test` clean; create, claim, and refund logic unchanged.

## Ready to build?
