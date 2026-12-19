# Kismet

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

Kismet is a USDC lucky money envelope dapp on Arc Testnet. A creator funds an envelope (USDC or EURC) and gets a code `KSM-<id>-XXXX-XXXX-XXXX-XXXX` for the current contract, or `LUCK-<id>-...` for envelopes on the first contract (legacy `LOC-` also parses). An envelope reserved for one wallet has the bare code `KSM-<id>`. Recipients enter the code (or open the share link, code in the `#fragment`) to claim.

## Deployed Contracts

- Kismet v2 (Arc Testnet, current): `0xb94f53d6c2d9f90b0770f915e52e7d7cde3b1a7d`, deploy tx `0x11f1dee377fd9861c72e5c7cb6cfb8958793c177bafc2a92df6c47ab01b5c074`, verified. In `.env` as `VITE_KISMET_ADDRESS` and `VITE_KISMET_DEPLOY_TX`; ABI in `src/lib/kismet-abi.ts` (regenerate from `contracts/out/Kismet.sol/Kismet.json` after a contract change). Allowed tokens (fixed at deploy): USDC `0x3600...0000` and EURC `0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a`. Design: `contracts/Kismet-design.md`. Kinds: Shared (one code, Equal or Lucky), Locked (one wallet), PerCode (Merkle tree, one code per person, tree helper `src/lib/merkle.ts`, shared test vectors `contracts/test/vectors/merkle.json`). Review notes: Lucky is a deterministic sequence set by the creator's seed (accepted by design, documented in the contract); a final low-severity suggestion to add more data to revert errors was left as is. Slither reported only noise (zero-initialised locals, ignored third return of `tryRecover`, timestamp checks).
- Envelope ids restart on each contract, so anything stored per envelope is scoped by contract version: `locla:*` keys are v1, `kismet:*` keys are v2 (`locla:secrets`, `kismet:secrets`, `kismet:gift:<owner>:<id>` for per-person secrets, `*:created:<id>`, `*:occasion:<id>`). Code prefix decides the contract (`parseCode().version`).
- When adding a token, redeploy: the allowlist is a constructor argument. Add it to `src/lib/tokens.ts`.
- LocLa (Arc Testnet): `0x8e3ea939373861ca323b0f124d133af9cfdabc55`, deploy tx `0x7fe578424847a6e00fae3a52b4625f6d0084b65f5c39cdab5e2efc1ba3fa79da`. Address is in `.env` as `VITE_LOCLA_ADDRESS`; ABI in `src/lib/locla-abi.ts` (regenerate from `contracts/out/LocLa.sol/LocLa.json` after any contract change).

## Design Notes

- The 16-char secret never goes onchain. It derives a signing key (address stored as `claimSigner`) and a seed (hash stored as `seedHash`, Lucky mode). Claims need an EIP-712 `Claim(envelopeId, recipient)` signature, which binds the recipient and prevents front-running.
- Lucky payouts depend only on claim order and a creator-committed seed, never on block data (Arc `prevrandao` is always 0).
- Created-envelope secrets and received history live in `localStorage` (this device only).
- UI copy is English only (global audience). All user-facing strings live in `src/i18n/en.ts`; components import `t` from `@/i18n` (`t.section.key`) and dates use `LOCALE` (`en-US`). Never hardcode UI text in components; add a key to `en.ts`. Keep the product copy free of country-specific references.
- Claims list: `src/lib/claims.ts` reads `EnvelopeClaimed` logs from the explorer API (any block range, CORS open) and falls back to chunked `eth_getLogs` (public Arc RPC allows at most 10,000 blocks per call). Creation block is cached in `localStorage` (`locla:created:<id>`).
- Sharing: the claim link is a bearer secret. `src/lib/shareIntents.ts` sends it only through private channels (Telegram, WhatsApp, email, SMS); the X post links to the app only and must never contain a code. The card image and QR contain the code, so they are labelled private. Links always come from `buildShareLink()`.
- Contract is verified on the explorer (Blockscout) with solc 0.8.28, cancun, optimizer 200. Tests live in `tests/` (`bun run test`).
- Themes: light/dark via CSS variables (`R G B` channels) in `src/index.css`, mapped to Tailwind tokens in `tailwind.config.js`. Use semantic tokens in components (`bg-surface`, `bg-surface-muted`, `text-fg`, `text-fg-muted`, `text-accent`, `text-success`, `bg-success-soft`, `bg-warn-soft`, `bg-danger-soft`); never raw hex or `bg-white`/`text-black`. Brand fills (`lixi`, `gold`, `jade`, `peach`, `plum`) are fixed and the envelope artwork, QR code and share-card image deliberately do not change with the theme (QR must stay dark on white). Text that sits on the gold envelope paper uses `text-plum` / `text-lixi-700`. Theme state: `src/theme/` (`ThemeProvider`, `useTheme`), picker: `ThemeSwitch`, stored in `localStorage` as `locla:theme`; `index.html` sets `data-theme` before first paint. ConnectKit and the toaster follow it through `ThemedProviders`. `tests/theme-contrast.test.ts` checks contrast of every token pair, so adjust it when adding colours.
- Palette and fonts are defined in `tailwind.config.js` and `src/index.css`.

