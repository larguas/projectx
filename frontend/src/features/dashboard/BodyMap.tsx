/**
 * F13 — Schéma anatomique du tableau de bord (style Apple Santé).
 *
 * Wrapper de la librairie `react-muscle-highlighter` (v1.2.0) : elle rend UNE
 * vue à la fois, d'où les onglets segmentés « Face » / « Dos ». Les zones sont
 * colorées en séquentiel selon l'activité du groupe sur 30 jours (`groups`,
 * bloc `muscles.groups[]` de la synthèse), la zone ciblée est marquée en accent
 * (visible quel que soit l'onglet). Le mapping pur groupe ↔ slug vit dans
 * `body-map-mapping`. Les paths de la librairie ne sont pas focusables : la
 * légende interactive (un bouton par groupe, navigable au clavier) est le
 * chemin d'accès clavier. Couleurs via le thème de graphiques (tokens résolus)
 * — aucune couleur en dur.
 */

import { useState } from 'react'
import type * as React from 'react'
import Body, { type ExtendedBodyPart } from 'react-muscle-highlighter'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'
import { cn } from '@/lib/utils'

import {
  buildBodyPartData,
  groupForSlugInView,
  trendDirection,
  type BodyMapView,
} from './body-map-mapping'
import type { DashboardMuscle, DashboardMuscleGroup } from './types'

interface BodyMapProps extends React.ComponentProps<'div'> {
  groups: DashboardMuscleGroup[]
  /** Découpe G/D du bloc `muscles.muscles[]` (côtés mesurés par groupe). */
  muscles?: DashboardMuscle[]
  /** Code du groupe mis en évidence (zone ciblée). */
  activeGroupCode?: string | null
  loading?: boolean
  /** Silhouette de la librairie ; `undefined` → défaut librairie (male). */
  gender?: 'male' | 'female'
  /** Optionnel : sélection de zone (clic sur le schéma ou légende clavier). */
  onZoneSelect?: (code: string) => void
}

const TREND_ICON = {
  up: ArrowUpRight,
  down: ArrowDownRight,
  flat: Minus,
} as const

function formatValue(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value)
}

/** Schéma anatomique : une vue (face/dos) colorée par activité + légende. */
export function BodyMap({
  groups,
  muscles = [],
  activeGroupCode = null,
  loading = false,
  gender,
  onZoneSelect,
  className,
  ...props
}: BodyMapProps) {
  const { t, i18n } = useTranslation()
  const theme = useChartTheme()
  const [view, setView] = useState<BodyMapView>('front')

  if (loading) {
    return (
      <div className={cn('flex flex-col gap-4', className)} {...props}>
        <Skeleton className="h-10 w-full max-w-[240px] self-center rounded-full" />
        <Skeleton className="mx-auto aspect-[1/2] w-full max-w-[300px]" />
        <div aria-hidden="true" className="grid grid-cols-2 gap-1.5">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-8" />
          ))}
        </div>
      </div>
    )
  }

  const interactive = onZoneSelect !== undefined

  // Entrées de la librairie : une par slug (garanti par le mapping), vue courante.
  const data: ExtendedBodyPart[] = buildBodyPartData(view, groups, muscles, activeGroupCode).map(
    (entry) => {
      if (entry.active) {
        // Zone ciblée : accent sur les deux côtés (prioritaire sur l'intensité).
        return {
          slug: entry.slug,
          styles: { fill: theme.categorical[0], stroke: theme.categorical[0], strokeWidth: 2.5 },
        }
      }
      const part: ExtendedBodyPart = { slug: entry.slug }
      if (entry.intensity !== undefined) part.intensity = entry.intensity
      if (entry.side) part.side = entry.side
      return part
    },
  )

  /** Clic sur un path de la librairie → mapping inverse slug → groupe. */
  function handleBodyPartPress(part: ExtendedBodyPart) {
    if (!part.slug || !onZoneSelect) return
    const code = groupForSlugInView(view, part.slug)
    if (code) onZoneSelect(code)
  }

  const viewOptions: ReadonlyArray<SegmentedOption<BodyMapView>> = [
    { value: 'front', label: t('appDashboard.bodyMap.front') },
    { value: 'back', label: t('appDashboard.bodyMap.back') },
  ]

  return (
    <div className={cn('flex flex-col gap-4', className)} {...props}>
      <SegmentedControl
        aria-label={t('appDashboard.bodyMap.view')}
        options={viewOptions}
        value={view}
        onValueChange={setView}
        className="self-center"
      />
      {/* La librairie fixe width/height en attributs ; le CSS les remplace pour
          suivre la colonne (ratio 1:2 du viewBox, centré).
          aria-hidden : la librairie met `aria-label` sur des <path> sans rôle
          (violation axe `aria-prohibited-attr`) — la silhouette est décorative,
          la légende interactive ci-dessous reste le chemin d'accès clavier. */}
      <div
        aria-hidden="true"
        className="mx-auto w-full max-w-[300px] [&_svg]:h-auto [&_svg]:w-full"
      >
        <Body
          colors={theme.sequential}
          data={data}
          side={view}
          gender={gender}
          border={theme.border}
          defaultFill={withAlpha(theme.mutedForeground, 0.12)}
          onBodyPartPress={interactive ? handleBodyPartPress : undefined}
        />
      </div>
      {groups.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">
          {t('appDashboard.bodyMap.noData')}
        </p>
      ) : (
        <>
          {/* Une seule colonne : la carte est étroite en desktop (1/3 de rangée)
              et deux colonnes tronquaient les noms (« F… »). */}
          {interactive ? (
            <ul aria-label={t('appDashboard.bodyMap.legend')} className="flex flex-col gap-1">
              {groups.map((group) => {
                const direction = trendDirection(group.trend)
                const TrendIcon = direction ? TREND_ICON[direction] : null
                return (
                  <li key={group.code}>
                    <button
                      type="button"
                      aria-pressed={group.code === activeGroupCode}
                      onClick={() => onZoneSelect?.(group.code)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm',
                        'transition-colors duration-(--duration-fast)',
                        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        group.code === activeGroupCode
                          ? 'bg-accent font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                      )}
                    >
                      <span className="truncate">{group.name}</span>
                      <span
                        aria-hidden="true"
                        className="flex shrink-0 items-center gap-1 tabular-nums"
                      >
                        {formatValue(group.value, i18n.language)}
                        <span className="text-xs text-muted-foreground">µV</span>
                        {TrendIcon ? <TrendIcon className="size-3.5" /> : null}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : null}
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>{t('appDashboard.bodyMap.legendLow')}</span>
            <div
              aria-hidden="true"
              className="h-2 flex-1 rounded-full"
              style={{
                background: `linear-gradient(90deg, ${withAlpha(theme.sequential[0], 0.3)}, ${theme.sequential[4]})`,
              }}
            />
            <span>{t('appDashboard.bodyMap.legendHigh')}</span>
          </div>
        </>
      )}
    </div>
  )
}

export type { BodyMapProps }
