import { useTranslation } from 'react-i18next'

import { Badge, type BadgeProps } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

/** Niveaux de comparabilité (valeurs du backend). */
export type ComparabilityLevel =
  'identical' | 'equivalent' | 'approximate' | 'different' | 'unknown'

type BadgeVariant = NonNullable<BadgeProps['variant']>

/** Dégradé sémantique : du vert (identique) au rouge (différente), gris pour l'inconnu. */
const VARIANT_BY_LEVEL: Record<ComparabilityLevel, BadgeVariant> = {
  identical: 'success',
  equivalent: 'default',
  approximate: 'warning',
  different: 'destructive',
  unknown: 'secondary',
}

/**
 * Pastille de comparabilité — indique le niveau de fiabilité d'une comparaison
 * (séances, côtés gauche/droite, périodes). Le niveau vient du backend ; le
 * composant ne fait que l'afficher.
 */
function ComparabilityBadge({
  className,
  level,
  ...props
}: Omit<BadgeProps, 'variant'> & { level: ComparabilityLevel }) {
  const { t } = useTranslation()

  return (
    <Badge variant={VARIANT_BY_LEVEL[level]} className={cn(className)} {...props}>
      {t(`common.comparability.${level}`)}
    </Badge>
  )
}

export { ComparabilityBadge }
