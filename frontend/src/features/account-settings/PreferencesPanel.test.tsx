import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '@/test/render'
import i18n from '@/i18n'

const { PreferencesPanel } = await import('@/features/account-settings/PreferencesPanel')

function renderPanel() {
  return renderWithProviders(
    [{ path: '/app/account/preferences', element: <PreferencesPanel /> }],
    {
      initialEntries: ['/app/account/preferences'],
    },
  )
}

describe('préférences d’interface (F06)', () => {
  it('bascule le thème et l’applique sur <html> (mémorisé dans localStorage)', async () => {
    const user = userEvent.setup()
    renderPanel()

    await user.click(screen.getByRole('radio', { name: 'Sombre' }))

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('theme')).toBe('dark')

    await user.click(screen.getByRole('radio', { name: 'Clair' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(window.localStorage.getItem('theme')).toBe('light')
  })

  it('change la langue de l’interface (mémorisée, reflétée immédiatement)', async () => {
    const user = userEvent.setup()
    renderPanel()

    expect(screen.getByText('Préférences')).toBeTruthy()
    // Sélecteur de langue : menu déroulant itérant le registre (F25/D8).
    await user.click(screen.getByRole('combobox', { name: /Langue de l’interface/ }))
    await user.click(await screen.findByRole('option', { name: 'English' }))

    // L'interface bascule en anglais et la préférence est mémorisée.
    expect(await screen.findByText('Preferences')).toBeTruthy()
    expect(i18n.language).toBe('en')
    expect(window.localStorage.getItem('lang')).toBe('en')
  })
})
