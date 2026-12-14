import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { fetchClaims } from '@/lib/claims'
import { CHAIN_ID } from '@/lib/locla'

/** Claims of one envelope. Only fetches while `enabled` (for example when its panel is open). */
export function useEnvelopeClaims(id: bigint, enabled: boolean) {
  const client = usePublicClient({ chainId: CHAIN_ID })
  return useQuery({
    queryKey: ['envelope-claims', id.toString()],
    queryFn: () => fetchClaims(id, client),
    enabled,
    refetchInterval: 15_000,
    staleTime: 5_000,
  })
}
