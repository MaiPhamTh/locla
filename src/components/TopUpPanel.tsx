import { useState } from 'react'
import { erc20Abi } from 'viem'
import { usePublicClient, useWriteContract } from 'wagmi'
import { toast } from 'sonner'
import { CHAIN_ID, friendlyError } from '@/lib/locla'
import { KISMET_ADDRESS, MAX_SLOTS, kismetAbi } from '@/lib/kismet'
import { parseTokenAmount, type TokenInfo } from '@/lib/tokens'
import { useToken } from '@/hooks/useToken'
import { t } from '@/i18n'
import { Chip, FieldError, Label, PrimaryButton, inputClass } from './ui'

/** Add money, spots, or both to an open shared-code envelope. */
export function TopUpPanel({
  id,
  token,
  slots,
  onDone,
}: {
  id: bigint
  token: TokenInfo
  slots: number
  onDone: () => void
}) {
  const client = usePublicClient({ chainId: CHAIN_ID })
  const { writeContractAsync } = useWriteContract()
  const { allowance, refetch } = useToken(token)
  const [amount, setAmount] = useState('')
  const [spots, setSpots] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (!KISMET_ADDRESS || !client) return
    const raw = amount.trim() === '' ? 0n : parseTokenAmount(amount, token)
    if (raw === null) return setError(t.create.errAmount)
    if (raw === 0n && spots === 0) return setError(t.manage.topUpEmpty)
    if (slots + spots > MAX_SLOTS) return setError(t.create.errSlots)
    setError(null)
    setBusy(true)
    try {
      if (raw > 0n && (allowance === undefined || allowance < raw)) {
        const approveHash = await writeContractAsync({
          address: token.address,
          abi: erc20Abi,
          functionName: 'approve',
          args: [KISMET_ADDRESS, raw],
          chainId: CHAIN_ID,
        })
        const approved = await client.waitForTransactionReceipt({ hash: approveHash })
        if (approved.status !== 'success') throw new Error(t.create.approveFailed)
      }
      const hash = await writeContractAsync({
        address: KISMET_ADDRESS,
        abi: kismetAbi,
        functionName: 'topUp',
        args: [id, raw, spots],
        chainId: CHAIN_ID,
      })
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') throw new Error(t.mine.refundFailed)
      toast.success(t.manage.topUpOk)
      setAmount('')
      setSpots(0)
      await refetch()
      onDone()
    } catch (err) {
      setError(friendlyError(err, t.errors))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 rounded-2xl bg-surface p-4">
      <div>
        <Label htmlFor={`topup-amount-${id}`}>{`${t.manage.topUpAmount} (${token.symbol})`}</Label>
        <input
          id={`topup-amount-${id}`}
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(',', '.'))}
          className={`${inputClass} tabular-nums`}
        />
      </div>
      <div>
        <Label id={`topup-spots-${id}`}>{t.manage.topUpSpots}</Label>
        <div role="radiogroup" aria-labelledby={`topup-spots-${id}`} className="flex flex-wrap gap-2">
          {[0, 1, 5, 10].map((n) => (
            <Chip key={n} active={spots === n} onClick={() => setSpots(n)}>
              +{n}
            </Chip>
          ))}
        </div>
      </div>
      <p className="text-xs text-fg-muted">{t.manage.topUpNote}</p>
      {error && <FieldError>{error}</FieldError>}
      <PrimaryButton loading={busy} onClick={() => void submit()}>
        {busy ? t.manage.topUpWorking : t.manage.topUpSubmit}
      </PrimaryButton>
    </div>
  )
}
