import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createThrottle } from './throttle'

describe('createThrottle (F18)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('limité à 4 appels par seconde (draining + trailing)', () => {
    const fn = vi.fn()
    const throttled = createThrottle(fn, 4)

    // Rafale de 8 appels dans la même fenêtre : 1 immédiat + 1 trailing.
    for (let i = 0; i < 8; i += 1) throttled(i)
    expect(fn).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(300)
    expect(fn).toHaveBeenCalledTimes(2)
    // Le trailing porte les derniers arguments.
    expect(fn).toHaveBeenLastCalledWith(7)
  })

  it('relance immédiatement une fois la fenêtre écoulée', () => {
    const fn = vi.fn()
    const throttled = createThrottle(fn, 4)

    throttled('a')
    vi.advanceTimersByTime(300)
    throttled('b')

    expect(fn).toHaveBeenCalledTimes(2)
    expect(fn).toHaveBeenLastCalledWith('b')
  })
})
