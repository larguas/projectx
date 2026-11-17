import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import i18n from '@/i18n'
import { renderWithProviders } from '@/test/render'

import { AnalyticsTab } from './AnalyticsTab'

function renderTab() {
  return renderWithProviders([{ path: '*', element: <AnalyticsTab /> }])
}

/**
 * F11 : la feature 09 backend est absente du contrat OpenAPI — l'onglet doit
 * afficher un état honnête (aucune donnée inventée), en fr et en en.
 */
describe('AnalyticsTab', () => {
  it('affiche un état « bientôt disponible » sans aucune donnée', async () => {
    renderTab()

    expect(await screen.findByText('Analyse bientôt disponible')).toBeInTheDocument()
    expect(
      await screen.findByText(
        "Les indicateurs, la qualité du signal et la traçabilité des séances arrivent avec la prochaine version du serveur. Aucune donnée n'est inventée en attendant.",
      ),
    ).toBeInTheDocument()

    // La même promesse existe en anglais.
    await i18n.changeLanguage('en')
    expect(await screen.findByText('Analytics coming soon')).toBeInTheDocument()
  })
})
