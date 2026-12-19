/** Pure helpers for reading Bridge Kit progress events. Kept apart from the SDK so they stay light and testable. */

export interface StepEvent {
  name: string
  state: 'pending' | 'success' | 'error'
  txHash?: string
  explorerUrl?: string
}

/** The steps of a USDC transfer in order. Anything else (relayer-only steps) is ignored in the UI. */
export const STEP_ORDER = ['approve', 'burn', 'fetchAttestation', 'mint'] as const
export type StepName = (typeof STEP_ORDER)[number]

export function isStepName(value: string): value is StepName {
  return (STEP_ORDER as readonly string[]).includes(value)
}

/** Reads `{ method, values: { state, txHash, explorerUrl } }` out of a Bridge Kit event. */
export function toStepEvent(payload: unknown): StepEvent | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { method, values } = payload as { method?: unknown; values?: unknown }
  if (typeof method !== 'string' || typeof values !== 'object' || values === null) return null
  const { state, txHash, explorerUrl, name } = values as Record<string, unknown>
  if (state !== 'pending' && state !== 'success' && state !== 'error') return null
  return {
    name: typeof name === 'string' ? name : method,
    state,
    txHash: typeof txHash === 'string' ? txHash : undefined,
    explorerUrl: typeof explorerUrl === 'string' ? explorerUrl : undefined,
  }
}

export type UiStepState = 'todo' | 'active' | 'done'

/** Turns the latest event per step into the todo / active / done list shown to the user. */
export function stepStates(events: Record<string, StepEvent | undefined>): Record<StepName, UiStepState> {
  const result = {} as Record<StepName, UiStepState>
  let activeAssigned = false
  for (const name of STEP_ORDER) {
    const event = events[name]
    if (event?.state === 'success') {
      result[name] = 'done'
    } else if (!activeAssigned) {
      result[name] = 'active'
      activeAssigned = true
    } else {
      result[name] = 'todo'
    }
  }
  return result
}

/** Positive decimal with at most `decimals` places, as a string the SDK accepts. */
export function validBridgeAmount(value: string, decimals = 6): boolean {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value.trim())
  if (!match) return false
  if ((match[2]?.length ?? 0) > decimals) return false
  return Number(value) > 0
}
