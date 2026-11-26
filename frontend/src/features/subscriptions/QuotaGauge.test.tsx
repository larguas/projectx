import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { QuotaGauge } = await import('./QuotaGauge')

function render(props: React.ComponentProps<typeof QuotaGauge>) {
  return renderWithProviders([{ path: '/', element: <QuotaGauge {...props} /> }], {
    initialEntries: ['/'],
  })
}

describe('QuotaGauge (F19)', () => {
  it('affiche la progression normale quand sous le seuil d’alerte', () => {
    render({ label: 'Athlètes', used: 2, limit: 10 })

    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('20')
    expect(document.body.textContent).toContain('2')
    expect(document.body.textContent).toContain('/ 10')
    expect(document.body.textContent).not.toContain('proche du plafond')
  })

  it('avertit quand la jauge dépasse 80 %', () => {
    render({ label: 'Séances', used: 9, limit: 10 })

    expect(document.body.textContent).toContain('proche du plafond')
  })

  it('signale une jauge dépassée sans bloquer la lecture', () => {
    render({ label: 'Séances', used: 12, limit: 10 })

    expect(document.body.textContent).toContain('Plafond atteint')
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(
      '100',
    )
  })

  it('affiche « Illimité » sans barre quand la limite est nulle', () => {
    render({ label: 'Athlètes', used: 7, limit: null })

    expect(document.body.textContent).toContain('Illimité')
    expect(document.querySelector('[role="progressbar"]')).toBeNull()
  })

  it('formate le stockage en Go quand la limite dépasse 1 Go', () => {
    render({ label: 'Stockage', used: 512, limit: 1024, unit: 'mb' })

    expect(document.body.textContent).toContain('1 Go')
  })
})
