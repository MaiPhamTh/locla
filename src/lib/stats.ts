export interface EnvelopeLike {
  totalAmount: bigint
  remainingAmount: bigint
  slots: number
  claimedCount: number
  expiry: bigint
  refunded: boolean
}

export interface SenderStats {
  envelopes: number
  /** Not refunded, not expired and still has a free spot. */
  open: number
  totalSent: bigint
  /** Money still inside envelopes that were not refunded (claimable, or refundable after expiry). */
  unclaimed: bigint
  claims: number
  slots: number
  /** Share of all spots that were claimed, 0 to 100. */
  claimRate: number
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

export function computeStats(envelopes: EnvelopeLike[], now: number): SenderStats {
  let open = 0
  let totalSent = 0n
  let unclaimed = 0n
  let claims = 0
  let slots = 0
  for (const env of envelopes) {
    totalSent += env.totalAmount
    claims += env.claimedCount
    slots += env.slots
    if (!env.refunded) unclaimed += env.remainingAmount
    if (!env.refunded && env.expiry > BigInt(now) && env.claimedCount < env.slots) open += 1
  }
  return {
    envelopes: envelopes.length,
    open,
    totalSent,
    unclaimed,
    claims,
    slots,
    claimRate: slots === 0 ? 0 : Math.round((claims / slots) * 100),
  }
}
