import createClient from 'openapi-fetch'
import { api, resolveBaseUrl } from '@/api/client'
import { env } from '@/lib/env'
import type { components } from '@/api/schema'

type HealthResponse = components['schemas']['HealthResponse']
type User = components['schemas']['User']

/**
 * Endpoints sondés par la page d'état de dev, avec la feature backend qui les fournit.
 * Les chemins du contrat généré sont sonnés via le client typé (`api`) ;
 * `protocol` et le document OpenAPI ne sont pas (encore) dans le contrat :
 * ils passent par le client de sondage dédié, ci-dessous.
 */
export const ENDPOINT_PROBES = [
  { key: 'health', path: '/api/v1/health/', feature: '01' },
  { key: 'usersMe', path: '/api/v1/users/me/', feature: '02·03' },
  { key: 'athletes', path: '/api/v1/athletes/', feature: '03' },
  { key: 'coaches', path: '/api/v1/coaches/', feature: '03' },
  { key: 'accessGrants', path: '/api/v1/access-grants/', feature: '03' },
  { key: 'devices', path: '/api/v1/devices/', feature: '04' },
  { key: 'deviceModels', path: '/api/v1/device-models/', feature: '04' },
  { key: 'exercises', path: '/api/v1/exercises/', feature: '05' },
  { key: 'muscles', path: '/api/v1/muscles/', feature: '05' },
  { key: 'workouts', path: '/api/v1/workouts/', feature: '05' },
  { key: 'setups', path: '/api/v1/setups/', feature: '05b' },
  { key: 'sessions', path: '/api/v1/sessions/', feature: '06' },
] as const

export type EndpointProbeKey = (typeof ENDPOINT_PROBES)[number]['key']

/** Chemin du document OpenAPI servi par le backend (JSON forcé : YAML par défaut). */
const SCHEMA_PATH = '/api/schema/?format=json'
/** Feature 07 (ingestion) : absent tant que la feature backend n'est pas prête. */
const PROTOCOL_PATH = '/api/v1/protocol/'

export type ProbeStatus = 'present' | 'absent' | 'protected' | 'error'

export interface EndpointProbeResult {
  status: ProbeStatus
  httpStatus?: number
}

/** Rapport complet de la page d'état de dev. */
export interface DevStatusReport {
  /** État de l'API (sonde `health`) + détail des checks si présent. */
  api: EndpointProbeResult & { healthChecks?: HealthResponse['checks'] }
  /** Version du document OpenAPI servi par le backend (`info.version`), sinon null. */
  schemaVersion: string | null
  /** Protocole d'acquisition (feature 07) : état + corps JSON brut si présent. */
  protocol: EndpointProbeResult & { body?: unknown }
  /** Utilisateur connecté via le jeton fourni, sinon null. */
  user: User | null
  /** Carte de disponibilité des endpoints principaux. */
  endpoints: Record<EndpointProbeKey, EndpointProbeResult>
}

function classify(httpStatus: number): ProbeStatus {
  if (httpStatus >= 200 && httpStatus < 300) return 'present'
  if (httpStatus === 401 || httpStatus === 403) return 'protected'
  if (httpStatus === 404) return 'absent'
  // La route existe mais ne répond pas en GET : on la compte comme présente.
  if (httpStatus === 405) return 'present'
  return 'error'
}

/**
 * Forme minimale des « paths » acceptée par openapi-fetch, pour sonder des chemins
 * absents du contrat généré (diagnostic de dev uniquement). On ne décrit volontairement
 * aucune réponse : le sondage se contente de classifier le statut HTTP.
 */
type ProbePaths = {
  [path: string]: {
    // `get` volontairement requis : `PathsWithMethod` (openapi-typescript-helpers)
    // ne retient que les chemins dont la méthode est obligatoire.
    get: {
      parameters?: { query?: unknown; header?: unknown; path?: unknown; cookie?: unknown }
      responses?: Record<string | number, unknown>
    }
    put?: never
    post?: never
    delete?: never
    options?: never
    head?: never
    patch?: never
    trace?: never
  }
}

/** Client non typé réservé aux sondages hors contrat (protocol, document OpenAPI). */
function createProbeClient(baseUrl: string = resolveBaseUrl(env.apiBaseUrl)) {
  return createClient<ProbePaths>({ baseUrl })
}

async function probeContractPath(
  path: (typeof ENDPOINT_PROBES)[number]['path'],
  token: string | null,
): Promise<{ status: ProbeStatus; httpStatus: number; data?: unknown }> {
  const init = token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
  const result = await api.GET(path, init)
  return {
    status: classify(result.response.status),
    httpStatus: result.response.status,
    data: result.data,
  }
}

async function probeExtraPath(
  client: ReturnType<typeof createProbeClient>,
  path: string,
): Promise<{ status: ProbeStatus; httpStatus: number; data?: unknown }> {
  const result = await client.GET(path)
  return {
    status: classify(result.response.status),
    httpStatus: result.response.status,
    data: result.data,
  }
}

/** Sonde l'ensemble des endpoints et assemble le rapport de la page d'état. */
export async function executeProbes(
  options: { token?: string | null } = {},
): Promise<DevStatusReport> {
  const token = options.token ?? null
  const probeClient = createProbeClient()

  const [contractResults, schemaResult, protocolResult] = await Promise.all([
    Promise.all(ENDPOINT_PROBES.map((probe) => probeContractPath(probe.path, token))),
    probeExtraPath(probeClient, SCHEMA_PATH),
    probeExtraPath(probeClient, PROTOCOL_PATH),
  ])

  const endpoints = {} as Record<EndpointProbeKey, EndpointProbeResult>
  ENDPOINT_PROBES.forEach((probe, index) => {
    const result = contractResults[index]
    endpoints[probe.key] = { status: result.status, httpStatus: result.httpStatus }
  })

  const healthIndex = ENDPOINT_PROBES.findIndex((probe) => probe.key === 'health')
  const healthData = contractResults[healthIndex]?.data as HealthResponse | undefined
  const usersMeIndex = ENDPOINT_PROBES.findIndex((probe) => probe.key === 'usersMe')
  const usersMeResult = contractResults[usersMeIndex]

  return {
    api: {
      status: endpoints.health.status,
      httpStatus: endpoints.health.httpStatus,
      healthChecks:
        endpoints.health.status === 'present' && healthData?.checks ? healthData.checks : undefined,
    },
    schemaVersion:
      schemaResult.status === 'present'
        ? ((schemaResult.data as { info?: { version?: string } } | undefined)?.info?.version ??
          null)
        : null,
    protocol: {
      status: protocolResult.status,
      httpStatus: protocolResult.httpStatus,
      body: protocolResult.status === 'present' ? protocolResult.data : undefined,
    },
    user:
      usersMeResult.status === 'present'
        ? ((usersMeResult.data as User | undefined) ?? null)
        : null,
    endpoints,
  }
}
