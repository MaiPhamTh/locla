import type { Chain, EIP1193Provider } from 'viem'
import { arbitrumSepolia, arcTestnet, avalancheFuji, baseSepolia, optimismSepolia, polygonAmoy, sepolia } from 'viem/chains'

/** Chains a person can bridge USDC from, plus Arc Testnet itself. Keys are Bridge Kit chain names. */
export const BRIDGE_CHAINS: Record<string, Chain> = {
  Ethereum_Sepolia: sepolia,
  Base_Sepolia: baseSepolia,
  Arbitrum_Sepolia: arbitrumSepolia,
  Optimism_Sepolia: optimismSepolia,
  Avalanche_Fuji: avalancheFuji,
  Polygon_Amoy_Testnet: polygonAmoy,
  Arc_Testnet: arcTestnet,
}

const UNRECOGNIZED_CHAIN = 4902

function isUnrecognizedChain(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, message } = error as { code?: unknown; message?: unknown }
  if (code === UNRECOGNIZED_CHAIN) return true
  return typeof message === 'string' && /unrecognized chain|chain.*not.*added|not been added/i.test(message)
}

export function toAddChainParams(chain: Chain) {
  return {
    chainId: `0x${chain.id.toString(16)}`,
    chainName: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: chain.rpcUrls.default.http,
    ...(chain.blockExplorers ? { blockExplorerUrls: [chain.blockExplorers.default.url] } : {}),
  }
}

/**
 * Wraps a wallet provider so asking it to switch to a chain it has not heard of adds that chain first.
 * Wallets only know a few testnets by default, so this lets "bridge from Base Sepolia" just work.
 */
type LooseRequest = (args: { method: string; params?: unknown }) => Promise<unknown>

export function withAddChainFallback(provider: EIP1193Provider, chains: Chain[] = Object.values(BRIDGE_CHAINS)): EIP1193Provider {
  const send = provider.request.bind(provider) as unknown as LooseRequest
  const request: LooseRequest = async (args) => {
    try {
      return await send(args)
    } catch (error) {
      if (args.method !== 'wallet_switchEthereumChain' || !isUnrecognizedChain(error)) throw error
      const [{ chainId }] = args.params as [{ chainId: string }]
      const chain = chains.find((c) => `0x${c.id.toString(16)}` === chainId.toLowerCase())
      if (!chain) throw error
      await send({ method: 'wallet_addEthereumChain', params: [toAddChainParams(chain)] })
      return send(args)
    }
  }
  return new Proxy(provider, {
    get(target, prop) {
      if (prop === 'request') return request
      const value: unknown = Reflect.get(target, prop)
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
    },
  })
}
