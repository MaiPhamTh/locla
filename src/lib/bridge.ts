import { BridgeKit, Blockchain } from '@circle-fin/bridge-kit'
import { createViemAdapterFromProvider } from '@circle-fin/adapter-viem-v2'
import type { EIP1193Provider } from 'viem'
import { toStepEvent, type StepEvent } from './bridgeEvents'
import { withAddChainFallback } from './walletChains'

/**
 * Bring test USDC to Arc Testnet from another testnet, with Circle's Bridge Kit (CCTP).
 * This file pulls in the whole SDK, so the screen loads it only when someone starts a bridge.
 * Circle's forwarding service submits the final mint, so you only pay gas on the source chain.
 */

export const SOURCES = [
  { chain: Blockchain.Ethereum_Sepolia, label: 'Ethereum Sepolia' },
  { chain: Blockchain.Base_Sepolia, label: 'Base Sepolia' },
  { chain: Blockchain.Arbitrum_Sepolia, label: 'Arbitrum Sepolia' },
  { chain: Blockchain.Optimism_Sepolia, label: 'Optimism Sepolia' },
  { chain: Blockchain.Avalanche_Fuji, label: 'Avalanche Fuji' },
  { chain: Blockchain.Polygon_Amoy_Testnet, label: 'Polygon Amoy' },
] as const

export type SourceChain = (typeof SOURCES)[number]['chain']
export type BridgeAdapter = Awaited<ReturnType<typeof createViemAdapterFromProvider>>
export type BridgeResult = Awaited<ReturnType<BridgeKit['bridge']>>

export async function createAdapter(provider: unknown): Promise<BridgeAdapter> {
  return createViemAdapterFromProvider({ provider: withAddChainFallback(provider as EIP1193Provider) })
}

export interface FeeLine {
  kind: 'kit' | 'provider' | 'forwarder' | 'gas'
  token: string
  amount: string
  /** Chain name for gas lines. */
  chain?: string
}

const params = (adapter: BridgeAdapter, source: SourceChain, amount: string) => ({
  from: { adapter, chain: source },
  to: { adapter, chain: 'Arc_Testnet' as const, useForwarder: true },
  amount,
})

export async function estimateFees(adapter: BridgeAdapter, source: SourceChain, amount: string): Promise<FeeLine[]> {
  const estimate = await new BridgeKit().estimate(params(adapter, source, amount))
  const lines: FeeLine[] = []
  for (const fee of estimate.fees) {
    if (fee.amount !== null && !fee.error) lines.push({ kind: fee.type, token: fee.token, amount: fee.amount })
  }
  for (const gas of estimate.gasFees) {
    // `fee` is already a human-readable amount in the chain's gas token.
    if (gas.fees) lines.push({ kind: 'gas', token: gas.token, amount: gas.fees.fee, chain: String(gas.blockchain) })
  }
  return lines
}

export interface BridgeOutcome {
  ok: boolean
  /** Keep this to resume a transfer that stopped part way. Never start the same transfer again. */
  result: BridgeResult
  steps: StepEvent[]
}

function outcomeOf(result: BridgeResult): BridgeOutcome {
  const steps: StepEvent[] = result.steps.map((step) => ({
    name: step.name,
    // A step that had nothing to do (already done) counts as done.
    state: step.state === 'noop' ? 'success' : step.state,
    txHash: step.txHash,
    explorerUrl: step.explorerUrl,
  }))
  return { ok: result.state === 'success', result, steps }
}

export async function runBridge(
  adapter: BridgeAdapter,
  source: SourceChain,
  amount: string,
  onStep: (event: StepEvent) => void,
): Promise<BridgeOutcome> {
  const kit = new BridgeKit()
  kit.on('*', (payload) => {
    const event = toStepEvent(payload)
    if (event) onStep(event)
  })
  return outcomeOf(await kit.bridge(params(adapter, source, amount)))
}

/** Picks up a stopped transfer from the step that failed. */
export async function resumeBridge(
  previous: BridgeResult,
  adapter: BridgeAdapter,
  onStep: (event: StepEvent) => void,
): Promise<BridgeOutcome> {
  const kit = new BridgeKit()
  kit.on('*', (payload) => {
    const event = toStepEvent(payload)
    if (event) onStep(event)
  })
  return outcomeOf(await kit.retry(previous, { from: adapter, to: adapter }))
}
