import { erc20Abi } from 'viem'
import { useAccount, useReadContract } from 'wagmi'
import { Amount } from '@/onchain-money'
import { CHAIN_ID, LOCLA_ADDRESS, USDC_ADDRESS, USDC_DECIMALS } from '@/lib/locla'

/** USDC in its ERC-20 view (the single balance the app shows; on Arc it is the same pool as gas). */
export function useUsdc() {
  const { address } = useAccount()

  const balance = useReadContract({
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address, refetchInterval: 8_000 },
  })

  const allowance = useReadContract({
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: 'allowance',
    args: address && LOCLA_ADDRESS ? [address, LOCLA_ADDRESS] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address && !!LOCLA_ADDRESS },
  })

  return {
    balance: balance.data === undefined ? undefined : Amount.fromRaw(balance.data, USDC_DECIMALS),
    allowance: allowance.data === undefined ? undefined : Amount.fromRaw(allowance.data, USDC_DECIMALS),
    refetch: async () => {
      await Promise.all([balance.refetch(), allowance.refetch()])
    },
  }
}

export function usdc(raw: bigint): string {
  return Amount.fromRaw(raw, USDC_DECIMALS).toFixed(2)
}
