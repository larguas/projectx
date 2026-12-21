import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, AlertTriangle, FilterX, Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys, type SessionListFilters } from '@/api/queryKeys'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { StatusBadge } from '@/components/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import { formatDateTime, formatDuration } from './format'
import { SessionCreateDialog } from './SessionCreateDialog'
import {
  listSessions,
  type SessionListRow,
  type SessionSortField,
  type SessionSortOrder,
  type SessionStatus,
  type SessionType,
} from './sessionApi'
import { useSessionFilterOptions } from './useSessionFilterOptions'

const ALL = 'all'

/** Valeurs acceptées (validation des paramètres de l'URL avant requête). */
const STATUSES: readonly SessionStatus[] = [
  'created',
  'recording',
  'completed',
  'cancelled',
  'failed',
]
const TYPES: readonly SessionType[] = ['training', 'calibration', 'test']

/** Champs de tri autorisés par le backend (validation des paramètres de l'URL). */
const SORT_FIELDS: readonly SessionSortField[] = [
  'created_at',
  'ended_at',
  'session_type',
  'source',
  'started_at',
  'status',
]
const SORT_ORDERS: readonly SessionSortOrder[] = ['asc', 'desc']

/**
 * Séances (F10) : liste filtrable des séances visibles, filtres et tri serveur
 * synchronisés avec l'URL (partageable), pagination du backend. Un `400
 * invalid_sort` (ex. URL partagée obsolète) retire silencieusement les
 * paramètres de tri et recharge la liste sans tri — jamais d'erreur affichée.
 */
