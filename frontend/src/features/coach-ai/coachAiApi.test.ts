/**
 * Tests de la couche API du Coach IA (F23) — MSW typé sur le schéma généré.
 *
 * Réponses calquées sur le backend de la feature 16 : mise en file 202
 * (`job` + `conversation_id`), polling `jobs/{id}/`, consentement 201,
 * erreurs à code stable (`busy` 409, `consent_required` 403, `cap_reached` 429).
 */

import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import type { ApiError as ApiErrorType } from '@/api/client'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import DYNAMIQUE APRÈS le stub : le client d'API résout l'origine au
// chargement du module — un import statique figerait `/api` (relatif) et
// aucune requête ne serait interceptée par MSW. `import type` ci-dessus est
// effacé à la compilation : aucun chargement de module à ce stade.
const {
  applyProposal,
  ask,
  debrief,
  deleteConversation,
  dismissProposal,
  getConversation,
  getDisclosure,
  getJob,
  getProposal,
  getStatus,
  listConversations,
  plan,
  recordConsent,
  review,
  undoProposal,
} = await import('./coachAiApi')

const O = TEST_API_ORIGIN
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const CONVERSATION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const JOB_ID = '12121212-3434-4656-8787-909090909090'
const PROPOSAL_ID = 'abcdefab-cdef-4abc-8def-123456789abc'

const STATUS = {
  configured: true,
  fixture: false,
  disclosure_version: 'coach-ai-v1',
  consent_required: false,
  job: null,
  pending_proposal: null,
  cap: { used: 3, limit: 30 },
  last_outcome: null,
  max_message_len: 2000,
  kinds: ['ask', 'debrief', 'plan', 'review'],
}

const DISCLOSURE = {
  version: 'coach-ai-v1',
  provider: { label: 'LLM local (API OpenAI-compatible)', host: 'windows-server:8888' },
  categories: [{ id: 'profile' }, { id: 'bodyweight' }],
}

const JOB = {
  id: JOB_ID,
  kind: 'ask',
  state: 'succeeded',
  result: { answer: 'Volume hebdomadaire : 240 min.', follow_ups: ['Et côté mollets ?'] },
  error: null,
  created_at: '2026-12-12T22:13:26Z',
  started_at: '2026-12-12T22:13:27Z',
  finished_at: '2026-12-12T22:13:37Z',
}

function errorBody(code: string, status: number) {
  return HttpResponse.json({ error: { code, message: code, details: null } }, { status })
}

describe('coachAiApi — statut et consentement (F23)', () => {
  it('récupère le statut du Coach IA', async () => {
    server.use(http.get(`${O}/api/v1/coach-ai/status/`, () => HttpResponse.json(STATUS)))
    const status = await getStatus()
    expect(status.configured).toBe(true)
    expect(status.cap).toEqual({ used: 3, limit: 30 })
    expect(status.max_message_len).toBe(2000)
  })

  it('récupère la divulgation versionnée (jamais la clé)', async () => {
    server.use(http.get(`${O}/api/v1/coach-ai/disclosure/`, () => HttpResponse.json(DISCLOSURE)))
    const disclosure = await getDisclosure()
    expect(disclosure.version).toBe('coach-ai-v1')
    expect(disclosure.categories).toHaveLength(2)
  })

  it('enregistre le consentement versionné (201)', async () => {
    let received: unknown
    server.use(
      http.post(`${O}/api/v1/coach-ai/consent/`, async ({ request }) => {
        received = await request.json()
        // Le vrai backend répond 201 SANS corps avec `Content-Length: 0` :
        // openapi-fetch court-circuite alors l'analyse (pas de `.json()` sur vide).
        return new HttpResponse(null, { status: 201, headers: { 'Content-Length': '0' } })
      }),
    )
    await recordConsent('coach-ai-v1')
    expect(received).toEqual({ version: 'coach-ai-v1' })
  })

  it('remonte une version de divulgation obsolète (400)', async () => {
    server.use(http.post(`${O}/api/v1/coach-ai/consent/`, () => errorBody('consent_version', 400)))
    await expect(recordConsent('ancien')).rejects.toMatchObject({
      code: 'consent_version',
    } satisfies Partial<ApiErrorType>)
  })
})

