import { describe, expect, test } from 'bun:test'
import { STEP_ORDER, stepStates, toStepEvent, validBridgeAmount, type StepEvent } from '../src/lib/bridgeEvents'

describe('toStepEvent', () => {
  test('reads a Bridge Kit event', () => {
    const event = toStepEvent({
      protocol: 'cctp',
      method: 'burn',
      values: { name: 'burn', state: 'success', txHash: '0xabc', explorerUrl: 'https://explorer/tx/0xabc' },
    })
    expect(event).toEqual({ name: 'burn', state: 'success', txHash: '0xabc', explorerUrl: 'https://explorer/tx/0xabc' })
  })

  test('falls back to the method name and ignores unknown states', () => {
    expect(toStepEvent({ method: 'approve', values: { state: 'pending' } })?.name).toBe('approve')
    expect(toStepEvent({ method: 'approve', values: { state: 'weird' } })).toBeNull()
    expect(toStepEvent(null)).toBeNull()
    expect(toStepEvent({ method: 3, values: {} })).toBeNull()
  })
})

describe('stepStates', () => {
  const ev = (name: string, state: StepEvent['state']): StepEvent => ({ name, state })

  test('first step is active when nothing has happened', () => {
    expect(stepStates({})).toEqual({ approve: 'active', burn: 'todo', fetchAttestation: 'todo', mint: 'todo' })
  })

  test('completed steps are done and the next one is active', () => {
    const states = stepStates({ approve: ev('approve', 'success'), burn: ev('burn', 'success') })
    expect(states).toEqual({ approve: 'done', burn: 'done', fetchAttestation: 'active', mint: 'todo' })
  })

  test('a failed step stays active so it is clear where it stopped', () => {
    const states = stepStates({ approve: ev('approve', 'success'), burn: ev('burn', 'error') })
    expect(states.burn).toBe('active')
  })

  test('covers every step in order', () => {
    expect(Object.keys(stepStates({}))).toEqual([...STEP_ORDER])
  })
})

describe('validBridgeAmount', () => {
  test('accepts positive decimals up to 6 places', () => {
    for (const ok of ['1', '0.5', '25.123456', ' 5 ']) expect(validBridgeAmount(ok)).toBe(true)
  })
  test('rejects zero, negatives, junk and too many decimals', () => {
    for (const bad of ['', '0', '0.0', '-1', 'abc', '1.1234567', '1e3']) expect(validBridgeAmount(bad)).toBe(false)
  })
})
