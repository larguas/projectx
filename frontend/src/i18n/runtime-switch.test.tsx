import { act, render, screen, waitFor } from '@testing-library/react'
import { useTranslation } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import i18n from '@/i18n'

/**
 * F25 — basculement de langue À L'EXÉCUTION (sélecteur de langue) :
 * react-i18next ne se re-rend que sur `languageChanged` (défauts
 * `bindI18n: 'languageChanged'`, `bindI18nStore: ''`). Ce test vérifie le
 * parcours réel : en ↔ fr ↔ es (packs câblés — `es` est un brouillon en
 * attente de relecture) et le repli `en` pour `ar` (visible dans le registre,
 * pack non câblé).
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

  it('es : pack câblé (brouillon), le texte suit la langue', async () => {
    render(<Probe />)
    await switchLanguage('es')
    // loadLanguage est asynchrone (import dynamique du pack puis re-résolution
    // via un second changeLanguage) : waitFor tolère le délai de chargement.
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('Cerrar'))
    expect(i18n.resolvedLanguage).toBe('es')

    await switchLanguage('fr')
    expect(screen.getByTestId('probe')).toHaveTextContent('Fermer')
  })

  it("ar : visible dans le registre, repli `en` tant que le pack n'est pas câblé", async () => {
    render(<Probe />)
    await switchLanguage('ar')
    expect(i18n.language).toBe('ar')
    expect(i18n.resolvedLanguage).toBe('en')
    expect(screen.getByTestId('probe')).toHaveTextContent('Close')

    await switchLanguage('fr')
    expect(screen.getByTestId('probe')).toHaveTextContent('Fermer')
  })
})
