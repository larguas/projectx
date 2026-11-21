import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/StatusBadge'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { formatRunDate } from '../format'
import type { AnalysisRun } from '../types'

interface RunSelectorProps {
  /** Historique des runs de la séance (ordre backend). */
  runs: AnalysisRun[]
  /** Id du run sélectionné (`null` = aucun, le trigger reste vide). */
  selectedId: string | null
  onSelect: (id: string) => void
}

/**
 * Sélecteur d'analyse (F11) : id court + date de création, statut,
 * déclenchement et badge « épinglée ». L'ordre affiché est celui du backend.
 */
export function RunSelector({ runs, selectedId, onSelect }: RunSelectorProps) {
  const { t, i18n } = useTranslation()

  return (
    <Select value={selectedId ?? undefined} onValueChange={onSelect}>
      <SelectTrigger
        data-testid="analytics-run-selector"
        aria-label={t('analytics.runSelector.ariaLabel')}
        className="w-full sm:w-80"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {runs.map((run) => (
          <RunItem key={run.id} run={run} locale={i18n.language} />
        ))}
      </SelectContent>
    </Select>
  )
}

function RunItem({ run, locale }: { run: AnalysisRun; locale: string }) {
  const { t } = useTranslation()

  const trigger =
    run.triggered_by === 'auto'
      ? t('analytics.runSelector.triggerAuto')
      : run.triggered_by === 'user'
        ? t('analytics.runSelector.triggerUser')
        : null

  return (
    <SelectItem value={run.id} className="py-2">
      <span className="flex w-full items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <span className="font-mono text-xs">{run.id.slice(0, 8)}</span>
          <span className="truncate text-xs text-muted-foreground">
            {formatRunDate(run.created_at, locale)}
            {trigger ? ` · ${trigger}` : ''}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {run.is_pinned === true ? (
            <Badge variant="secondary">{t('analytics.runSelector.pinned')}</Badge>
          ) : null}
          <StatusBadge kind="analysis" status={run.status ?? 'pending'} />
        </span>
      </span>
    </SelectItem>
  )
}
