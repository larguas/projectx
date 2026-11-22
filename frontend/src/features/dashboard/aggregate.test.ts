import { describe, expect, it } from 'vitest'

import { deriveOnboarding } from './aggregate'

describe('deriveOnboarding', () => {
  it('coche toutes les étapes quand l’état réel est complet', () => {
    const state = deriveOnboarding({
      hasOwnProfile: true,
      hasDevice: true,
      hasPcClient: true,
      hasFirstSession: true,
    })
    expect(state.allDone).toBe(true)
    expect(state.steps.map((step) => step.done)).toEqual([true, true, true, true])
  })

  it('reflète un état réel partiel et garde l’ordre du parcours', () => {
    const state = deriveOnboarding({
      hasOwnProfile: true,
      hasDevice: false,
      hasPcClient: true,
      hasFirstSession: false,
    })
    expect(state.allDone).toBe(false)
    expect(state.steps).toEqual([
      { id: 'profile', done: true },
      { id: 'device', done: false },
      { id: 'pcClient', done: true },
      { id: 'firstSession', done: false },
    ])
  })

  it('reste entièrement à faire pour un compte vierge', () => {
    const state = deriveOnboarding({
      hasOwnProfile: false,
      hasDevice: false,
      hasPcClient: false,
      hasFirstSession: false,
    })
    expect(state.allDone).toBe(false)
    expect(state.steps.every((step) => !step.done)).toBe(true)
  })
})