export function SessionsPanel() {
  const { t, i18n } = useTranslation()
  const isDesktop = useMediaQuery('(min-width: 640px)')

  // Formulaire « Nouvelle séance » (planification web).
  const [createOpen, setCreateOpen] = useState(false)

  // Filtres + pagination synchronisés avec l'URL (`?athlete=…&status=…&page=…`).
  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)

  const setParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams)
    if (value === null || value === '') params.delete(key)
    else params.set(key, value)
    // Tout changement de filtre ramène à la première page.
    if (key !== 'page') params.delete('page')
    setSearchParams(params)
  }

  const rawStatus = searchParams.get('status')
  const rawType = searchParams.get('type')
  const rawSortBy = searchParams.get('sort')
  const rawOrder = searchParams.get('order')
  const filters: SessionListFilters = {
    athlete: searchParams.get('athlete') ?? undefined,
    status: STATUSES.includes(rawStatus as SessionStatus)
      ? (rawStatus as SessionStatus)
      : undefined,
    session_type: TYPES.includes(rawType as SessionType) ? (rawType as SessionType) : undefined,
    exercise: searchParams.get('exercise') ?? undefined,
    device: searchParams.get('device') ?? undefined,
    created_at_from: searchParams.get('from') ?? undefined,
    created_at_to: searchParams.get('to') ?? undefined,
    setup_declared: searchParams.get('setup_declared') === 'false' ? false : undefined,
    sort_by: SORT_FIELDS.includes(rawSortBy as SessionSortField)
      ? (rawSortBy as SessionSortField)
      : undefined,
    order: SORT_ORDERS.includes(rawOrder as SessionSortOrder)
      ? (rawOrder as SessionSortOrder)
      : undefined,
  }

  const hasActiveFilters = Object.values(filters).some((value) => value !== undefined)

  /** Retire `sort`/`order` de l'URL (option « Par défaut ») et revient à la page 1. */
  const clearSort = useCallback(() => {
    const params = new URLSearchParams(searchParams)
    params.delete('sort')
    params.delete('order')
    params.delete('page')
    setSearchParams(params)
  }, [searchParams, setSearchParams])

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: queryKeys.sessions.list(page, filters),
    queryFn: () => listSessions(page, hasActiveFilters ? filters : undefined),
  })

  // Tri refusé par le backend (URL partagée obsolète) : on retire silencieusement
  // les paramètres de tri — la nouvelle clé relance la liste sans tri.
  useEffect(() => {
    if (error instanceof ApiError && error.status === 400 && error.code === 'invalid_sort') {
      clearSort()
    }
  }, [error, clearSort])

  // Pendant la récupération `invalid_sort`, l'état d'erreur n'est pas affiché.
  const isInvalidSortError =
    error instanceof ApiError && error.status === 400 && error.code === 'invalid_sort'

  const sessions = data?.results ?? []

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('sessions.eyebrow')}
        title={t('sessions.title')}
        description={t('sessions.description')}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('sessions.create.button')}
          </Button>
        }
      />

      <SessionFilters
        searchParams={searchParams}
        setParam={setParam}
        clearSort={clearSort}
        hasActiveFilters={hasActiveFilters}
        onReset={() => setSearchParams(new URLSearchParams())}
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          <p
            className="text-sm text-muted-foreground"
            aria-live="polite"
            data-testid="sessions-count"
          >
            {t('sessions.count', { count: data?.count ?? 0, n: data?.count ?? 0 })}
          </p>

          {isError && !isInvalidSortError ? (
            <ErrorState onRetry={() => void refetch()} />
          ) : isPending || isInvalidSortError ? (
            <div className="space-y-3" aria-busy data-testid="sessions-loading">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-4">
                  <Skeleton className="h-5 w-1/4" />
                  <Skeleton className="h-5 w-1/5" />
                  <Skeleton className="hidden h-5 w-1/6 sm:block" />
                  <Skeleton className="ml-auto h-5 w-1/4" />
                </div>
              ))}
            </div>
          ) : sessions.length === 0 ? (
            hasActiveFilters ? (
              <EmptyState
                icon={FilterX}
                title={t('sessions.emptyFilteredTitle')}
                message={t('sessions.emptyFilteredMessage')}
                actionLabel={t('sessions.emptyFilteredAction')}
                onAction={() => setSearchParams(new URLSearchParams())}
              />
            ) : (
              <EmptyState
                icon={Activity}
                title={t('sessions.emptyTitle')}
                message={t('sessions.emptyMessage')}
              />
            )
          ) : (
            <>
              {isDesktop ? (
                <SessionTable sessions={sessions} t={t} locale={i18n.resolvedLanguage ?? 'fr'} />
              ) : (
                <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                  {sessions.map((session) => (
                    <MobileSessionCard
                      key={session.id}
                      session={session}
                      t={t}
                      locale={i18n.resolvedLanguage ?? 'fr'}
                    />
                  ))}
                </ul>
              )}

              <div className="flex items-center justify-between">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!data?.previous}
                  onClick={() => setParam('page', String(page - 1))}
                >
                  {t('dataTable.previous')}
                </Button>
                <span className="text-sm text-muted-foreground" aria-live="polite">
                  {t('sessions.pageInfo', { page })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!data?.next}
                  onClick={() => setParam('page', String(page + 1))}
                >
                  {t('dataTable.next')}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <SessionCreateDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  )
}

type TFunction = ReturnType<typeof useTranslation>['t']

interface SessionFiltersProps {
  searchParams: URLSearchParams
  setParam: (key: string, value: string | null) => void
  /** Option « Par défaut » du tri : retire `sort` ET `order` de l'URL. */
  clearSort: () => void
  hasActiveFilters: boolean
  onReset: () => void
}

