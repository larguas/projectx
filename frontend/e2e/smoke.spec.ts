import { expect, test } from '@playwright/test'

test('la page d’accueil se charge', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /effort musculaire/i })).toBeVisible()
})

test('une route inconnue affiche la page 404', async ({ page }) => {
  await page.goto('/inexistant')
  await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible()
})
