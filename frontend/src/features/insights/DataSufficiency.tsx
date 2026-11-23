import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'

import type { Insight } from './insightsApi'

type Sufficiency = Insight['sufficiency']

/**
 * Pastille de suffisance des données (F15) : `sufficient` / `limited` /
 * `insufficient`. L'état « insuffisant » est toujours explicite — l'indicateur
 * n'est pas calculé, aucune interprétation.
 */
export function DataSufficiency({ sufficiency }: { sufficiency: Sufficiency }) {
  const { t } = useTranslation()

  const variant =
    sufficiency === 'sufficient' ? 'success' : sufficiency === 'limited' ? 'warning' : 'destructive'

  return (
    <Badge variant={variant} className="shrink-0">
      {t(`insights.sufficiency.${sufficiency}`)}
    </Badge>
  )
}
