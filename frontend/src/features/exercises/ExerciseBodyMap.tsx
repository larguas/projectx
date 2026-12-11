/**
 * F08 — Schéma anatomique des muscles sollicités d'un exercice (détail en
 * lecture seule) : même librairie que le schéma des capteurs du tableau de
 * bord (F13, `react-muscle-highlighter`), en version compacte et STATIQUE —
 * deux silhouettes (Face / Dos) avec les groupes musculaires de l'exercice
 * en accent. Ni légende ni intensité : l'information est la zone ciblée.
 *
 * Les lignes d'un plan (`ExerciseReference`) ne portent pas les muscles : le
 * composant récupère le détail de l'exercice (`GET /exercises/{id}/`), mis en
 * cache par TanStack Query — une requête par exercice distinct. En attente →
 * squelette ; échec ou exercice sans muscle → silhouette neutre (aucune zone
 * en accent), sans bloquer le reste du détail.
 */

import { useQuery } from '@tanstack/react-query'
import Body, { type ExtendedBodyPart } from 'react-muscle-highlighter'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { Skeleton } from '@/components/ui/skeleton'
// Mapping pur groupe ↔ slugs anatomiques imposé en F13 (décision documentée) :
// réutilisé tel quel, aucune duplication de la table de correspondance.
import { slugsForGroup, type BodyMapView } from '@/features/dashboard/body-map-mapping'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'
import { cn } from '@/lib/utils'

import { getExercise } from './exerciseApi'

/** Les deux vues rendues côte à côte (la librairie n'en rend qu'une à la fois). */
const VIEWS: readonly BodyMapView[] = ['front', 'back']

export interface ExerciseBodyMapProps {
  /** Identifiant de l'exercice dont on montre les muscles sollicités. */
  exerciseId: string
  className?: string
}

/** Silhouettes compactes : Face + Dos, groupes musculaires de l'exercice en accent. */
export function ExerciseBodyMap({ exerciseId, className }: ExerciseBodyMapProps) {
  const { t } = useTranslation()
  const theme = useChartTheme()
  const { data, isPending } = useQuery({
    queryKey: queryKeys.exercises.detail(exerciseId),
    queryFn: () => getExercise(exerciseId),
  })

  if (isPending) {
    return (
      <div className={cn('flex flex-col items-center gap-2', className)}>
        <Skeleton className="h-3 w-24 rounded-full" />
        <div className="flex gap-2">
          {VIEWS.map((view) => (
            <Skeleton key={view} className="aspect-[1/2] w-12 sm:w-14 lg:w-16" />
          ))}
        </div>
      </div>
    )
  }

  // Groupes sollicités : tous les muscles de l'exercice (principal, secondaire,
  // stabilisateur) — la sollicitation complète, chaque groupe étant mappé aux
  // slugs anatomiques des deux vues par le mapping F13.
  const muscles = data?.muscles ?? []
  const groupCodes = new Set(muscles.map((entry) => entry.muscle.muscle_group.code))
  const muscleNames = muscles.map((entry) => entry.muscle.name)

  const entriesFor = (view: BodyMapView): ExtendedBodyPart[] => {
    const entries: ExtendedBodyPart[] = []
    for (const code of groupCodes) {
      for (const slug of slugsForGroup(code, view)) {
        // Même style que la « zone ciblée » du schéma du tableau de bord.
        entries.push({
          slug,
          styles: { fill: theme.categorical[0], stroke: theme.categorical[0], strokeWidth: 2.5 },
        })
      }
    }
    return entries
  }

  return (
    <div className={cn('flex flex-col items-center gap-1.5', className)}>
      <p className="text-xs font-medium text-muted-foreground">{t('exercises.bodyMap.title')}</p>
      {/* La librairie met `aria-label` sur des <path> sans rôle (violation axe
          `aria-prohibited-attr`) — les silhouettes restent décoratives
          (`aria-hidden`) ; le résumé accessible est la liste des muscles
          (`role="img"`), même convention que le schéma F13 du tableau de bord. */}
      <div
        role={muscleNames.length > 0 ? 'img' : undefined}
        aria-label={
          muscleNames.length > 0
            ? t('exercises.bodyMap.summary', { muscles: muscleNames.join(', ') })
            : undefined
        }
        className="flex gap-2"
      >
        {VIEWS.map((view) => (
          <div key={view} className="flex flex-col items-center gap-0.5">
            {/* La librairie fixe width/height en attributs ; le CSS les remplace
                pour suivre la colonne (ratio 1:2 du viewBox, centré). */}
            <div aria-hidden="true" className="w-12 [&_svg]:h-auto [&_svg]:w-full sm:w-14 lg:w-16">
              <Body
                colors={theme.sequential}
                data={entriesFor(view)}
                side={view}
                border={theme.border}
                defaultFill={withAlpha(theme.mutedForeground, 0.12)}
              />
            </div>
            <p aria-hidden="true" className="text-[10px] text-muted-foreground">
              {t(`exercises.bodyMap.${view}`)}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
