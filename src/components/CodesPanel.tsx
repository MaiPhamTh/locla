import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient, useReadContracts, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import type { Address } from 'viem'
import { CHAIN_ID, friendlyError, shortAddress } from '@/lib/locla'
import { KISMET_ADDRESS, kismetAbi } from '@/lib/kismet'
import { fetchPublishedCodes } from '@/lib/kismetLogs'
import { claimData } from '@/lib/merkle'
import { formatToken, type TokenInfo } from '@/lib/tokens'
import { deriveKeys, formatCode, loadGiftSecrets } from '@/lib/loc'
import { linkFragment } from '@/lib/occasions'
import { loadOccasion } from '@/lib/occasions'
import { buildShareLink } from '@/lib/share'
import { t } from '@/i18n'
import { GhostButton } from './ui'

const MAX_ROWS = 100

/** The codes of a one-code-per-person envelope, with a button to revoke any that are still unused. */
export function CodesPanel({
  id,
  token,
  owner,
  onChanged,
}: {
  id: bigint
  token: TokenInfo
  owner: Address
  onChanged: () => void
}) {
  const client = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const [revoking, setRevoking] = useState<string | null>(null)

  const codes = useQuery({
    queryKey: ['codes', id.toString()],
    queryFn: () => fetchPublishedCodes(id, client),
    staleTime: 60_000,
  })
  const rows = (codes.data ?? []).slice(0, MAX_ROWS)
  // Links can be copied again only for codes created on this device.
  const secretOf = new Map(loadGiftSecrets(owner, id).map((secret) => [deriveKeys(secret).claimSigner.toLowerCase(), secret]))

  const copyLink = async (secret: string) => {
    const base = await buildShareLink('/')
    const code = formatCode(id, secret, 2)
    try {
      await navigator.clipboard.writeText(`${base}#${linkFragment(code, loadOccasion(id, 2))}`)
      toast.success(t.code.copiedLink)
    } catch {
      toast.error(t.code.copyFail)
    }
  }

  const statuses = useReadContracts({
    contracts: rows.map((row) => ({
      address: KISMET_ADDRESS!,
      abi: kismetAbi,
      functionName: 'codeStatus' as const,
      args: [id, row.signer] as const,
      chainId: CHAIN_ID,
    })),
    query: { enabled: rows.length > 0 && !!KISMET_ADDRESS, refetchInterval: 15_000 },
  })

  const revoke = async (signer: `0x${string}`) => {
    const data = claimData(codes.data ?? [], signer)
    if (!KISMET_ADDRESS || !client || !data) return
    setRevoking(signer)
    try {
      const hash = await writeContractAsync({
        address: KISMET_ADDRESS,
        abi: kismetAbi,
        functionName: 'revokeCode',
        args: [id, signer, data.amount, data.proof],
        chainId: CHAIN_ID,
      })
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.mine.refundFailed)
      toast.success(t.manage.revokeOk)
      await statuses.refetch()
      onChanged()
    } catch (err) {
      toast.error(friendlyError(err, t.errors))
    } finally {
      setRevoking(null)
    }
  }

  if (codes.isLoading) {
    return <div role="status" aria-label={t.manage.codesLoading} className="h-16 animate-pulse rounded-2xl bg-surface" />
  }
  if (codes.isError || rows.length === 0) {
    return <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-fg-muted">{t.manage.codesNone}</p>
  }

  const label = [t.manage.codeStatus.unused, t.manage.codeStatus.claimed, t.manage.codeStatus.revoked]

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-fg-muted">{t.manage.codesTitle}</h3>
      <ul className="space-y-2">
        {rows.map((row, i) => {
          const status = Number(statuses.data?.[i]?.result ?? 0)
          return (
            <li key={row.signer} className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3">
              <div className="min-w-0">
                <p className="font-mono text-sm font-semibold">{shortAddress(row.signer)}</p>
                <p className="text-xs tabular-nums text-fg-muted">
                  {formatToken(row.amount, token)} {token.symbol} · {label[status] ?? label[0]}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                {status === 0 && secretOf.has(row.signer.toLowerCase()) && (
                  <GhostButton onClick={() => void copyLink(secretOf.get(row.signer.toLowerCase())!)} className="text-xs">
                    {t.code.copyLink}
                  </GhostButton>
                )}
                {status === 0 && (
                  <GhostButton onClick={() => void revoke(row.signer)} disabled={revoking !== null} className="text-xs">
                    {revoking === row.signer ? t.manage.revoking : t.manage.revoke}
                  </GhostButton>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