describe('coachAiApi — conversations', () => {
  it('liste les conversations d’un sportif (filtre ?athlete=)', async () => {
    let athleteParam: string | null = null
    server.use(
      http.get(`${O}/api/v1/coach-ai/conversations/`, ({ request }) => {
        athleteParam = new URL(request.url).searchParams.get('athlete')
        return HttpResponse.json([
          {
            id: CONVERSATION_ID,
            title: 'Volume musculaire',
            athlete: ATHLETE_ID,
            created_at: '2026-12-12T22:13:26Z',
            updated_at: '2026-12-12T22:13:37Z',
          },
        ])
      }),
    )
    const conversations = await listConversations(ATHLETE_ID)
    expect(athleteParam).toBe(ATHLETE_ID)
    expect(conversations[0].title).toBe('Volume musculaire')
  })

  it('récupère le détail (messages) et supprime une conversation', async () => {
    server.use(
      http.get(`${O}/api/v1/coach-ai/conversations/${CONVERSATION_ID}/`, () =>
        HttpResponse.json({
          id: CONVERSATION_ID,
          title: 'Fil',
          athlete: ATHLETE_ID,
          created_at: '2026-12-12T22:13:26Z',
          updated_at: '2026-12-12T22:13:37Z',
          messages: [],
        }),
      ),
      http.delete(
        `${O}/api/v1/coach-ai/conversations/${CONVERSATION_ID}/`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    )
    const detail = await getConversation(CONVERSATION_ID)
    expect(detail.messages).toEqual([])
    await deleteConversation(CONVERSATION_ID)
  })
})

describe('coachAiApi — mise en file et polling', () => {
  it('POST ask/ répond 202 avec travail + conversation', async () => {
    let body: unknown
    server.use(
      http.post(`${O}/api/v1/coach-ai/ask/`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json(
          { job: { ...JOB, state: 'queued' }, conversation_id: CONVERSATION_ID },
          { status: 202 },
        )
      }),
    )
    const enqueued = await ask({ athlete: ATHLETE_ID, text: 'Mon volume ?', lang: 'fr' })
    expect(body).toMatchObject({ athlete: ATHLETE_ID, text: 'Mon volume ?', lang: 'fr' })
    expect(enqueued.job.id).toBe(JOB_ID)
    expect(enqueued.conversation_id).toBe(CONVERSATION_ID)
  })

  it('POST debrief/ transporte session_id optionnel', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.post(`${O}/api/v1/coach-ai/debrief/`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          { job: { ...JOB, kind: 'debrief' }, conversation_id: CONVERSATION_ID },
          { status: 202 },
        )
      }),
    )
    await debrief({ athlete: ATHLETE_ID, session_id: null, lang: 'fr' })
    expect(body.session_id).toBeNull()
  })

  it('POST plan/ transporte intake OU refine (jamais les deux)', async () => {
    let refineBody: Record<string, unknown> = {}
    server.use(
      http.post(`${O}/api/v1/coach-ai/plan/`, async ({ request }) => {
        refineBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          { job: { ...JOB, kind: 'plan' }, conversation_id: CONVERSATION_ID },
          { status: 202 },
        )
      }),
    )
    await plan({
      athlete: ATHLETE_ID,
      refine: { proposal_id: PROPOSAL_ID, text: 'Moins de volume' },
      lang: 'fr',
    })
    expect(refineBody.refine).toEqual({ proposal_id: PROPOSAL_ID, text: 'Moins de volume' })
    expect(refineBody.intake).toBeUndefined()
  })

  it('POST review/ transporte la note optionnelle', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.post(`${O}/api/v1/coach-ai/review/`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          { job: { ...JOB, kind: 'review' }, conversation_id: CONVERSATION_ID },
          { status: 202 },
        )
      }),
    )
    await review({ athlete: ATHLETE_ID, note: 'Moins de squats', lang: 'fr' })
    expect(body.note).toBe('Moins de squats')
  })

  it('poll un travail jusqu’au résultat', async () => {
    server.use(http.get(`${O}/api/v1/coach-ai/jobs/${JOB_ID}/`, () => HttpResponse.json(JOB)))
    const job = await getJob(JOB_ID)
    expect(job.state).toBe('succeeded')
    expect(job.result).toMatchObject({ answer: 'Volume hebdomadaire : 240 min.' })
  })

  it('traduit le quota atteint (429 cap_reached)', async () => {
    server.use(http.post(`${O}/api/v1/coach-ai/ask/`, () => errorBody('cap_reached', 429)))
    await expect(ask({ athlete: ATHLETE_ID, text: 'Encore ?', lang: 'fr' })).rejects.toMatchObject({
      code: 'cap_reached',
      status: 429,
    } satisfies Partial<ApiErrorType>)
  })

  it('traduit le travail occupé (409 busy)', async () => {
    server.use(http.post(`${O}/api/v1/coach-ai/ask/`, () => errorBody('busy', 409)))
    await expect(ask({ athlete: ATHLETE_ID, text: 'Encore ?', lang: 'fr' })).rejects.toMatchObject({
      code: 'busy',
    } satisfies Partial<ApiErrorType>)
  })

  it('traduit le consentement manquant (403 consent_required)', async () => {
    server.use(http.post(`${O}/api/v1/coach-ai/ask/`, () => errorBody('consent_required', 403)))
    await expect(ask({ athlete: ATHLETE_ID, text: 'Encore ?', lang: 'fr' })).rejects.toMatchObject({
      code: 'consent_required',
    } satisfies Partial<ApiErrorType>)
  })
})

