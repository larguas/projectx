import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { History, Link2 } from 'lucide-react'
import { Link } from 'react-router'
import type { LegacyColumnDef } from '@tanstack/react-table/legacy'

import { queryKeys } from '@/api/queryKeys'
import { DataTable } from '@/components/ui/data-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ErrorState'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAuth } from '@/features/authentication/useAuth'

import { listAuditEvents, type PrivacyAuditEvent } from './privacyApi'

/** Taille de page explicite, commune au requête et à la pagination affichée. */
const PAGE_SIZE = 20

/** Filtres courants du journal — `actor` « all » = aucun filtre acteur. */
interface AuditFilters {
  actor: 'all' | 'me'
  action: string
  from: string
  to: string
}

const EMPTY_FILTERS: AuditFilters = { actor: 'all', action: '', from: '', to: '' }

/** Libellé d'acteur : nom, repli e-mail, puis « (vous) » pour l'utilisateur courant. */
function actorLabel(
  event: PrivacyAuditEvent,
  currentUserId: string | null,
  t: (key: string) => string,
): string {
  const name = `${event.actor.first_name} ${event.actor.last_name}`.trim()
  const base = name || event.actor.email
  if (currentUserId && event.actor.id === currentUserId) {
    return `${base} · ${t('privacy.history.you')}`
  }
  return base
}

/** Date relative localisée (« il y a 5 min ») avec la date absolue en `title`/`aria-label`. */
function relativeDate(value: string, locale: string): { label: string; absolute: string } {
  let date: Date
  try {
    date = new Date(value)
    if (Number.isNaN(date.getTime())) throw new Error('invalid')
  } catch {
    return { label: value, absolute: value }
  }
  const absolute = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000)
  const absSec = Math.abs(diffSec)
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'always' })
  let label: string
  if (absSec < 60) label = rel.format(-Math.round(diffSec), 'second')
  else if (absSec < 3600) label = rel.format(-Math.round(diffSec / 60), 'minute')
  else if (absSec < 86400) label = rel.format(-Math.round(diffSec / 3600), 'hour')
  else label = rel.format(-Math.round(diffSec / 86400), 'day')
  return { label, absolute }
}

/**
 * « Historique d’accès » (F20) : journal des accès aux données du compte
 * courant — filtres (acteur, action, période), pagination serveur, table
 * desktop / cartes mobile. Ne révèle jamais `metadata` (rédigé côté backend)
 * ni `user_agent` ; l’email de l’acteur s’affiche uniquement pour l’humain qui
 * a accédé aux données (le propriétaire en a le droit).
 */
