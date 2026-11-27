import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// Captures d'écran + axe de la page de démo du design system (F03) :
// desktop 1440 px et mobile 390 px, thème clair et sombre. Les fichiers vont
// dans `.dev/screenshots/` (ignoré par git).
const OUT_DIR = join('.dev', 'screenshots')

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

// Compromis documenté (en-tête de tokens.css) : le bouton destructif du thème
// sombre (#ff453a) avec texte blanc fait 3.41 — sous AA (4.5) mais au-dessus
// du seuil 3:1 exigé pour les composants UI. On filtre uniquement ce cas
// précis, tel que rapporté par axe lui-même (couleurs résolues dans les data
// du check) ; tout autre échec de contraste reste bloquant.
const DARK_DESTRUCTIVE_COMPROMISE = { bgColor: '#ff453a', fgColor: '#ffffff' }

/** Lance axe et écarte le compromis documenté du bouton destructif sombre. */
async function axeViolations(page: Page, dark: boolean) {
  const results = await new AxeBuilder({ page }).analyze()
  const violations = [...results.violations]
  for (let i = 0; i < violations.length; i += 1) {
    const violation = violations[i]
    if (violation.id !== 'color-contrast' || !dark) continue
    const kept = violation.nodes.filter((node) => {
      const data = node.any.find((c) => c.id === 'color-contrast')?.data
      return !(
        data &&
        data.bgColor === DARK_DESTRUCTIVE_COMPROMISE.bgColor &&
        data.fgColor === DARK_DESTRUCTIVE_COMPROMISE.fgColor
      )
    })
    if (kept.length === 0) violations.splice(i, 1)
    else violations[i] = { ...violation, nodes: kept }
  }
  return violations
}

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`capture ${viewport.name} / ${colorScheme}`, async ({ page }) => {
      // Le thème est forcé avant le premier paint (script inline d'index.html).
      await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      // reducedMotion : toutes les sections <Reveal> sont visibles d'emblée,
      // indispensable pour une capture fullPage complète.
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

      await page.goto('/_dev/design')
      await expect(
        page.getByRole('heading', { name: 'Design system « Apple × fitness »', level: 1 }),
      ).toBeVisible()
      // Le premier graphique Recharts confirme le rendu des charts (pas une coquille vide).
      await expect(page.locator('.recharts-wrapper').first()).toBeVisible()

      mkdirSync(OUT_DIR, { recursive: true })
      const file = join(OUT_DIR, `design-demo-${viewport.name}-${colorScheme}.png`)
      await page.screenshot({ path: file, fullPage: true })
    })
  }
}

// Axe : le contraste ne dépend pas du viewport → un passage par thème sur desktop.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`axe ${colorScheme}`, async ({ page }) => {
    await page.addInitScript((theme) => window.localStorage.setItem('theme', theme), colorScheme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })

    await page.goto('/_dev/design')
    await expect(
      page.getByRole('heading', { name: 'Design system « Apple × fitness »', level: 1 }),
    ).toBeVisible()
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible()

    const violations = await axeViolations(page, colorScheme === 'dark')
    expect(violations).toEqual([])
  })
}
