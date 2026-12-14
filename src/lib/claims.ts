import { getAbiItem, hexToBigInt, pad, toEventSelector, toHex, type Address, type Hex, type PublicClient } from 'viem'
import { requireChain } from '@/onchain-facts'
import { CHAIN_ID, LOCLA_ADDRESS, MODE_LUCKY, locLaAbi } from './locla'
import { loadCreatedBlock } from './loc'

/** One claim of an envelope, read from the `EnvelopeClaimed` event. */
export interface ClaimRecord {
  recipient: Address
  amount: bigint
  txHash: Hex
  blockNumber: bigint
  logIndex: number
  /** Unix seconds. 0 when the source did not provide it. */
  timestamp: number
}

const claimedEvent = getAbiItem({ abi: locLaAbi, name: 'EnvelopeClaimed' })
const CLAIMED_TOPIC = toEventSelector(claimedEvent)

/** Public Arc RPC rejects eth_getLogs ranges above 10,000 blocks. */
const MAX_RANGE = 9_999n
const PARALLEL_CHUNKS = 4

export interface ExplorerLog {
  blockNumber: string
  data: string
  logIndex: string
  timeStamp: string
  topics: (string | null)[]
  transactionHash: string
}

function sortClaims(list: ClaimRecord[]): ClaimRecord[] {
  return [...list].sort((a, b) =>
    a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1,
  )
}

/** Turns explorer `getLogs` entries into claim records in claim order. */
export function parseExplorerLogs(logs: ExplorerLog[]): ClaimRecord[] {
  return sortClaims(
    logs.flatMap((log) => {
      const recipientTopic = log.topics[2]
      if (!recipientTopic) return []
      return [
        {
          recipient: `0x${recipientTopic.slice(-40)}`,
          amount: hexToBigInt(log.data as Hex),
          txHash: log.transactionHash as Hex,
          blockNumber: hexToBigInt(log.blockNumber as Hex),
          logIndex: Number(hexToBigInt(log.logIndex as Hex)),
          timestamp: Number(hexToBigInt(log.timeStamp as Hex)),
        },
      ]
    }),
  )
}

/** Primary source: the block explorer API accepts any block range and topic filter. */
async function fromExplorer(id: bigint): Promise<ClaimRecord[]> {
  if (!LOCLA_ADDRESS) return []
  const base = requireChain(CHAIN_ID).explorerBase
  const params = new URLSearchParams({
    module: 'logs',
    action: 'getLogs',
    fromBlock: '0',
    toBlock: 'latest',
    address: LOCLA_ADDRESS,
    topic0: CLAIMED_TOPIC,
    topic0_1_opr: 'and',
    topic1: pad(toHex(id), { size: 32 }),
  })
  const res = await fetch(`${base}/api?${params.toString()}`)
  if (!res.ok) throw new Error(`Explorer API ${res.status}`)
  const body = (await res.json()) as { status: string; message: string; result: ExplorerLog[] | string }
  if (!Array.isArray(body.result)) {
    if (/no logs/i.test(body.message)) return []
    throw new Error(`Explorer API: ${body.message}`)
  }
  return parseExplorerLogs(body.result)
}

async function deployBlock(client: PublicClient): Promise<bigint> {
  const tx = import.meta.env.VITE_LOCLA_DEPLOY_TX as string | undefined
  if (tx && /^0x[0-9a-fA-F]{64}$/.test(tx)) {
    const receipt = await client.getTransactionReceipt({ hash: tx as Hex })
    return receipt.blockNumber
  }
  // Without the deployment block, only look at roughly the last day (about 2 blocks per second).
  const head = await client.getBlockNumber()
  return head > 172_800n ? head - 172_800n : 0n
}

/** Fallback source: page through eth_getLogs in chunks the public RPC accepts. */
async function fromRpc(client: PublicClient, id: bigint): Promise<ClaimRecord[]> {
  if (!LOCLA_ADDRESS) return []
  const start = loadCreatedBlock(id) ?? (await deployBlock(client))
  const head = await client.getBlockNumber()

  const ranges: [bigint, bigint][] = []
  for (let from = start; from <= head; from += MAX_RANGE + 1n) {
    ranges.push([from, from + MAX_RANGE < head ? from + MAX_RANGE : head])
  }

  const records: ClaimRecord[] = []
  for (let i = 0; i < ranges.length; i += PARALLEL_CHUNKS) {
    const batch = ranges.slice(i, i + PARALLEL_CHUNKS)
    const results = await Promise.all(
      batch.map(([fromBlock, toBlock]) =>
        client.getLogs({ address: LOCLA_ADDRESS, event: claimedEvent, args: { id }, fromBlock, toBlock }),
      ),
    )
    for (const logs of results) {
      for (const log of logs) {
        records.push({
          recipient: log.args.recipient as Address,
          amount: log.args.amount as bigint,
          txHash: log.transactionHash,
          blockNumber: log.blockNumber,
          logIndex: log.logIndex,
          timestamp: 0,
        })
      }
    }
  }
  return sortClaims(records)
}

/** Claims of one envelope in claim order. Uses the explorer API and falls back to chunked RPC reads. */
export async function fetchClaims(id: bigint, client: PublicClient | undefined): Promise<ClaimRecord[]> {
  try {
    return await fromExplorer(id)
  } catch (explorerError) {
    if (!client) throw explorerError
    return fromRpc(client, id)
  }
}

/** The biggest payout of a lucky draw (earliest wins a tie). Needs at least two claims to mean anything. */
export function luckiestIndex(claims: ClaimRecord[], mode: number): number {
  if (mode !== MODE_LUCKY || claims.length < 2) return -1
  let best = 0
  for (let i = 1; i < claims.length; i++) if (claims[i].amount > claims[best].amount) best = i
  return best
}
