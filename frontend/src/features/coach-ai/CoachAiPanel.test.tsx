/**
 * Tests du panneau Coach IA (F23) — MSW typé sur le schéma généré.
 *
 * Couvre : gares (service non configuré), consentement (divulgation +
 * acceptation), fil de conversation (question → travail → réponse + suggestions),
 * refus médical rendu tel quel, formulaire d'intake (validation Zod + POST plan)
 * et carte de proposition (application par le propriétaire).
 *
 * Polling réel : `useJob` rafraîchit toutes les 2,5 s tant que l'état est
 * `queued`/`running` — le test « question » enchaîne `running` → `succeeded`
 * et attend le deuxième tick (timeout élargi).
 */

import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement.
const { CoachAiPanel } = await import('./CoachAiPanel')

const O = TEST_API_ORIGIN
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const CONVERSATION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const JOB_ID = '12121212-3434-4656-8787-909090909090'
const PROPOSAL_ID = 'abcdefab-cdef-4abc-8def-123456789abc'
const EXERCISE_ID = 'eeeeeeee-1111-4222-8333-444444444444'

/** Profil « soi » : `email` renseigné (marqueur de propriété côté backend). */
const OWN = {
  id: ATHLETE_ID,
  email: 'athlete@demo.local',
  display_name: 'Awa Demo',
  photo: null,
  date_of_birth: '1995-04-12',
  sex: 'female',
  height_cm: 168,
  weight_kg: 78,
  dominant_side: 'right',
  sport: 'Rugby',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

function statusFixture(overrides: Record<string, unknown> = {}) {
  return {
    configured: true,
    fixture: false,
    disclosure_version: 'coach-ai-v1',
    consent_required: false,
    job: null,
    pending_proposal: null,
    cap: { used: 1, limit: 30 },
    last_outcome: null,
    max_message_len: 2000,
    kinds: ['ask', 'debrief', 'plan', 'review'],
    ...overrides,
  }
}

const CONVERSATION = {
  id: CONVERSATION_ID,
  title: 'Volume musculaire',
  athlete: ATHLETE_ID,
  created_at: '2026-12-12T22:13:26Z',
  updated_at: '2026-12-12T22:13:37Z',
}

function userMessage(content: string) {
  return {
    id: 'msg-user-1',
    role: 'user',
    kind: 'ask',
    content,
    meta: {},
    sources: [],
    created_at: '2026-12-12T22:13:26Z',
  }
}

function assistantMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg-assistant-1',
    role: 'assistant',
    kind: 'ask',
    content: 'Tes muscles les plus sollicités : rectus femoris, gastrocnémius, grand fessier.',
    meta: { model: 'qwen4', tokens: 800 },
    sources: ['training', 'exercises'],
    created_at: '2026-12-12T22:13:37Z',
    ...overrides,
  }
}

interface MockOptions {
  /** Statut — objet OU fonction (les tests à état la muent, ex. consentement). */
  status?: Record<string, unknown> | (() => Record<string, unknown>)
  conversations?: object[]
  conversationDetail?: object
  /** Réponses successives du polling (la dernière se répète). */
  jobStates?: string[]
  onAsk?: (body: unknown) => void
  onPlan?: (body: unknown) => void
  onConsent?: () => void
  /** Proposition retournée par GET/apply (mutée par les tests à état). */
  proposal?: () => object
}

