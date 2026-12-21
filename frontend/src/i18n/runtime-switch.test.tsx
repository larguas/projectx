import { act, render, screen } from '@testing-library/react'
import { useTranslation } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import i18n from '@/i18n'

/**
 * F25 — basculement de langue À L'EXÉCUTION (sélecteur de langue) :
 * react-i18next ne se re-rend que sur `languageChanged` (défauts
 * `bindI18n: 'languageChanged'`, `bindI18nStore: ''`). Ce test vérifie le
 * parcours réel : en ↔ fr (packs câblés) et le repli `en` pour `es`/`ar`
 * (registre visible mais packs non câblés — phase post-validation, F25).
 */

function Probe() {
  const { t } = useTranslation()
  return <span data-testid="probe">{t('common.close')}</span>
}

/** Bascule de langue dans `act` : les événements i18next déclenchent des `setT`. */
async function switchLanguage(code: string) {
  await act(async () => {
    await i18n.changeLanguage(code)
  })
}

describe("basculement de langue à l'exécution (F25)", () => {
  it('en ↔ fr : le texte affiché suit la langue', async () => {
    render(<Probe />)
    // Langue épinglée par les tests (reset-language.ts) : fr.
    expect(screen.getByTestId('probe')).toHaveTextContent('Fermer')

    await switchLanguage('en')
    expect(screen.getByTestId('probe')).toHaveTextContent('Close')

    await switchLanguage('fr')
    expect(screen.getByTestId('probe')).toHaveTextContent('Fermer')
  })

  it("es : visible dans le registre mais repli `en` tant que le pack n'est pas câblé", async () => {
    render(<Probe />)
    await switchLanguage('es')
    expect(i18n.language).toBe('es')
    expect(i18n.resolvedLanguage).toBe('en')
    expect(screen.getByTestId('probe')).toHaveTextContent('Close')

    await switchLanguage('fr')
    expect(screen.getByTestId('probe')).toHaveTextContent('Fermer')
  })
})
