/**
 * F13 — « À examiner » : séances échouées ou avec avertissements backend.
 * La section n'apparaît que s'il y a quelque chose à signaler (sinon le
 * tableau de bord reste silencieux) ; les motifs sont ceux du backend,
 * affichés tels quels.
 */

import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { StatusBadge } from '@/components/StatusBadge'
import { Card, CardContent } from '@/components/ui/card'
import type { AthleteSummary } from '@/features/athletes/athleteApi'
import type { SessionListRow } from '@/features/sessions/sessionApi'
import { formatDateTime } from '@/features/sessions/format'

/** Bloc `sessions` de la synthèse (la liste `attention` est fournie par le backend). */
type SummarySessions = AthleteSummary['sessions']

interface AttentionListProps {
  sessions: SummarySessions | undefined
}

/** Ligne « à examiner » : statut, nom, motif (statut échoué / avertissements). */
function AttentionRow({ session, locale }: { session: SessionListRow; locale: string }) {
  const { t } = useTranslation()
  const name = session.exercise?.name ?? t(`sessions.types.${session.session_type}`)
  const reason =
    session.status === 'failed'
      ? t('appDashboard.attention.failedReason')
      : t('appDashboard.attention.warningsCount', { count: session.warnings.length })

  return (
    <li>
      <Link
        to={`/app/sessions/${session.id}`}
        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <StatusBadge kind="session" status={session.status} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
        <span className="text-sm text-muted-foreground">{reason}</span>
        <span className="text-sm tabular-nums text-muted-foreground">
          {formatDateTime(session.created_at, locale)}
        </span>
      </Link>
    </li>
  )
}

/** Séances à examiner (échec ou avertissements), plus récentes d'abord. */
export function AttentionList({ sessions }: AttentionListProps) {
  const { t, i18n } = useTranslation()
  const attention = sessions?.attention ?? []

  if (attention.length === 0) return null

  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex items-center gap-2 px-4 pt-4 sm:px-6">
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0 text-warning" />
          <h2 className="text-subheading font-semibold tracking-tight">
            {t('appDashboard.attention.title')}
          </h2>
        </div>
        <ul className="flex flex-col gap-1 p-2 sm:p-3">
          {attention.map((session) => (
            <AttentionRow key={session.id} session={session} locale={i18n.language} />
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
