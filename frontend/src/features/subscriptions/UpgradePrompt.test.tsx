import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'

const state = vi.hoisted(() => ({
  status: 'unauthenticated' as 'authenticated' | 'unauthenticated',
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({ status: state.status }),
}))

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { UpgradePrompt } = await import('./UpgradePrompt')

function renderPrompt(ui: React.ReactElement = <UpgradePrompt />) {
  return renderWithProviders([{ path: '/', element: ui }], { initialEntries: ['/'] })
}

describe('UpgradePrompt (F19)', () => {
  it('propose un lien vers /pricing aux visiteurs anonymes', async () => {
    state.status = 'unauthenticated'
    renderPrompt()

    const link = await screen.findByRole('link', { name: /voir les offres/i })
    expect(link.getAttribute('href')).toBe('/pricing')
  })

  it('propose un lien vers /app/settings/billing aux utilisateurs connectés', async () => {
    state.status = 'authenticated'
    renderPrompt()

    const link = await screen.findByRole('link', { name: /voir les offres/i })
    expect(link.getAttribute('href')).toBe('/app/settings/billing')
  })

  it('affiche un bouton déclenchant onCta quand on lui en donne un', async () => {
    const onCta = vi.fn()
    state.status = 'authenticated'
    renderPrompt(<UpgradePrompt onCta={onCta} />)

    const button = await screen.findByRole('button', { name: /voir les offres/i })
    button.click()
    expect(onCta).toHaveBeenCalledTimes(1)
  })
})
