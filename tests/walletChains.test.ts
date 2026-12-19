import { describe, expect, test } from 'bun:test'
import type { EIP1193Provider } from 'viem'
import { baseSepolia } from 'viem/chains'
import { BRIDGE_CHAINS, toAddChainParams, withAddChainFallback } from '../src/lib/walletChains'

type Call = { method: string; params?: unknown }

function fakeProvider(known: Set<string>): { provider: EIP1193Provider; calls: Call[] } {
  const calls: Call[] = []
  const provider = {
    async request(args: Call) {
      calls.push(args)
      if (args.method === 'wallet_switchEthereumChain') {
        const [{ chainId }] = args.params as [{ chainId: string }]
        if (!known.has(chainId)) throw Object.assign(new Error('Unrecognized chain ID'), { code: 4902 })
        return null
      }
      if (args.method === 'wallet_addEthereumChain') {
        const [{ chainId }] = args.params as [{ chainId: string }]
        known.add(chainId)
        return null
      }
      return 'ok'
    },
    on() {},
    removeListener() {},
  }
  return { provider: provider as unknown as EIP1193Provider, calls }
}

describe('withAddChainFallback', () => {
  const hex = `0x${baseSepolia.id.toString(16)}`

  test('adds an unknown chain and then switches to it', async () => {
    const { provider, calls } = fakeProvider(new Set())
    const wrapped = withAddChainFallback(provider)
    await wrapped.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] })
    expect(calls.map((c) => c.method)).toEqual([
      'wallet_switchEthereumChain',
      'wallet_addEthereumChain',
      'wallet_switchEthereumChain',
    ])
  })

  test('does not add a chain the wallet already knows', async () => {
    const { provider, calls } = fakeProvider(new Set([hex]))
    await withAddChainFallback(provider).request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] })
    expect(calls).toHaveLength(1)
  })

  test('passes other requests straight through', async () => {
    const { provider } = fakeProvider(new Set())
    expect(await withAddChainFallback(provider).request({ method: 'eth_chainId' })).toBe('ok')
  })

  test('rethrows for a chain it cannot describe', async () => {
    const { provider } = fakeProvider(new Set())
    await expect(
      withAddChainFallback(provider).request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1234567' }] }),
    ).rejects.toThrow('Unrecognized chain')
  })

  test('keeps other provider members usable', () => {
    const { provider } = fakeProvider(new Set())
    expect(typeof withAddChainFallback(provider).on).toBe('function')
  })
})

describe('add-chain parameters', () => {
  test('describe the chain the way wallets expect', () => {
    const params = toAddChainParams(baseSepolia)
    expect(params.chainId).toBe('0x14a34')
    expect(params.rpcUrls.length).toBeGreaterThan(0)
    expect(params.nativeCurrency.symbol).toBe('ETH')
  })

  test('every bridge chain has an id and a name', () => {
    for (const [key, chain] of Object.entries(BRIDGE_CHAINS)) {
      expect(chain.id, key).toBeGreaterThan(0)
      expect(chain.name, key).toBeTruthy()
    }
  })
})
