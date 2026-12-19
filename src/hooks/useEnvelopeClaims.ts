import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { fetchClaims } from '@/lib/claims'
import { fetchKismetClaims } from '@/lib/kismetLogs'
import { CHAIN_ID } from '@/lib/locla'

/** Claims of one envelope on the first (v1) or second (v2) contract. Only fetches while `enabled`. */
export function useEnvelopeClaims(id: bigint, enabled: boolean, version: 1 | 2 = 1) {
  const client = usePublicClient({ chainId: CHAIN_ID })
  return useQuery({
    queryKey: ['envelope-claims', version, id.toString()],
    queryFn: () => (version === 2 ? fetchKismetClaims(id, client) : fetchClaims(id, client)),
    enabled,
    refetchInterval: 15_000,
    staleTime: 5_000,
  })
}
