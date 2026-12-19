/**
 * Occasion templates. They only change how an envelope looks (colours and the seal word),
 * never how it works onchain. The template travels in the share link (`&t=diwali` after the
 * code) so the recipient sees the same envelope, and falls back to the classic one without it.
 */

export const OCCASION_IDS = ['general', 'diwali', 'eid', 'christmas', 'newyear', 'birthday', 'thanks'] as const
export type OccasionId = (typeof OCCASION_IDS)[number]

export const DEFAULT_OCCASION: OccasionId = 'general'

/** Fixed brand colours: the envelope is an object, so it keeps its colours in light and dark. */
export interface OccasionPalette {
  back: string
  pocketFrom: string
  pocketTo: string
  flapFrom: string
  flapTo: string
  /** Seal word colour. Sits on the gold seal, so it has to be dark. */
  sealText: string
}

export const PALETTES: Record<OccasionId, OccasionPalette> = {
  general: { back: '#9E1822', pocketFrom: '#DE2F39', pocketTo: '#C5222E', flapFrom: '#F2555B', flapTo: '#DE2F39', sealText: '#9E1822' },
  diwali: { back: '#8A2A06', pocketFrom: '#FF8A1F', pocketTo: '#E8590C', flapFrom: '#FFA94D', flapTo: '#FF8A1F', sealText: '#8A2A06' },
  eid: { back: '#064E3B', pocketFrom: '#10B981', pocketTo: '#047857', flapFrom: '#34D399', flapTo: '#10B981', sealText: '#064E3B' },
  christmas: { back: '#14532D', pocketFrom: '#DC2626', pocketTo: '#B91C1C', flapFrom: '#16A34A', flapTo: '#15803D', sealText: '#14532D' },
  newyear: { back: '#1E1B4B', pocketFrom: '#4F46E5', pocketTo: '#3730A3', flapFrom: '#818CF8', flapTo: '#4F46E5', sealText: '#1E1B4B' },
  birthday: { back: '#86198F', pocketFrom: '#EC4899', pocketTo: '#DB2777', flapFrom: '#F472B6', flapTo: '#EC4899', sealText: '#831843' },
  thanks: { back: '#134E4A', pocketFrom: '#14B8A6', pocketTo: '#0D9488', flapFrom: '#5EEAD4', flapTo: '#14B8A6', sealText: '#134E4A' },
}

export function isOccasionId(value: unknown): value is OccasionId {
  return typeof value === 'string' && (OCCASION_IDS as readonly string[]).includes(value)
}

/** Reads `t=<occasion>` from the extra parameters that follow the code in a share link. */
export function occasionFromParams(params: string[]): OccasionId | undefined {
  for (const part of params) {
    const [key, value] = part.split('=')
    if (key === 't' && isOccasionId(value)) return value
  }
  return undefined
}

/** The part of a share link after `#`: the code, plus the template when it is not the classic one. */
export function linkFragment(code: string, occasion: OccasionId): string {
  return occasion === DEFAULT_OCCASION ? code : `${code}&t=${occasion}`
}

const occasionKey = (id: bigint, version: 1 | 2 = 1) => `${version === 2 ? 'kismet' : 'locla'}:occasion:${id.toString()}`

/** Remembers an envelope's template on this device (the sender's own views). */
export function saveOccasion(id: bigint, occasion: OccasionId, version: 1 | 2 = 1) {
  try {
    localStorage.setItem(occasionKey(id, version), occasion)
  } catch {
    // cosmetic only
  }
}

export function loadOccasion(id: bigint, version: 1 | 2 = 1): OccasionId {
  try {
    const value = localStorage.getItem(occasionKey(id, version))
    return isOccasionId(value) ? value : DEFAULT_OCCASION
  } catch {
    return DEFAULT_OCCASION
  }
}