function mockCoachAi({
  status = {},
  conversations = [],
  conversationDetail,
  jobStates = ['succeeded'],
  onAsk,
  onPlan,
  onConsent,
  proposal,
}: MockOptions = {}) {
  let jobIndex = 0
  const baseJob = {
    id: JOB_ID,
    kind: 'ask',
    state: 'succeeded',
    result: {
      answer: 'Tes muscles les plus sollicités : rectus femoris, gastrocnémius, grand fessier.',
      follow_ups: ['Comment progresser sur le squat ?'],
    },
    error: null,
    created_at: '2026-12-12T22:13:26Z',
    started_at: '2026-12-12T22:13:27Z',
    finished_at: '2026-12-12T22:13:37Z',
  }
  server.use(
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json({ count: 1, next: null, previous: null, results: [OWN] }),
    ),
    http.get(`${O}/api/v1/coach-ai/status/`, () =>
      HttpResponse.json(statusFixture(typeof status === 'function' ? status() : status)),
    ),
    http.get(`${O}/api/v1/coach-ai/disclosure/`, () =>
      HttpResponse.json({
        version: 'coach-ai-v1',
        provider: { label: 'LLM local (API OpenAI-compatible)', host: 'localhost:8888' },
        categories: [{ id: 'profile' }, { id: 'training' }, { id: 'bodyweight' }],
      }),
    ),
    http.post(`${O}/api/v1/coach-ai/consent/`, () => {
      onConsent?.()
      // 201 sans corps + `Content-Length: 0` : comme le vrai backend (sinon
      // openapi-fetch tente `.json()` sur un corps vide et rejette).
      return new HttpResponse(null, { status: 201, headers: { 'Content-Length': '0' } })
    }),
    http.get(`${O}/api/v1/coach-ai/conversations/`, () => HttpResponse.json(conversations)),
    http.get(`${O}/api/v1/coach-ai/conversations/${CONVERSATION_ID}/`, () =>
      HttpResponse.json(
        conversationDetail ?? {
          ...CONVERSATION,
          messages: [userMessage('Quels muscles ai-je le plus sollicités ?'), assistantMessage()],
        },
      ),
    ),
    http.post(`${O}/api/v1/coach-ai/ask/`, async ({ request }) => {
      onAsk?.(await request.json())
      return HttpResponse.json(
        { job: { ...baseJob, state: 'queued' }, conversation_id: CONVERSATION_ID },
        { status: 202 },
      )
    }),
    http.post(`${O}/api/v1/coach-ai/plan/`, async ({ request }) => {
      onPlan?.(await request.json())
      return HttpResponse.json(
        {
          job: { ...baseJob, kind: 'plan', result: { proposal_id: PROPOSAL_ID } },
          conversation_id: CONVERSATION_ID,
        },
        { status: 202 },
      )
    }),
    http.get(`${O}/api/v1/coach-ai/jobs/${JOB_ID}/`, () => {
      const state = jobStates[Math.min(jobIndex, jobStates.length - 1)]
      jobIndex += 1
      return HttpResponse.json({
        ...baseJob,
        state,
        result: state === 'succeeded' ? baseJob.result : null,
      })
    }),
  )
  if (proposal) {
    server.use(
      http.get(`${O}/api/v1/coach-ai/proposals/${PROPOSAL_ID}/`, () =>
        HttpResponse.json(proposal()),
      ),
      http.get(`${O}/api/v1/exercises/${EXERCISE_ID}/`, () =>
        HttpResponse.json({ id: EXERCISE_ID, name: 'Squat à la barre' }),
      ),
    )
  }
}

function renderPanel() {
  return renderWithProviders([{ path: '/app/coach-ai', element: <CoachAiPanel /> }], {
    initialEntries: ['/app/coach-ai'],
  })
}

