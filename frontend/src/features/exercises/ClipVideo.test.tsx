import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ClipVideo } from './ClipVideo'

/** jsdom n'implémente pas `play`/`pause` — on les stubbe pour observer le comportement. */
function stubMediaElement() {
  const play = vi.fn(() => Promise.resolve())
  const pause = vi.fn()
  Object.defineProperty(window.HTMLMediaElement.prototype, 'play', {
    configurable: true,
    writable: true,
    value: play,
  })
  Object.defineProperty(window.HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    writable: true,
    value: pause,
  })
  return { play, pause }
}

describe('ClipVideo (animations d’exercices)', () => {
  let play: ReturnType<typeof vi.fn>
  let pause: ReturnType<typeof vi.fn>

  beforeEach(() => {
    ;({ play, pause } = stubMediaElement())
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('joue la boucle au montage (lecture automatique muette)', () => {
    render(<ClipVideo src="/media/x.mp4" alt="Squat" />)
    expect(play).toHaveBeenCalled()
  })

  it('un clic met la vidéo en pause, un second clic relance la lecture', () => {
    render(<ClipVideo src="/media/x.mp4" alt="Squat" />)
    const video = screen.getByLabelText('Squat')

    fireEvent.click(video)
    expect(pause).toHaveBeenCalled()

    play.mockClear()
    fireEvent.click(video)
    expect(play).toHaveBeenCalled()
  })

  it('affiche l’indice « Appuyez pour lire » lorsque la vidéo est en pause', () => {
    render(<ClipVideo src="/media/x.mp4" alt="Squat" hint />)
    const video = screen.getByLabelText('Squat')

    fireEvent.click(video)
    expect(screen.getByText('Appuyez pour lire')).toBeInTheDocument()
  })

  it('ne démarre pas la lecture quand l’utilisateur préfère réduire les animations', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          onchange: null,
          dispatchEvent: () => false,
        }) as MediaQueryList,
    )
    render(<ClipVideo src="/media/x.mp4" alt="Squat" />)
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    expect(play).not.toHaveBeenCalled()
    matchMedia.mockRestore()
  })
})
