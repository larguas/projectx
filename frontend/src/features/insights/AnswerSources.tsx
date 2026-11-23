import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'

/**
 * Sources des données d'une réponse de l'assistant (F15) : identifiants stables
 * renvoyés par le backend (`session`, `insights`, `progress`, `balance`,
 * `muscles`, `fatigue`). Repli neutre pour un identifiant inconnu.
 */
export function AnswerSources({ sources }: { sources: readonly string[] }) {
  const { t } = useTranslation()

  if (sources.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {t('insights.assistant.sourcesTitle')}
      </span>
      {sources.map((source) => (
        <Badge key={source} variant="outline" className="text-xs">
          {t(`insights.assistant.source.${source}`, {
            source,
            defaultValue: t('insights.assistant.source.unknown', { source }),
          })}
        </Badge>
      ))}
    </div>
  )
}
