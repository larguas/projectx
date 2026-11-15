import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider, useTheme, type ThemePreference } from './ThemeProvider'

/** jsdom n'expose pas matchMedia : stub contrôlable pour tester le suivi système. */
function installMatchMedia(initialDark: boolean) {
  let dark = initialDark
  const listeners = new Set<() => void>()
  const mediaQueryList = {
    get matches() {
      return dark
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: (_event: string, listener: () => void) => {
      listeners.add(listener)
    },
    removeEventListener: (_event: string, listener: () => void) => {
      listeners.delete(listener)
    },
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: () => true,
  }
  const stub = Object.assign(vi.fn().mockReturnValue(mediaQueryList), {
    setDark(value: boolean) {
      dark = value
      listeners.forEach((listener) => listener())
    },
  })
  vi.stubGlobal('matchMedia', stub)
  return stub
}

function Probe({ applyTheme }: { applyTheme?: ThemePreference }) {
  const { theme, resolved, setTheme } = useTheme()
  return (
    <div>
      <span data-testid="probe-theme">{theme}</span>
      <span data-testid="probe-resolved">{resolved}</span>
      {applyTheme && (
        <button type="button" onClick={() => setTheme(applyTheme)}>
          changer le thème
        </button>
      )}
    </div>
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.theme
})

describe('ThemeProvider', () => {
  it("défaut 'system' : suit la préférence système (clair)", () => {
    installMatchMedia(false)
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('probe-theme')).toHaveTextContent('system')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it("défaut 'system' : suit la préférence système (sombre)", () => {
    installMatchMedia(true)
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('probe-resolved')).toHaveTextContent('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it("en mode 'system', suit un changement de préférence système", () => {
    const stub = installMatchMedia(false)
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(document.documentElement.dataset.theme).toBe('light')
    act(() => {
      stub.setDark(true)
    })
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(screen.getByTestId('probe-resolved')).toHaveTextContent('dark')
  })

  it('impose un thème explicite, même contre la préférence système', async () => {
    installMatchMedia(false)
    render(
      <ThemeProvider>
        <Probe applyTheme="dark" />
      </ThemeProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'changer le thème' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(screen.getByTestId('probe-theme')).toHaveTextContent('dark')
  })

  it("mémorise la préférence dans localStorage['theme']", async () => {
    installMatchMedia(false)
    render(
      <ThemeProvider>
        <Probe applyTheme="dark" />
      </ThemeProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'changer le thème' }))
    expect(window.localStorage.getItem('theme')).toBe('dark')
  })

  it('reprend la préférence mémorisée au montage', () => {
    installMatchMedia(false)
    window.localStorage.setItem('theme', 'dark')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('probe-theme')).toHaveTextContent('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it("ignore une valeur mémorisée invalide (retourne à 'system')", () => {
    installMatchMedia(false)
    window.localStorage.setItem('theme', 'nope')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('probe-theme')).toHaveTextContent('system')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('fonctionne sans matchMedia (repli clair, jsdom)', async () => {
    // Pas de stub : ThemeProvider doit dégrader proprement.
    render(
      <ThemeProvider>
        <Probe applyTheme="dark" />
      </ThemeProvider>,
    )
    expect(document.documentElement.dataset.theme).toBe('light')
    await userEvent.click(screen.getByRole('button', { name: 'changer le thème' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
