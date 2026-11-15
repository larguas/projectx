import { expect, test } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// Captures d'écran de la page d'état de dev (F02) : desktop 1440 px et mobile
// 390 px, thème clair et sombre. Elles servent à la vérification visuelle ;
// les fichiers vont dans `.dev/screenshots/` (ignoré par git).
const OUT_DIR = join('.dev', 'screenshots')

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const

for (const viewport of VIEWPORTS) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`capture ${viewport.name} / ${colorScheme}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await page.emulateMedia({ colorScheme })

      await page.goto('/_dev/status')
      // Le tableau des endpoints n'apparaît qu'après la résolution du sondage.
      await expect(page.getByRole('table')).toBeVisible()

      mkdirSync(OUT_DIR, { recursive: true })
      const file = join(OUT_DIR, `dev-status-${viewport.name}-${colorScheme}.png`)
      await page.screenshot({ path: file, fullPage: true })
    })
  }
}
