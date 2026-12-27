import { act, renderHook } from '@testing-library/react-native';

import { useRestTimer } from './useRestTimer';

/**
 * Tests du minuteur de repos (portage de `useRestTimer.test.ts` du frontend) :
 * comptage MONTANT depuis 0, poursuite au-delà de la prescription, pause /
 * reprise, ajustement ±15 s de la cible sans toucher à l'écoulé.
 *
 * React 19 + jest : chaque interaction passe par `await act(async () => …)`
 * (les mises à jour d'état ne se vident que dans un act awaité).
 */

describe('useRestTimer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('compte À PARTIR DE 0 et continue au-delà de la prescription', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.start(3));
    expect(result.current.status).toBe('running');
    expect(result.current.elapsed).toBe(0);
    expect(result.current.target).toBe(3);
    expect(result.current.overtime).toBe(0);
    expect(result.current.reached).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.elapsed).toBe(1);

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    // Prescription atteinte : l'horloge CONTINUE, le dépassement s'affiche.
    expect(result.current.status).toBe('running');
    expect(result.current.elapsed).toBe(3);
    expect(result.current.reached).toBe(true);
    expect(result.current.overtime).toBe(0);

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(result.current.elapsed).toBe(5);
    expect(result.current.overtime).toBe(2);
    expect(result.current.reached).toBe(true);
  });

  it('pause et reprise figent puis reprennent le comptage', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.start(10));
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current.elapsed).toBe(3);

    await act(async () => result.current.pause());
    expect(result.current.status).toBe('paused');
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(result.current.elapsed).toBe(3);

    await act(async () => result.current.resume());
    expect(result.current.status).toBe('running');
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.elapsed).toBe(4);
  });

  it('pause et reprise n’ont aucun effet hors marche/pause', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.pause());
    expect(result.current.status).toBe('idle');
    await act(async () => result.current.resume());
    expect(result.current.status).toBe('idle');

    await act(async () => result.current.start(5));
    await act(async () => result.current.pause());
    await act(async () => result.current.pause());
    expect(result.current.status).toBe('paused');
  });

  it('un repos à 0 s n’a ni dépassement ni « atteint »', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.start(0));
    expect(result.current.status).toBe('running');
    expect(result.current.target).toBe(0);

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current.elapsed).toBe(3);
    expect(result.current.overtime).toBe(0);
    expect(result.current.reached).toBe(false);
  });

  it('stop remet le minuteur à l’arrêt', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.start(30));
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await act(async () => result.current.stop());
    expect(result.current.status).toBe('idle');
    expect(result.current.elapsed).toBe(0);
    expect(result.current.target).toBe(0);
    expect(result.current.overtime).toBe(0);
    expect(result.current.reached).toBe(false);

    // Plus aucun tick après l'arrêt.
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.elapsed).toBe(0);
  });

  it('relancer un repos repart bien de zéro', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.start(2));
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(result.current.elapsed).toBe(5);

    await act(async () => result.current.start(60));
    expect(result.current.elapsed).toBe(0);
    expect(result.current.target).toBe(60);
  });

  it('±15 s ajustent la CIBLE sans toucher à l’écoulé', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.start(60));
    await act(async () => {
      jest.advanceTimersByTime(20000);
    });
    expect(result.current.elapsed).toBe(20);
    expect(result.current.target).toBe(60);

    // Prolonger la cible : le dépassement disparaît (20 < 75).
    await act(async () => result.current.adjustTarget(15));
    expect(result.current.target).toBe(75);
    expect(result.current.elapsed).toBe(20);
    expect(result.current.reached).toBe(false);
    expect(result.current.overtime).toBe(0);

    // Réduire la cible sous l'écoulé : le dépassement réapparaît.
    await act(async () => result.current.adjustTarget(-15));
    await act(async () => result.current.adjustTarget(-15));
    expect(result.current.target).toBe(45);
    expect(result.current.elapsed).toBe(20);
    expect(result.current.reached).toBe(false);
    await act(async () => {
      jest.advanceTimersByTime(30000);
    });
    // 50 écoulées pour une cible de 45 → +5 s.
    expect(result.current.elapsed).toBe(50);
    expect(result.current.reached).toBe(true);
    expect(result.current.overtime).toBe(5);
  });

  it('la cible ne descend jamais sous 0', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => result.current.start(10));
    await act(async () => result.current.adjustTarget(-15));
    expect(result.current.target).toBe(0);
    await act(async () => result.current.adjustTarget(-15));
    expect(result.current.target).toBe(0);
  });
});