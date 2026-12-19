import { erc20Abi } from 'viem'
import { useAccount, useReadContract } from 'wagmi'
import { CHAIN_ID } from '@/lib/locla'
import { KISMET_ADDRESS } from '@/lib/kismet'
import type { TokenInfo } from '@/lib/tokens'

/** Balance and allowance (for the Kismet contract) of one token, in its ERC-20 view. */
export function useToken(token: TokenInfo) {
  const { address } = useAccount()

  const balance = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address, refetchInterval: 8_000 },
  })

  const allowance = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: 'allowance',
    args: address && KISMET_ADDRESS ? [address, KISMET_ADDRESS] : undefined,
    chainId: CHAIN_ID,
    query: { enabled: !!address && !!KISMET_ADDRESS },
  })

  return {
    balance: balance.data,
    allowance: allowance.data,
    refetch: async () => {
      await Promise.all([balance.refetch(), allowance.refetch()])
    },
  }
}
