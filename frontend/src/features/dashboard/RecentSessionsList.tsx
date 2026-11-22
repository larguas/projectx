/**
 * F13 — Dernières séances du tableau de bord : liste compacte (5 lignes) avec
 * statut, accès direct au détail et état vide soigné.
 */

import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { StatusBadge } from '@/components/StatusBadge'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { SessionListRow } from '@/features/sessions/sessionApi'
import { formatDateTime } from '@/features/sessions/format'

/** Nombre de lignes affichées dans la liste compacte. */
const RECENT_LIMIT = 5

interface RecentSessionsListProps {
  isPending: boolean
  isError: boolean
  sessions: readonly SessionListRow[] | undefined
  onRetry: () => void
  /** Action de l'état vide (« Créer une séance »). */
  onCreateSession?: () => void
}

/** Ligne compacte : statut, nom (exercice ou type), date — lien vers le détail. */
function RecentSessionRow({ session, locale }: { session: SessionListRow; locale: string }) {
  const { t } = useTranslation()
  const name = session.exercise?.name ?? t(`sessions.types.${session.session_type}`)

  return (
    <li>
      <Link
        to={`/app/sessions/${session.id}`}
        className="flex items-center gap-3 rounded-md px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <StatusBadge kind="session" status={session.status} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
          {formatDateTime(session.created_at, locale)}
        </span>
      </Link>
    </li>
  )
}

/** Liste des dernières séances (plus récentes d'abord — tri fait côté backend). */
export function RecentSessionsList({
  isPending,
  isError,
  sessions,
  onRetry,
  onCreateSession,
}: RecentSessionsListProps) {
  const { t, i18n } = useTranslation()

  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex items-center justify-between px-4 pt-4 sm:px-6">
          <h2 className="text-subheading font-semibold tracking-tight">
            {t('appDashboard.recent.title')}
          </h2>
          {/* `text-link` (et non `text-primary`) : AA en texte sur fonds sombres. */}
          <Link to="/app/sessions" className="text-sm font-medium text-link hover:underline">
            {t('appDashboard.recent.viewAll')}
          </Link>
        </div>

        {isPending ? (
          <ul className="flex flex-col gap-1 p-4 sm:p-6 sm:pt-3" aria-hidden="true">
            {Array.from({ length: 3 }, (_, index) => (
              <li key={index} className="px-3 py-2.5">
                <Skeleton className="h-4 w-full" />
              </li>
            ))}
          </ul>
        ) : isError ? (
          <div className="p-4 sm:p-6">
            <ErrorState onRetry={onRetry} />
          </div>
        ) : sessions === undefined || sessions.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              title={t('appDashboard.recent.emptyTitle')}
              message={t('appDashboard.recent.emptyMessage')}
              actionLabel={onCreateSession ? t('appDashboard.recent.emptyAction') : undefined}
              onAction={onCreateSession}
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-1 p-2 sm:p-3">
            {sessions.slice(0, RECENT_LIMIT).map((session) => (
              <RecentSessionRow key={session.id} session={session} locale={i18n.language} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