/** Barre de filtres et de tri : chaque contrôle lit/écrit directement l'URL. */
function SessionFilters({
  searchParams,
  setParam,
  clearSort,
  hasActiveFilters,
  onReset,
}: SessionFiltersProps) {
  const { t } = useTranslation()
  const { athletes, exercises, devices } = useSessionFilterOptions()

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FilterSelect
            id="session-filter-athlete"
            label={t('sessions.filters.athlete')}
            value={searchParams.get('athlete') ?? ALL}
            onValueChange={(value) => setParam('athlete', value === ALL ? null : value)}
          >
            {athletes.data?.map((athlete) => (
              <SelectItem key={athlete.id} value={athlete.id}>
                {athleteDisplayName(athlete)}
              </SelectItem>
            ))}
          </FilterSelect>

          <FilterSelect
            id="session-filter-status"
            label={t('sessions.filters.status')}
            value={searchParams.get('status') ?? ALL}
            onValueChange={(value) => setParam('status', value === ALL ? null : value)}
          >
            {STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {t(`common.sessionStatus.${status}`)}
              </SelectItem>
            ))}
          </FilterSelect>

          <FilterSelect
            id="session-filter-type"
            label={t('sessions.filters.type')}
            value={searchParams.get('type') ?? ALL}
            onValueChange={(value) => setParam('type', value === ALL ? null : value)}
          >
            {TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {t(`sessions.types.${type}`)}
              </SelectItem>
            ))}
          </FilterSelect>

          <FilterSelect
            id="session-filter-exercise"
            label={t('sessions.filters.exercise')}
            value={searchParams.get('exercise') ?? ALL}
            onValueChange={(value) => setParam('exercise', value === ALL ? null : value)}
          >
            {exercises.data?.results.map((exercise) => (
              <SelectItem key={exercise.id} value={exercise.id}>
                {exercise.name}
              </SelectItem>
            ))}
          </FilterSelect>

          <FilterSelect
            id="session-filter-device"
            label={t('sessions.filters.device')}
            value={searchParams.get('device') ?? ALL}
            onValueChange={(value) => setParam('device', value === ALL ? null : value)}
          >
            {devices.data?.results.map((device) => (
              <SelectItem key={device.id} value={device.id}>
                {device.name || device.serial_number}
              </SelectItem>
            ))}
          </FilterSelect>

          <div className="space-y-1.5">
            <label htmlFor="session-filter-from" className="text-sm font-medium">
              {t('sessions.filters.from')}
            </label>
            <Input
              id="session-filter-from"
              type="date"
              value={searchParams.get('from') ?? ''}
              onChange={(event) => setParam('from', event.target.value || null)}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="session-filter-to" className="text-sm font-medium">
              {t('sessions.filters.to')}
            </label>
            <Input
              id="session-filter-to"
              type="date"
              value={searchParams.get('to') ?? ''}
              onChange={(event) => setParam('to', event.target.value || null)}
            />
          </div>

          <div className="flex items-end pb-1">
            <label
              htmlFor="session-filter-undeclared"
              className="flex cursor-pointer items-center gap-2 text-sm font-medium"
            >
              <Checkbox
                id="session-filter-undeclared"
                checked={searchParams.get('setup_declared') === 'false'}
                onCheckedChange={(checked) => setParam('setup_declared', checked ? 'false' : null)}
              />
              {t('sessions.filters.undeclared')}
            </label>
          </div>

          <FilterSelect
            id="session-sort-by"
            label={t('sessions.sort.by')}
            allLabel={t('sessions.sort.default')}
            value={searchParams.get('sort') ?? ALL}
            onValueChange={(value) => (value === ALL ? clearSort() : setParam('sort', value))}
          >
            {SORT_FIELDS.map((field) => (
              <SelectItem key={field} value={field}>
                {t(`sessions.sort.fields.${field}`)}
              </SelectItem>
            ))}
          </FilterSelect>

          <FilterSelect
            id="session-sort-order"
            label={t('sessions.sort.order')}
            allLabel={t('sessions.sort.default')}
            value={searchParams.get('order') ?? ALL}
            onValueChange={(value) => setParam('order', value === ALL ? null : value)}
          >
            {SORT_ORDERS.map((order) => (
              <SelectItem key={order} value={order}>
                {t(`sessions.sort.${order}`)}
              </SelectItem>
            ))}
          </FilterSelect>
        </div>

        {hasActiveFilters ? (
          <Button variant="ghost" size="sm" onClick={onReset}>
            <FilterX className="size-4" aria-hidden />
            {t('sessions.filters.reset')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}

interface FilterSelectProps {
  id: string
  label: string
  value: string
  onValueChange: (value: string) => void
  /** Libellé de l'option « aucune valeur » (défaut : « Tous »). */
  allLabel?: string
  children: React.ReactNode
}

/** Sélecteur de filtre avec option « aucune valeur » commune (« Tous » par défaut). */
function FilterSelect({ id, label, value, onValueChange, allLabel, children }: FilterSelectProps) {
  const { t } = useTranslation()

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Select value={value} onValueChange={onValueChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{allLabel ?? t('sessions.filterAll')}</SelectItem>
          {children}
        </SelectContent>
      </Select>
    </div>
  )
}

/** Tableau desktop : date (lien vers le détail), sportif, exercice/plan, type, statut, durée, placement. */
function SessionTable({
  sessions,
  t,
  locale,
}: {
  sessions: SessionListRow[]
  t: TFunction
  locale: string
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" data-testid="sessions-table">
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-medium">
              {t('sessions.columns.date')}
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              {t('sessions.columns.athlete')}
            </th>
            <th scope="col" className="hidden py-2 pr-4 font-medium md:table-cell">
              {t('sessions.columns.exercise')}
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              {t('sessions.columns.type')}
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              {t('sessions.columns.status')}
            </th>
            <th scope="col" className="hidden py-2 pr-4 font-medium md:table-cell">
              {t('sessions.columns.duration')}
            </th>
            <th scope="col" className="py-2 font-medium">
              {t('sessions.columns.setup')}
            </th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((session) => (
            <tr key={session.id} className="border-b border-border/60 last:border-0">
              <td className="py-3 pr-4">
                <Link
                  to={`/app/sessions/${session.id}`}
                  className="font-medium underline-offset-4 hover:underline focus-visible:outline-2"
                >
                  {formatDateTime(session.created_at, locale)}
                </Link>
              </td>
              <td className="py-3 pr-4 text-muted-foreground">
                {athleteDisplayName(session.athlete)}
              </td>
              <td className="hidden py-3 pr-4 text-muted-foreground md:table-cell">
                {session.exercise?.name ?? session.workout?.name ?? '—'}
              </td>
              <td className="py-3 pr-4 text-muted-foreground">
                {t(`sessions.types.${session.session_type}`)}
              </td>
              <td className="py-3 pr-4">
                <StatusBadge kind="session" status={session.status} />
              </td>
              <td className="hidden py-3 pr-4 text-muted-foreground md:table-cell">
                {formatDuration(session.started_at, session.ended_at, t)}
              </td>
              <td className="py-3">
                <SetupCell session={session} t={t} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Carte mobile : mêmes informations, lien vers le détail sur toute la carte. */
function MobileSessionCard({
  session,
  t,
  locale,
}: {
  session: SessionListRow
  t: TFunction
  locale: string
}) {
  return (
    <li className="p-4">
      <Link to={`/app/sessions/${session.id}`} className="block rounded-lg focus-visible:outline-2">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-sm font-medium">
            {formatDateTime(session.created_at, locale)}
          </p>
          <StatusBadge kind="session" status={session.status} className="shrink-0" />
        </div>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t('sessions.columns.athlete')}</dt>
          <dd>{athleteDisplayName(session.athlete)}</dd>
          <dt className="text-muted-foreground">{t('sessions.columns.type')}</dt>
          <dd>{t(`sessions.types.${session.session_type}`)}</dd>
          {session.exercise || session.workout ? (
            <>
              <dt className="text-muted-foreground">{t('sessions.columns.exercise')}</dt>
              <dd>{session.exercise?.name ?? session.workout?.name}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">{t('sessions.columns.duration')}</dt>
          <dd>{formatDuration(session.started_at, session.ended_at, t)}</dd>
        </dl>
        <div className="mt-2">
          <SetupCell session={session} t={t} />
        </div>
      </Link>
    </li>
  )
}

/** Placement déclaré (nom + version) ou badge « Non déclaré » (avertissement). */
function SetupCell({ session, t }: { session: SessionListRow; t: TFunction }) {
  if (!session.setup_declared || !session.setup) {
    return (
      <Badge variant="warning">
        <AlertTriangle className="size-3" aria-hidden />
        {t('sessions.setupNotDeclared')}
      </Badge>
    )
  }

  return (
    <span className="text-muted-foreground">
      {session.setup.name} · {t('sessions.version', { version: session.setup.version })}
    </span>
  )
}