## Superpowers skills (apply on every prompt)

The skills from https://github.com/obra/superpowers (MIT) are installed in `.agents/skills/` (brainstorming, writing-plans, executing-plans, systematic-debugging, test-driven-development, verification-before-completion, requesting-code-review, receiving-code-review, dispatching-parallel-agents, subagent-driven-development, using-git-worktrees, finishing-a-development-branch, writing-skills, diagnosing-superpowers, using-superpowers).

Rule for every user prompt, before acting:
1. Read `.agents/skills/using-superpowers/SKILL.md` and follow it: decide which superpowers skills apply to the request, read each applicable `SKILL.md` in full, and follow it.
2. Typical routing: a new feature or behavior change starts with brainstorming, then writing-plans; a bug or failing check starts with systematic-debugging; implementation follows test-driven-development where tests are practical; before saying work is done, follow verification-before-completion (run the checks and read the output).
3. Where a superpowers skill conflicts with Arc Studio's built-in workflow (for example asking clarifying questions, git worktrees, committing, or the Solidity pipeline), the Arc Studio workflow wins and the skill's other steps still apply.

## UI/UX Pro Max skills (apply to every UI task)

The skills from https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (MIT) are installed in `.agents/skills/`: `ui-ux-pro-max` (searchable design intelligence, run with `python3 scripts/search.py` from its folder), `design`, `design-system`, `brand`, `ui-styling`, `banner-design`, `slides`.

Rule for every prompt that adds or changes anything visible (pages, components, layout, color, typography, motion, accessibility):
1. Read `.agents/skills/ui-ux-pro-max/SKILL.md` in full and follow its workflow: analyze the product, query the search tool for style, color, typography and UX guidelines (verify the result fits before applying it), then apply the guidance and its pre-delivery checklist (`references/pro-rules.md`).
2. Read the other skills only when the task matches them (`design-system` for tokens, `ui-styling` for Tailwind components, `brand` or `banner-design` or `slides` for those deliverables).
3. Arc Studio's own `frontend-design` skill still applies and wins on conflicts (Arc fonts and tokens unless the project already defines its own, no emojis as icons, share-link rules, money-flow states). Do not let the search tool write files outside the project (`--persist` and `--output-dir` need an absolute project path).

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: Arc Testnet (Chain ID: 5042002, imported from `viem/chains`)
- Token: USDC (6 decimals) (Address: 0x3600000000000000000000000000000000000000, Chain: Arc Testnet)
- Toasts: Sonner

## Key Files

- `src/App.tsx` - Main application logic
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run dev
```

## Group A upgrades (occasions, recoverable codes, gift list, QR scanner, bridge, PWA)

- Occasions: `src/lib/occasions.ts` holds the templates (palette, seal word via `t.occasions`). The template travels in the share link as `#LUCK-...&t=<id>` and is parsed by `parseCode`. It is cosmetic only. Envelope colours are fixed brand colours (not theme tokens).
- Recoverable codes: `src/lib/backupKey.ts`. The code secret comes from a wallet signature of a fixed message (index = the envelope's position in `envelopesOf`). Restore always verifies against the onchain `claimSigner`. The signature stays in memory only. Old random-code envelopes cannot be restored.
- Gift list: `src/lib/giftList.ts` (parsing, CSV with formula-injection protection) and `GiftList.tsx`. One approval for the total, then one single-spot envelope per person, sequentially.
- Notifications and stats: `useClaimNotifications` (derives unseen claims from `localStorage` `locla:seen:<owner>`), `src/lib/stats.ts`.
- QR scanner: `QrScanner.tsx` (lazy). Native `BarcodeDetector`, `jsqr` fallback. Only Kismet codes are accepted (`src/lib/qrPayload.ts`).
- Add funds: `src/lib/bridge.ts` (Bridge Kit, lazy). Uses Circle's forwarding service, so only the source chain needs gas. `src/lib/walletChains.ts` adds a missing chain to the wallet before switching.
- Bundle: `vite.deploy.config.ts` puts everything reachable from the first page in one `vendor` chunk (ConnectKit needs that) and everything only loaded on demand in `on-demand`. Always run `bun run build:deploy && bun run smoke` after dependency changes. If a deployed site is ever blank, rebuild with `CHUNKS=single bun run build:deploy` as the fallback.
- PWA: `public/manifest.webmanifest`, `public/sw.js` (pages network first, hashed assets cache first, same-origin GET only), registered in production by `src/lib/registerSw.ts`. Bump `CACHE` in `sw.js` if the caching rules change.
- Safety net: before bulk-editing a file with a script, never open it for writing before reading it (a truncated file can be restored with `git checkout HEAD -- <file>` only if the work is committed).
