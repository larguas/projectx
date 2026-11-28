import { useState } from 'react'
import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

import type { MuscleSelectorProps } from './MuscleSelector'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { MuscleSelector } = await import('./MuscleSelector')

const O = TEST_API_ORIGIN

/** Catalogue simulé, conforme au schéma généré (3 muscles, 2 groupes). */
const G_ARM = { id: 'g-arm-0001', code: 'brachial', name: 'Bras', body_region: 'upper_limb' }
const G_TRUNK = { id: 'g-trunk-001', code: 'thoracic', name: 'Tronc', body_region: 'trunk' }

const M_BICEPS = {
  id: 'm-biceps-01',
  code: 'biceps_brachii',
  name: 'Biceps brachial',
  latin_name: 'Biceps brachii',
  muscle_group: G_ARM,
  region: 'face antérieure du bras',
  side_relevant: true,
}
const M_TRICEPS = {
  id: 'm-triceps-01',
  code: 'triceps_brachii',
  name: 'Triceps brachial',
  latin_name: null,
  muscle_group: G_ARM,
  region: 'face postérieure du bras',
  side_relevant: true,
}
const M_PEC = {
  id: 'm-pec-0001',
  code: 'pectoralis_major',
  name: 'Grand pectoral',
  latin_name: 'Pectoralis major',
  muscle_group: G_TRUNK,
  region: '',
  side_relevant: false,
}

function catalogHandlers() {
  return [
    http.get(`${O}/api/v1/muscles/`, () =>
      HttpResponse.json({
        count: 3,
        next: null,
        previous: null,
        results: [M_BICEPS, M_TRICEPS, M_PEC],
      }),
    ),
    http.get(`${O}/api/v1/muscle-groups/`, () =>
      HttpResponse.json({ count: 2, next: null, previous: null, results: [G_ARM, G_TRUNK] }),
    ),
  ]
}

/** Harness à état local : le sélecteur est contrôlé, le harness joue le rôle du formulaire. */
function StatefulSelector({
  initial = [],
  withRoles,
  roles,
  onChangeSpy,
  onRoleChange,
}: {
  initial?: string[]
  withRoles?: boolean
  roles?: MuscleSelectorProps['roles']
  onChangeSpy: (ids: string[]) => void
  onRoleChange?: MuscleSelectorProps['onRoleChange']
}) {
  const [value, setValue] = useState<string[]>(initial)
  return (
    <MuscleSelector
      value={value}
      onChange={(ids) => {
        onChangeSpy(ids)
        setValue(ids)
      }}
      withRoles={withRoles}
      roles={roles}
      onRoleChange={onRoleChange}
    />
  )
}

function renderSelector(props: Partial<MuscleSelectorProps> & { initial?: string[] } = {}) {
  const onChange = vi.fn()
  const onRoleChange = vi.fn()
  const utils = renderWithProviders([
    {
      path: '*',
      element: (
        <StatefulSelector
          initial={props.initial ?? props.value}
          withRoles={props.withRoles}
          roles={props.roles}
          onChangeSpy={onChange}
          onRoleChange={onRoleChange}
        />
      ),
    },
  ])
  return { ...utils, onChange, onRoleChange }
}

describe('MuscleSelector (F08)', () => {
  it('affiche les muscles groupés par groupe musculaire', async () => {
    server.use(...catalogHandlers())
    renderSelector()

    await screen.findByText('Biceps brachial')
    expect(screen.getByRole('heading', { name: 'Bras' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Tronc' })).toBeInTheDocument()
    expect(screen.getByText('Grand pectoral')).toBeInTheDocument()
  })

  it('filtre à la recherche sur nom, latin ou code (insensible aux accents)', async () => {
    server.use(...catalogHandlers())
    const user = userEvent.setup()
    renderSelector()

    await screen.findByText('Biceps brachial')
    // « pectoralis » ne correspond qu’au nom latin du grand pectoral.
    await user.type(screen.getByRole('searchbox', { name: 'Rechercher un muscle' }), 'pectoralis')

    expect(await screen.findByText('Grand pectoral')).toBeInTheDocument()
    expect(screen.queryByText('Biceps brachial')).not.toBeInTheDocument()
    // Le groupe sans résultat disparaît.
    expect(screen.queryByRole('heading', { name: 'Bras' })).not.toBeInTheDocument()
  })

  it('affiche le message « aucun muscle » quand la recherche ne correspond à rien', async () => {
    server.use(...catalogHandlers())
    const user = userEvent.setup()
    renderSelector()

    await screen.findByText('Biceps brachial')
    await user.type(screen.getByRole('searchbox'), 'zzz-inexistant')

    expect(
      await screen.findByText('Aucun muscle ne correspond à cette recherche.'),
    ).toBeInTheDocument()
  })

  it('coche/décoche un muscle et notifie `onChange` avec la liste d’ids', async () => {
    server.use(...catalogHandlers())
    const user = userEvent.setup()
    const { onChange } = renderSelector({ value: [] })

    const checkbox = (await screen.findByLabelText('Biceps brachial')) as HTMLInputElement
    await user.click(checkbox)
    expect(onChange).toHaveBeenLastCalledWith(['m-biceps-01'])

    await user.click(checkbox)
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('avec `withRoles` : un sélecteur de rôle par muscle coché, défaut « principal »', async () => {
    server.use(...catalogHandlers())
    const user = userEvent.setup()
    const { onRoleChange } = renderSelector({ value: [M_BICEPS.id], withRoles: true, roles: {} })

    // Un seul muscle est coché → un seul sélecteur de rôle.
    const roleSelect = (await screen.findByRole('combobox', {
      name: 'Rôle de Biceps brachial',
    })) as HTMLSelectElement
    expect(screen.queryByRole('combobox', { name: /Triceps/ })).not.toBeInTheDocument()
    expect(roleSelect.value).toBe('primary')

    await user.selectOptions(roleSelect, 'secondary')
    expect(onRoleChange).toHaveBeenCalledWith(M_BICEPS.id, 'secondary')
  })

  it('laisse le conteneur de groupe non tronqué (le dialogue défile jusqu’aux boutons, sans vide final)', async () => {
    server.use(...catalogHandlers())
    renderSelector()

    await screen.findByText('Biceps brachial')
    const group = screen.getByRole('group', { name: 'Muscles par groupe' })
    // Régression (F08) : un conteneur tronqué (`max-h-64` + `overflow-y-auto`)
    // gonflait le défilement du dialogue avec un vide final — la liste doit
    // s'afficher en entier et laisser le dialogue défiler jusqu'aux boutons.
    expect(group.className).not.toMatch(/max-h-64|overflow-y-auto/)
    expect(group.querySelector('ul')).toBeInTheDocument()
  })

  it('état d’erreur : message + « Réessayer » relance la requête', async () => {
    server.use(
      http.get(`${O}/api/v1/muscles/`, () =>
        HttpResponse.json({ detail: 'Erreur' }, { status: 500 }),
      ),
      http.get(`${O}/api/v1/muscle-groups/`, () =>
        HttpResponse.json({ detail: 'Erreur' }, { status: 500 }),
      ),
    )
    const user = userEvent.setup()
    renderSelector()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    const retry = screen.getByRole('button', { name: 'Réessayer' })

    // Le backend « revient » : la relance recharge le catalogue.
    server.use(...catalogHandlers())
    await user.click(retry)
    expect(await screen.findByText('Biceps brachial')).toBeInTheDocument()
  })
})
