# Kismet

Kismet is a lucky money envelope dapp on Arc Testnet: you fund an envelope with USDC, get a code, and send the code (or a link) to the people you want to gift so they can claim it.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Send luck: choose the amount, number of recipients, how to split it (equal or lucky draw), expiry, and a blessing.
- Claim: enter a code or open a link to receive USDC in your wallet.
- My envelopes: see the envelopes you sent, copy their codes again, refund what is left after expiry, and see what you received on this device.
- Who claimed: open an envelope's claims to see each recipient, the amount, and the luckiest claim of a lucky draw.
- Themes: Light, Dark, or System (follows your device). The choice is remembered on this device.
- Share: every envelope gets a QR code, a downloadable card image, and one-tap sharing to Telegram, WhatsApp, email and SMS. Posting on X only links to the app and never includes a code.

## Tech stack

- React 18, Vite, TypeScript, Tailwind CSS
- wagmi, viem, ConnectKit
- Solidity 0.8.28 and Foundry (contract in `contracts/LocLa.sol`)
- Network: Arc Testnet, token: USDC

## Development

Prerequisites: Bun, Foundry.

```bash
bun install
bun run dev
```

Other commands:

```bash
bun run check            # lint and typecheck
bun run test             # unit tests for share links and claim parsing
bun run contracts:build  # compile the contract
bun run contracts:test   # run contract tests
```

### Environment variables

- `VITE_LOCLA_ADDRESS`: address of the deployed Kismet contract on Arc Testnet (public value).
- `VITE_LOCLA_DEPLOY_TX`: deployment transaction hash (optional, for reference).
- `RPC_PROXY_BASE_URL`, `RPC_PROXY_TOKEN`, `RPC_PROXY_CHAINS`: provided by Arc Studio, optional outside Arc Studio.

## Contract

The contract source is `contracts/LocLa.sol`. It is verified on the Arc Testnet explorer: https://explorer.testnet.arc.io/address/0x8e3ea939373861ca323b0f124d133af9cfdabc55

To verify again after a redeploy:

```bash
forge verify-contract <address> contracts/LocLa.sol:LocLa --chain-id 5042002 \
  --verifier blockscout --verifier-url https://explorer.testnet.arc.io/api/ \
  --compiler-version 0.8.28 --evm-version cancun --num-of-optimizations 200 \
  --constructor-args $(cast abi-encode "constructor(address)" 0x3600000000000000000000000000000000000000) --watch
```

## Notes

The app runs on testnet only. Recipients need a little test USDC in their wallet to pay the network fee. Anyone who has a code can claim the envelope, so only share it with the person you want to gift.