describe('coachAiApi — propositions', () => {
  const PROPOSAL = {
    id: PROPOSAL_ID,
    kind: 'plan',
    status: 'pending',
    payload: { name: 'Programme test', summary: 'Résumé', routines: [] },
    applied_at: null,
    undone_at: null,
    expires_at: '2026-12-26T22:13:37Z',
    created_at: '2026-12-12T22:13:37Z',
  }

  it('récupère le détail d’une proposition', async () => {
    server.use(
      http.get(`${O}/api/v1/coach-ai/proposals/${PROPOSAL_ID}/`, () => HttpResponse.json(PROPOSAL)),
    )
    const proposal = await getProposal(PROPOSAL_ID)
    expect(proposal.status).toBe('pending')
  })

  it('applique puis annule une proposition (statut accepté)', async () => {
    let status = 'pending'
    server.use(
      http.post(`${O}/api/v1/coach-ai/proposals/${PROPOSAL_ID}/apply/`, () => {
        status = 'accepted'
        return HttpResponse.json({ ...PROPOSAL, status, applied_at: '2026-12-12T23:00:00Z' })
      }),
      http.post(`${O}/api/v1/coach-ai/proposals/${PROPOSAL_ID}/undo/`, () => {
        status = 'pending'
        return HttpResponse.json({
          ...PROPOSAL,
          status,
          applied_at: null,
          undone_at: '2026-12-12T23:05:00Z',
        })
      }),
    )
    const applied = await applyProposal(PROPOSAL_ID)
    expect(applied.status).toBe('accepted')
    const undone = await undoProposal(PROPOSAL_ID)
    expect(undone.status).toBe('pending')
    expect(undone.undone_at).toBe('2026-12-12T23:05:00Z')
    expect(status).toBe('pending')
  })

  it('écarte une proposition en attente', async () => {
    server.use(
      http.post(`${O}/api/v1/coach-ai/proposals/${PROPOSAL_ID}/dismiss/`, () =>
        HttpResponse.json({ ...PROPOSAL, status: 'dismissed' }),
      ),
    )
    const dismissed = await dismissProposal(PROPOSAL_ID)
    expect(dismissed.status).toBe('dismissed')
  })

  it('remonte une proposition périmée (409 stale)', async () => {
    server.use(
      http.post(`${O}/api/v1/coach-ai/proposals/${PROPOSAL_ID}/apply/`, () =>
        errorBody('stale', 409),
      ),
    )
    await expect(applyProposal(PROPOSAL_ID)).rejects.toMatchObject({
      code: 'stale',
    } satisfies Partial<ApiErrorType>)
  })
})
