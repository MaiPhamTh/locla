import {
  decodeAbiParameters,
  getAbiItem,
  pad,
  toEventSelector,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { requireChain } from '@/onchain-facts'
import { CHAIN_ID } from './locla'
import { KISMET_ADDRESS, kismetAbi } from './kismet'
import { loadCreatedBlock } from './loc'
import { parseExplorerLogs, type ClaimRecord, type ExplorerLog } from './claims'
import type { CodeLeaf } from './merkle'

const claimedEvent = getAbiItem({ abi: kismetAbi, name: 'EnvelopeClaimed' })
const codesEvent = getAbiItem({ abi: kismetAbi, name: 'CodesPublished' })

/** Public Arc RPC rejects eth_getLogs ranges above 10,000 blocks. */
const MAX_RANGE = 9_999n
const PARALLEL_CHUNKS = 4

async function explorerLogs(topic0: Hex, id: bigint): Promise<ExplorerLog[]> {
  if (!KISMET_ADDRESS) return []
  const base = requireChain(CHAIN_ID).explorerBase
  const params = new URLSearchParams({
    module: 'logs',
    action: 'getLogs',
    fromBlock: '0',
    toBlock: 'latest',
    address: KISMET_ADDRESS,
    topic0,
    topic0_1_opr: 'and',
    topic1: pad(toHex(id), { size: 32 }),
  })
  const res = await fetch(`${base}/api?${params.toString()}`)
  if (!res.ok) throw new Error(`Explorer API ${res.status}`)
  const body = (await res.json()) as { message: string; result: ExplorerLog[] | string }
  if (!Array.isArray(body.result)) {
    if (/no logs/i.test(body.message)) return []
    throw new Error(`Explorer API: ${body.message}`)
  }
  return body.result
}

async function startBlock(client: PublicClient, id: bigint): Promise<bigint> {
  const known = loadCreatedBlock(id, 2)
  if (known !== undefined) return known
  const tx = import.meta.env.VITE_KISMET_DEPLOY_TX as string | undefined
  if (tx && /^0x[0-9a-fA-F]{64}$/.test(tx)) return (await client.getTransactionReceipt({ hash: tx as Hex })).blockNumber
  const head = await client.getBlockNumber()
  return head > 172_800n ? head - 172_800n : 0n
}

function ranges(start: bigint, head: bigint): [bigint, bigint][] {
  const out: [bigint, bigint][] = []
  for (let from = start; from <= head; from += MAX_RANGE + 1n) out.push([from, from + MAX_RANGE < head ? from + MAX_RANGE : head])
  return out
}

/** Claims of one v2 envelope in claim order. Explorer API first, chunked RPC reads as the fallback. */
export async function fetchKismetClaims(id: bigint, client: PublicClient | undefined): Promise<ClaimRecord[]> {
  try {
    return parseExplorerLogs(await explorerLogs(toEventSelector(claimedEvent), id))
  } catch (explorerError) {
    if (!client || !KISMET_ADDRESS) throw explorerError
    const head = await client.getBlockNumber()
    const all = ranges(await startBlock(client, id), head)
    const records: ClaimRecord[] = []
    for (let i = 0; i < all.length; i += PARALLEL_CHUNKS) {
      const results = await Promise.all(
        all.slice(i, i + PARALLEL_CHUNKS).map(([fromBlock, toBlock]) =>
          client.getLogs({ address: KISMET_ADDRESS, event: claimedEvent, args: { id }, fromBlock, toBlock }),
        ),
      )
      for (const log of results.flat()) {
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
    return records.sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1))
  }
}

/** Reads a `CodesPublished` log's data into the (signer, amount) list, in the order the tree was built. */
export function decodeCodes(data: Hex): CodeLeaf[] {
  const [signers, amounts] = decodeAbiParameters([{ type: 'address[]' }, { type: 'uint128[]' }], data)
  return signers.map((signer, i) => ({ signer, amount: amounts[i] }))
}

/** The per-person code list of a v2 envelope, published when it was created. */
export async function fetchPublishedCodes(id: bigint, client: PublicClient | undefined): Promise<CodeLeaf[]> {
  try {
    const logs = await explorerLogs(toEventSelector(codesEvent), id)
    if (logs.length > 0) return decodeCodes(logs[0].data as Hex)
    if (!client) return []
  } catch (explorerError) {
    if (!client) throw explorerError
  }
  if (!client || !KISMET_ADDRESS) return []
  const head = await client.getBlockNumber()
  for (const [fromBlock, toBlock] of ranges(await startBlock(client, id), head)) {
    const logs = await client.getLogs({ address: KISMET_ADDRESS, event: codesEvent, args: { id }, fromBlock, toBlock })
    if (logs.length > 0) {
      const { signers, amounts } = logs[0].args
      return (signers ?? []).map((signer, i) => ({ signer, amount: (amounts ?? [])[i] }))
    }
  }
  return []
}