describe('CoachAiPanel (F23)', () => {
  it('affiche la gare « service non configuré »', async () => {
    mockCoachAi({ status: { configured: false } })
    renderPanel()
    expect(await screen.findByText('Coach IA indisponible')).toBeInTheDocument()
    expect(screen.getByText(/n'est pas configuré sur cette instance/)).toBeInTheDocument()
  })

  it('demande le consentement avant toute discussion (divulgation + acceptation)', async () => {
    let consentGiven = false
    mockCoachAi({
      // Fonction : le statut est évalué à CHAQUE requête (bascule après acceptation).
      status: () => ({ consent_required: !consentGiven }),
      conversations: [CONVERSATION],
      onConsent: () => {
        consentGiven = true
      },
    })
    renderPanel()

    // Le dialogue s'ouvre tout seul ; la divulgation liste les catégories
    // (findByText : la requête de divulgation se résout après l'ouverture).
    expect(await screen.findByText('Avant de commencer')).toBeInTheDocument()
    expect(await screen.findByText('Données transmises au modèle')).toBeInTheDocument()
    expect(screen.getByText('Poids de corps')).toBeInTheDocument()

    // Le fil est verrouillé tant que consentement non donné.
    expect(
      screen.getByPlaceholderText('Acceptez la divulgation pour pouvoir discuter.'),
    ).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'J’accepte' }))

    // Consentement enregistré → le statut est revalidé → le fil se déverrouille.
    await waitFor(() => expect(consentGiven).toBe(true))
    await waitFor(() =>
      expect(
        screen.queryByPlaceholderText('Acceptez la divulgation pour pouvoir discuter.'),
      ).not.toBeInTheDocument(),
    )
  })

  it('question → travail → réponse du modèle + suggestions de suivi', async () => {
    let askBody: Record<string, unknown> | undefined
    mockCoachAi({
      conversations: [CONVERSATION],
      // Premier tick « running » (indicateur), deuxième tick « succeeded » (2,5 s plus tard).
      jobStates: ['running', 'succeeded'],
      onAsk: (body) => {
        askBody = body as Record<string, unknown>
      },
    })
    renderPanel()

    // Le fil existant s'affiche (conversation la plus récente sélectionnée).
    expect(
      await screen.findByText(
        'Tes muscles les plus sollicités : rectus femoris, gastrocnémius, grand fessier.',
      ),
    ).toBeInTheDocument()

    // Nouvelle question : saisie + envoi (POST ask/ → 202 → polling).
    const input = screen.getByLabelText('Votre message au Coach IA')
    await userEvent.type(input, 'Et mes mollets ?')
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }))

    expect(await screen.findByText(/Le modèle analyse vos données/)).toBeInTheDocument()
    await waitFor(() => expect(askBody).toMatchObject({ athlete: ATHLETE_ID, lang: 'fr' }))
    expect(askBody?.text).toBe('Et mes mollets ?')
    expect(askBody?.conversation_id).toBe(CONVERSATION_ID)

    // Deuxième tick de polling (~2,5 s) : travail succeed → suggestions de suivi.
    await waitFor(
      () => expect(screen.getByText('Comment progresser sur le squat ?')).toBeInTheDocument(),
      { timeout: 8000 },
    )
    expect(screen.queryByText(/Le modèle analyse vos données/)).not.toBeInTheDocument()
  }, 20000) // polling réel 2,5 s × 2 ticks : marge sous charge CPU élevée.

  it('rend le refus médical tel quel (aucun appel au modèle)', async () => {
    mockCoachAi({
      conversations: [CONVERSATION],
      conversationDetail: {
        ...CONVERSATION,
        messages: [
          userMessage('J’ai une douleur au genou, est-ce grave ?'),
          assistantMessage({
            content: '',
            meta: { refused: true, code: 'medical' },
            sources: [],
          }),
        ],
      },
    })
    renderPanel()

    // Premier rendu complet (requêtes + i18n) : timeout élargi sous charge CPU.
    expect(
      await screen.findByText('Demande médicale', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.getByText(/consultez un professionnel de santé/)).toBeInTheDocument()
  })

  it('formulaire d’intake : validation Zod puis mise en file du plan', async () => {
    let planBody: Record<string, unknown> | undefined
    mockCoachAi({ onPlan: (body) => (planBody = body as Record<string, unknown>) })
    renderPanel()

    await userEvent.click(await screen.findByRole('button', { name: 'Générer un programme' }))
    const dialog = await screen.findByRole('dialog')

    // Soumission vide : le champ objectif est requis (message Zod traduit).
    await userEvent.click(within(dialog).getByRole('button', { name: 'Générer' }))
    expect(await within(dialog).findByText('Décrivez votre objectif.')).toBeInTheDocument()

    // Saisie valide → POST plan/ avec l'intake complet (valeurs par défaut du formulaire).
    await userEvent.type(within(dialog).getByLabelText('Objectif'), 'Renforcer le bas du corps')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Générer' }))

    await waitFor(() => expect(planBody).toBeDefined())
    expect(planBody?.intake).toMatchObject({
      goal: 'Renforcer le bas du corps',
      experience: 'intermediate',
      days_per_week: 3,
      session_minutes: 60,
    })
  })

  it('carte de proposition : le propriétaire applique (statut → Appliquée)', async () => {
    let proposalStatus = 'pending'
    const proposalFixture = () => ({
      id: PROPOSAL_ID,
      kind: 'plan',
      status: proposalStatus,
      payload: {
        name: 'Bas du corps — 3 × 60 min',
        summary: 'Renforcement et explosivité.',
        routines: [
          {
            name: 'Force bas du corps',
            why: 'Objectif explosivité.',
            exercises: [{ exercise_id: EXERCISE_ID, sets: 4, reps: 5, why: 'Muscle directeur.' }],
          },
        ],
        week_template: [{ day: 'monday', routine: 'Force bas du corps' }],
      },
      applied_at: null,
      undone_at: null,
      expires_at: '2026-12-26T22:13:37Z',
      created_at: '2026-12-12T22:13:37Z',
    })
    mockCoachAi({
      conversations: [CONVERSATION],
      conversationDetail: {
        ...CONVERSATION,
        messages: [
          userMessage('Fais-moi un programme.'),
          assistantMessage({
            kind: 'plan',
            content: 'Voici une proposition.',
            meta: { proposal_id: PROPOSAL_ID },
          }),
        ],
      },
      proposal: proposalFixture,
    })
    // L'apply fait basculer le statut (le badge et les boutons suivent).
    server.use(
      http.post(`${O}/api/v1/coach-ai/proposals/${PROPOSAL_ID}/apply/`, () => {
        proposalStatus = 'accepted'
        return HttpResponse.json({
          ...proposalFixture(),
          applied_at: '2026-12-12T23:00:00Z',
        })
      }),
    )
    renderPanel()

    // La carte résout le nom d'exercice via la bibliothèque (asynchrone).
    expect(await screen.findByText('Bas du corps — 3 × 60 min')).toBeInTheDocument()
    expect(await screen.findByText('Squat à la barre')).toBeInTheDocument()
    expect(screen.getByText('En attente')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Appliquer' }))

    await waitFor(() => expect(proposalStatus).toBe('accepted'))
    expect(await screen.findByText('Appliquée')).toBeInTheDocument()
  })

  it('carte de revue : renommage, réordonnancement, durée et suppression rendus', async () => {
    const EXERCISE_ID_2 = 'eeeeeeee-1111-4222-8333-444444444445'
    const WORKOUT_ID = 'ffffffff-1111-4222-8333-444444444444'
    const WORKOUT_ID_2 = 'ffffffff-1111-4222-8333-444444444445'
    const proposalFixture = () => ({
      id: PROPOSAL_ID,
      kind: 'review',
      status: 'pending',
      payload: {
        summary: 'Instructions exécutées.',
        changes: [
          {
            type: 'rename_workout',
            workout_id: WORKOUT_ID,
            name: 'Haut du corps v2',
            why: 'Comme demandé.',
          },
          {
            type: 'reorder_exercises',
            workout_id: WORKOUT_ID,
            orders: [EXERCISE_ID, EXERCISE_ID_2],
            why: 'Ordre demandé.',
          },
          {
            type: 'set_seconds',
            workout_id: WORKOUT_ID,
            exercise_id: EXERCISE_ID,
            seconds: 45,
            why: 'Mode isométrique.',
          },
          {
            type: 'delete_workout',
            workout_id: WORKOUT_ID_2,
            why: 'Suppression demandée.',
          },
        ],
      },
      applied_at: null,
      undone_at: null,
      expires_at: null,
      created_at: '2026-12-12T22:13:37Z',
    })
    mockCoachAi({
      conversations: [CONVERSATION],
      conversationDetail: {
        ...CONVERSATION,
        messages: [
          userMessage('Renomme la séance A, inverse l’ordre et supprime la B.'),
          assistantMessage({
            kind: 'review',
            content: 'Voici les changements proposés.',
            meta: { proposal_id: PROPOSAL_ID },
          }),
        ],
      },
      proposal: proposalFixture,
    })
    server.use(
      http.get(`${O}/api/v1/exercises/${EXERCISE_ID_2}/`, () =>
        HttpResponse.json({ id: EXERCISE_ID_2, name: 'Développé couché' }),
      ),
      http.get(`${O}/api/v1/workouts/${WORKOUT_ID}/`, () =>
        HttpResponse.json({ id: WORKOUT_ID, name: 'Séance A' }),
      ),
      http.get(`${O}/api/v1/workouts/${WORKOUT_ID_2}/`, () =>
        HttpResponse.json({ id: WORKOUT_ID_2, name: 'Séance B' }),
      ),
    )
    renderPanel()

    // Libellés des nouveaux types (liste fermée côté backend). Timeout élargi
    // pour le premier rendu complet (requêtes + i18n) sous charge CPU.
    expect(
      await screen.findByText('Renommage du plan', undefined, { timeout: 5000 }),
    ).toBeInTheDocument()
    expect(screen.getByText('Réordonnancement')).toBeInTheDocument()
    expect(screen.getByText('Ajustement de la durée')).toBeInTheDocument()
    expect(screen.getByText('Suppression du plan')).toBeInTheDocument()
    // Détails résolus (noms d'exercices/plans via requêtes asynchrones) —
    // format « libellé: valeur » (cf. `formatChangeDetail`).
    expect(await screen.findByText(/nouveau nom: Haut du corps v2/)).toBeInTheDocument()
    expect(
      await screen.findByText(/ordre: Squat à la barre → Développé couché/),
    ).toBeInTheDocument()
    expect(screen.getByText(/45 s/)).toBeInTheDocument()
    expect(screen.getByText('Séance B')).toBeInTheDocument()
  })
})
