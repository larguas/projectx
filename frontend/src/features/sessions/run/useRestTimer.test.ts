import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useRestTimer } from './useRestTimer'

describe('useRestTimer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('compte À PARTIR DE 0 et continue au-delà de la prescription', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.start(3))
    expect(result.current.status).toBe('running')
    expect(result.current.elapsed).toBe(0)
    expect(result.current.target).toBe(3)
    expect(result.current.overtime).toBe(0)
    expect(result.current.reached).toBe(false)

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current.elapsed).toBe(1)

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    // Prescription atteinte : l'horloge CONTINUE, le dépassement s'affiche.
    expect(result.current.status).toBe('running')
    expect(result.current.elapsed).toBe(3)
    expect(result.current.reached).toBe(true)
    expect(result.current.overtime).toBe(0)

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(result.current.elapsed).toBe(5)
    expect(result.current.overtime).toBe(2)
    expect(result.current.reached).toBe(true)
  })

  it('pause et reprise figent puis reprennent le comptage', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.start(10))
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(result.current.elapsed).toBe(3)

    act(() => result.current.pause())
    expect(result.current.status).toBe('paused')
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(result.current.elapsed).toBe(3)

    act(() => result.current.resume())
    expect(result.current.status).toBe('running')
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current.elapsed).toBe(4)
  })

  it('pause et reprise n’ont aucun effet hors marche/pause', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.pause())
    expect(result.current.status).toBe('idle')
    act(() => result.current.resume())
    expect(result.current.status).toBe('idle')

    act(() => result.current.start(5))
    act(() => result.current.pause())
    act(() => result.current.pause())
    expect(result.current.status).toBe('paused')
  })

  it('un repos à 0 s n’a ni dépassement ni « atteint »', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.start(0))
    expect(result.current.status).toBe('running')
    expect(result.current.target).toBe(0)

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(result.current.elapsed).toBe(3)
    expect(result.current.overtime).toBe(0)
    expect(result.current.reached).toBe(false)
  })

  it('stop remet le minuteur à l’arrêt', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.start(30))
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    act(() => result.current.stop())
    expect(result.current.status).toBe('idle')
    expect(result.current.elapsed).toBe(0)
    expect(result.current.target).toBe(0)
    expect(result.current.overtime).toBe(0)
    expect(result.current.reached).toBe(false)

    // Plus aucun tick après l'arrêt.
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(result.current.status).toBe('idle')
    expect(result.current.elapsed).toBe(0)
  })

  it('relancer un repos repart bien de zéro', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.start(2))
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(result.current.elapsed).toBe(5)

    act(() => result.current.start(60))
    expect(result.current.elapsed).toBe(0)
    expect(result.current.target).toBe(60)
  })

  it('±15 s ajustent la CIBLE sans toucher à l’écoulé', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.start(60))
    act(() => {
      vi.advanceTimersByTime(20000)
    })
    expect(result.current.elapsed).toBe(20)
    expect(result.current.target).toBe(60)

    // Prolonger la cible : le dépassement disparaît (20 < 75).
    act(() => result.current.adjustTarget(15))
    expect(result.current.target).toBe(75)
    expect(result.current.elapsed).toBe(20)
    expect(result.current.reached).toBe(false)
    expect(result.current.overtime).toBe(0)

    // Réduire la cible sous l'écoulé : le dépassement réapparaît.
    act(() => result.current.adjustTarget(-15))
    act(() => result.current.adjustTarget(-15))
    expect(result.current.target).toBe(45)
    expect(result.current.elapsed).toBe(20)
    expect(result.current.reached).toBe(false)
    act(() => {
      vi.advanceTimersByTime(30000)
    })
    // 50 écoulées pour une cible de 45 → +5 s.
    expect(result.current.elapsed).toBe(50)
    expect(result.current.reached).toBe(true)
    expect(result.current.overtime).toBe(5)
  })

  it('la cible ne descend jamais sous 0', () => {
    const { result } = renderHook(() => useRestTimer())

    act(() => result.current.start(10))
    act(() => result.current.adjustTarget(-15))
    expect(result.current.target).toBe(0)
    act(() => result.current.adjustTarget(-15))
    expect(result.current.target).toBe(0)
  })
})