export function AccessHistoryPanel() {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS)

  const queryFilters = useMemo(() => {
    const params: {
      actor?: string
      action?: string
      from?: string
      to?: string
      page_size: number
    } = {
      page_size: PAGE_SIZE,
    }
    if (filters.actor === 'me') params.actor = 'me'
    if (filters.action) params.action = filters.action
    if (filters.from) params.from = filters.from
    if (filters.to) params.to = filters.to
    return params
  }, [filters])

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.privacy.audit.list({ page, ...queryFilters }),
    queryFn: () => listAuditEvents(page, queryFilters),
  })

  // Actions distinctes de la page courante (pour le sélecteur de filtre).
  const actionOptions = useMemo(() => {
    const actions = new Set<string>()
    for (const event of data?.results ?? []) actions.add(event.action)
    return [...actions].sort()
  }, [data])

  const hasFilters =
    filters.actor !== 'all' || filters.action !== '' || filters.from !== '' || filters.to !== ''

  const setFilter = (patch: Partial<AuditFilters>) => {
    setFilters((current) => ({ ...current, ...patch }))
    setPage(1)
  }

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS)
    setPage(1)
  }

  const locale = i18n.resolvedLanguage ?? 'fr'

  const columns = useMemo<LegacyColumnDef<PrivacyAuditEvent, unknown>[]>(
    () => [
      {
        id: 'action',
        header: t('privacy.history.columns.action'),
        cell: ({ row }) => (
          <Badge variant="secondary" className="font-mono text-xs">
            {row.original.action}
          </Badge>
        ),
      },
      {
        id: 'actor',
        header: t('privacy.history.columns.actor'),
        cell: ({ row }) => (
          <span className="text-sm">{actorLabel(row.original, user?.id ?? null, t)}</span>
        ),
      },
      {
        id: 'target',
        header: t('privacy.history.columns.target'),
        cell: ({ row }) => (
          <span className="text-sm">
            {row.original.target_type}
            {row.original.target_id ? (
              <span className="ml-1 font-mono text-xs text-muted-foreground">
                {row.original.target_id.slice(0, 8)}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        id: 'ip',
        header: t('privacy.history.columns.ip'),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">{row.original.ip ?? '—'}</span>
        ),
      },
      {
        id: 'when',
        header: t('privacy.history.columns.when'),
        cell: ({ row }) => {
          const { label, absolute } = relativeDate(row.original.created_at, locale)
          return (
            <time dateTime={row.original.created_at} title={absolute} aria-label={absolute}>
              {label}
            </time>
          )
        },
      },
    ],
    [t, locale, user?.id],
  )

  const totalCount = data?.count ?? 0

  return (
    <div className="space-y-6">
      {/* Les filtres restent visibles au-dessus de la table. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="privacy-history-actor">{t('privacy.history.filters.actor')}</Label>
          <Select
            value={filters.actor}
            onValueChange={(value) => setFilter({ actor: value as 'all' | 'me' })}
          >
            <SelectTrigger
              id="privacy-history-actor"
              aria-label={t('privacy.history.filters.actor')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('privacy.history.filters.actorAny')}</SelectItem>
              <SelectItem value="me">{t('privacy.history.filters.actorMe')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="privacy-history-action">{t('privacy.history.filters.action')}</Label>
          <Select
            value={filters.action || 'all'}
            onValueChange={(value) => setFilter({ action: value === 'all' ? '' : value })}
          >
            <SelectTrigger
              id="privacy-history-action"
              aria-label={t('privacy.history.filters.action')}
            >
              <SelectValue placeholder={t('privacy.history.filters.actionAny')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('privacy.history.filters.actionAny')}</SelectItem>
              {actionOptions.map((action) => (
                <SelectItem key={action} value={action}>
                  {action}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="privacy-history-from">{t('privacy.history.filters.from')}</Label>
          <Input
            id="privacy-history-from"
            type="date"
            value={filters.from}
            onChange={(event) => setFilter({ from: event.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="privacy-history-to">{t('privacy.history.filters.to')}</Label>
          <Input
            id="privacy-history-to"
            type="date"
            value={filters.to}
            onChange={(event) => setFilter({ to: event.target.value })}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          {t('privacy.history.totalCount', { count: totalCount })}
        </p>
        {hasFilters ? (
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            {t('privacy.history.filters.reset')}
          </Button>
        ) : null}
      </div>

      {isError ? (
        <ErrorState
          title={t('privacy.states.errorTitle')}
          message={t('privacy.states.errorMessage')}
          onRetry={() => void refetch()}
        />
      ) : isPending ? (
        <div aria-busy data-testid="history-loading" className="space-y-3">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      ) : (data?.results ?? []).length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border bg-card/50 px-6 py-12 text-center">
          <History aria-hidden className="size-8 text-muted-foreground/60" />
          <p className="text-sm font-medium">{t('privacy.history.emptyTitle')}</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            {t('privacy.history.emptyMessage')}
          </p>
          <Button asChild variant="secondary" size="sm">
            <Link to="/app/privacy">
              <Link2 aria-hidden className="size-4" />
              {t('privacy.history.emptyAction')}
            </Link>
          </Button>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={data?.results ?? []}
          totalCount={totalCount}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          getRowId={(event) => event.id}
        />
      )}
    </div>
  )
}
