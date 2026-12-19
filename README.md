# Kismet

Kismet is a lucky money envelope dapp on Arc Testnet: you fund an envelope with USDC or EURC, get a code, and send the code (or a link) to the people you want to gift so they can claim it.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Send luck: choose the currency (USDC or EURC), the amount, number of recipients, how to split it (equal or lucky draw), expiry, and a blessing. You can also reserve an envelope for one wallet address, or set a claim window that starts when the first person claims (good for showing a QR code at an event). Pick an occasion (Classic, Diwali, Eid, Christmas, New Year, Birthday, Thank you) to change how the envelope looks.
- Recoverable codes: make a code from your wallet so you can bring it back on any device with "Restore codes".
- Gift list: paste up to 200 names and amounts to create one envelope with a separate code for each person (one transaction), then download the codes as a CSV. You can revoke any code that was not used yet.
- Take it back: cancel an envelope before anyone claims, add days, add funds or spots, and refund every expired envelope in one tap. Anyone can trigger a refund after expiry, and the money always goes back to the sender.
- Add funds: bridge test USDC to Arc Testnet from another testnet.
- Claim: enter a code, open a link, or scan a QR code with your camera to receive USDC in your wallet.
- My envelopes: totals for everything you sent, the envelopes themselves, their codes, refunds after expiry, and what you received on this device. You get a notice when someone claims one of your envelopes.
- Who claimed: open an envelope's claims to see each recipient, the amount, and the luckiest claim of a lucky draw.
- Themes: Light, Dark, or System (follows your device). The choice is remembered on this device.
- Install: Kismet can be added to your home screen and opens quickly.
- Share: every envelope gets a QR code, a downloadable card image, and one-tap sharing to Telegram, WhatsApp, email and SMS. Posting on X only links to the app and never includes a code.

## Tech stack

- React 18, Vite, TypeScript, Tailwind CSS
- wagmi, viem, ConnectKit
- Circle Bridge Kit (add funds)
- Solidity 0.8.28 and Foundry (current contract `contracts/Kismet.sol`, first version `contracts/LocLa.sol`)
- Network: Arc Testnet, tokens: USDC and EURC

## Development

Prerequisites: Bun, Foundry.

```bash
bun install
bun run dev
```

Other commands:

```bash
bun run check            # lint and typecheck
bun run test             # unit tests for the pure logic (links, claims, codes, themes, gift lists)
bun run build:deploy     # production build
bun run smoke            # start the production build in a fake browser and open the lazy screens
bun scripts/make-icons.ts  # redraw the app icons
bun run contracts:build  # compile the contract
bun run contracts:test   # run contract tests (unit, fuzz, invariant and fork tests)
bun scripts/make-merkle-vectors.ts  # rewrite the shared test vectors for the per-person codes
```

### Environment variables

- `VITE_KISMET_ADDRESS`: address of the current Kismet contract on Arc Testnet (public value).
- `VITE_KISMET_DEPLOY_TX`: its deployment transaction hash (optional, used to find where to start reading events).
- `VITE_LOCLA_ADDRESS`, `VITE_LOCLA_DEPLOY_TX`: the first contract. Envelopes sent before the upgrade still live there and keep working.
- `RPC_PROXY_BASE_URL`, `RPC_PROXY_TOKEN`, `RPC_PROXY_CHAINS`: provided by Arc Studio, optional outside Arc Studio.

## Contract

The current contract is `contracts/Kismet.sol`, verified on the Arc Testnet explorer: https://explorer.testnet.arc.io/address/0xb94f53d6c2d9f90b0770f915e52e7d7cde3b1a7d

The first version, `contracts/LocLa.sol`, is also verified: https://explorer.testnet.arc.io/address/0x8e3ea939373861ca323b0f124d133af9cfdabc55

Neither contract has an owner or admin, and neither can be upgraded. The design and its security notes are in `contracts/Kismet-design.md`. It has been through an automated security review and a large test suite, but not an independent audit.

To verify again after a redeploy:

```bash
forge verify-contract <address> contracts/Kismet.sol:Kismet --chain-id 5042002 \
  --verifier blockscout --verifier-url https://explorer.testnet.arc.io/api/ \
  --compiler-version 0.8.28 --evm-version cancun --num-of-optimizations 200 \
  --constructor-args $(cast abi-encode "constructor(address[])" "[0x3600000000000000000000000000000000000000,0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a]") --watch
```

## Notes

The app runs on testnet only. Recipients need a little test USDC in their wallet to pay the network fee. Anyone who has a code can claim the envelope, so only share it with the person you want to gift. Lucky draws are not random: the amounts follow a sequence the sender fixed in advance, so use them for fun, not for anything that needs a fair draw. The token issuer can pause or block a token, and then claims and refunds in that token stop working.
