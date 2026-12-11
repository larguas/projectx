/**
 * F13 — Heatmap annuelle d'activité (façon openGym « stats »).
 *
 * Grille de colonnes hebdomadaires (lundi → dimanche) sur les 365 derniers
 * jours UTC (`heatmap.days` de la synthèse, toujours 365 entrées) : une case
 * par jour, intensité = nombre de séances terminées démarrées ce jour-là
 * (quartiles du jour le plus chargé, palette séquentielle du thème via les
 * tokens `bg-seq-*` — aucune couleur en dur). Au survol d'une case, la ligne
 * d'inspection sous la grille affiche date, séances et durée ; par défaut elle
 * porte la synthèse de l'année.
 *
 * Les cases ne sont pas des arrêts de tabulation (365 ce serait infaisable) :
 * la grille porte un `aria-label` de synthèse (`role="img"`) et le détail d'un
 * jour vit dans la ligne d'inspection (pas de `title` natif : 220 attributs
 * recalculés à chaque rendu pour une information déjà affichée dessous). Un
 * « tous zéros » est traité comme vide (même convention que la carte
 * d'activité quotidienne). Défilement horizontal sur mobile (`overflow-x-auto`).
 */

import { useMemo, useState } from 'react'
import type * as React from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { AthleteSummary } from '@/features/athletes/athleteApi'
import { formatTotalSeconds } from '@/features/sessions/format'
import { cn } from '@/lib/utils'

import { toHeatmapWeeks } from './summary-mapping'
import type { HeatmapWeek } from './types'

type Day = AthleteSummary['heatmap']['days'][number]

interface ActivityHeatmapCardProps extends React.ComponentProps<'div'> {
  /** Les 365 jours de la synthèse (du plus ancien au plus récent). */
  days: readonly Day[]
  loading?: boolean
  /** Échec de la synthèse : état erreur avec « Réessayer ». */
  isError?: boolean
  onRetry?: () => void
  /** Action de l'état vide (« Créer une séance »). */
  onCreateSession?: () => void
}

/** Niveaux d'intensité : 0 = jour vide (neutre), 1–4 = palette séquentielle (tokens). */
const LEVEL_CLASSES = ['bg-muted', 'bg-seq-1', 'bg-seq-2', 'bg-seq-3', 'bg-seq-4'] as const

/** Niveau d'un jour au regard du jour le plus chargé (quartiles — échelle façon GitHub/openGym). */
function levelOf(count: number, maxCount: number): number {
  if (count <= 0 || maxCount <= 0) return 0
  const ratio = count / maxCount
  if (ratio <= 0.25) return 1
  if (ratio <= 0.5) return 2
  if (ratio <= 0.75) return 3
  return 4
}

/** Libellés des 7 jours de semaine (format réduit), mis en cache par langue :
 * construire un `Intl.DateTimeFormat` est coûteux — une seule fois par langue. */
const weekdayLabelsCache = new Map<string, string[]>()

/** Jour de semaine au format réduit (Intl, langue courante) ; `row` : lundi = 0. */
function weekdayNarrow(language: string, row: number): string {
  let labels = weekdayLabelsCache.get(language)
  if (labels === undefined) {
    // 2024-01-01 est un lundi : les 7 jours suivants couvrent la semaine pleine.
    const formatter = new Intl.DateTimeFormat(language, { weekday: 'narrow', timeZone: 'UTC' })
    labels = Array.from({ length: 7 }, (_, r) =>
      formatter.format(new Date(Date.UTC(2024, 0, 1 + r))),
    )
    weekdayLabelsCache.set(language, labels)
  }
  return labels[row] ?? ''
}

/** Mois court quand la colonne contient le 1er du mois (règle des heatmaps mensuelles) ; sinon `null`. */
function monthLabel(week: HeatmapWeek, monthFormatter: Intl.DateTimeFormat): string | null {
  for (const cell of week) {
    if (cell === null) continue
    const date = new Date(`${cell.date}T00:00:00Z`)
    if (date.getUTCDate() === 1) return monthFormatter.format(date)
  }
  return null
}

/** Carte « Activité annuelle » : grille jour par jour sur 365 jours UTC. */
export function ActivityHeatmapCard({
  days,
  loading = false,
  isError = false,
  onRetry,
  onCreateSession,
  className,
  ...props
}: ActivityHeatmapCardProps) {
  const { t, i18n } = useTranslation()
  const [hovered, setHovered] = useState<Day | null>(null)

  const weeks = useMemo(() => toHeatmapWeeks(days), [days])
  const maxCount = useMemo(
    () => days.reduce((max, day) => Math.max(max, day.session_count), 0),
    [days],
  )
  const totalSessions = useMemo(() => days.reduce((sum, day) => sum + day.session_count, 0), [days])
  const activeDays = useMemo(() => days.filter((day) => day.session_count > 0).length, [days])
  const isEmpty = days.length === 0 || totalSessions === 0

  const summaryLabel = `${t('appDashboard.heatmap.totalSessions', { count: totalSessions })} · ${t(
    'appDashboard.heatmap.totalDays',
    { count: activeDays },
  )}`

  // `Intl.DateTimeFormat` coûteux à construire (365 cases + 53 colonnes) :
  // une instance par langue, mémorisée — le reste n'est que du `.format()`.
  const language = i18n.language
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }),
    [language],
  )
  const dateLabel = (iso: string) => dateFormatter.format(new Date(`${iso}T00:00:00Z`))

  // Libellés de mois par colonne (règle du 1er), recalculés seulement si la grille change.
  const monthLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(language, { month: 'short', timeZone: 'UTC' })
    return weeks.map((week) => monthLabel(week, formatter))
  }, [weeks, language])

  // Cases mémoïsées : sans `title`, elles sont purement visuelles (aucun texte
  // dépendant de la langue) — elles ne changent que quand les semaines ou le
  // jour le plus chargé changent, et les rendus parents / le survol bail-out
  // sur cette subtree (365 cases × N rendus = coûteux en jsdom comme au rendu).
  const cells = useMemo(
    () =>
      weeks.flatMap((week, weekIndex) =>
        week.map((cell, dayIndex) =>
          cell === null ? (
            <div
              key={`pad-${String(weekIndex)}-${String(dayIndex)}`}
              aria-hidden="true"
              className="size-3"
            />
          ) : (
            <div
              key={cell.date}
              className={cn(
                'size-3 rounded-xs',
                LEVEL_CLASSES[levelOf(cell.session_count, maxCount)],
              )}
              onMouseEnter={() => setHovered(cell)}
            />
          ),
        ),
      ),
    [weeks, maxCount],
  )

  /** Détail d'un jour : date, séances (pluralisé) et durée si mesurable. */
  const dayDetails = (day: Day): string => {
    const sessions = t('appDashboard.heatmap.sessions', { count: day.session_count })
    if (day.session_count === 0) return `${dateLabel(day.date)} · ${sessions}`
    const duration = formatTotalSeconds(day.duration_s, t)
    return `${dateLabel(day.date)} · ${sessions} · ${t('appDashboard.heatmap.duration')}: ${duration}`
  }

  return (
    <Card className={className} {...props}>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
        <div>
          <h2 className="text-subheading font-semibold tracking-tight">
            {t('appDashboard.heatmap.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('appDashboard.heatmap.description')}
          </p>
        </div>
        {loading ? (
          <div className="flex h-40 flex-col gap-3" aria-hidden="true">
            <Skeleton className="h-full w-full" />
          </div>
        ) : isError ? (
          <ErrorState onRetry={onRetry} />
        ) : isEmpty ? (
          <EmptyState
            title={t('appDashboard.heatmap.emptyTitle')}
            message={t('appDashboard.heatmap.emptyMessage')}
            actionLabel={onCreateSession ? t('appDashboard.heatmap.emptyAction') : undefined}
            onAction={onCreateSession}
          />
        ) : (
          <>
            <div className="overflow-x-auto pb-1">
              <div className="inline-flex flex-col gap-1.5">
                {/* Libellés de mois — alignés sur les colonnes de la grille (offset = colonne des jours). */}
                <div className="flex">
                  <div className="w-6 shrink-0" aria-hidden="true" />
                  <div className="grid grid-flow-col grid-rows-1 gap-1">
                    {monthLabels.map((label, index) => (
                      <span
                        key={`month-${String(index)}`}
                        aria-hidden="true"
                        className="h-4 w-3 overflow-visible whitespace-nowrap text-xs leading-4 text-muted-foreground"
                      >
                        {label ?? ''}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex">
                  {/* Jours de semaine (lundi / mercredi / vendredi — lignes 0, 2, 4). */}
                  <div className="flex w-6 shrink-0 flex-col gap-1 pr-1.5" aria-hidden="true">
                    {Array.from({ length: 7 }, (_, row) => (
                      <span
                        key={`weekday-${String(row)}`}
                        className={cn(
                          'flex h-3 items-center justify-end text-xs leading-3 text-muted-foreground',
                          row % 2 === 0 ? '' : 'invisible',
                        )}
                      >
                        {row % 2 === 0 ? weekdayNarrow(i18n.language, row) : ''}
                      </span>
                    ))}
                  </div>
                  {/* Grille : les colonnes s'écoulent du lundi (une colonne par semaine). */}
                  <div
                    role="img"
                    aria-label={summaryLabel}
                    className="grid grid-flow-col grid-rows-7 gap-1"
                    onMouseLeave={() => setHovered(null)}
                  >
                    {cells}
                  </div>
                </div>
              </div>
            </div>
            {/* Ligne d'inspection + échelle des niveaux (visuel : la grille porte le résumé accessible). */}
            <div
              aria-hidden="true"
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground"
            >
              <span className={hovered === null ? undefined : 'text-foreground'}>
                {hovered === null ? summaryLabel : dayDetails(hovered)}
              </span>
              <span className="flex items-center gap-1">
                <span>{t('appDashboard.heatmap.less')}</span>
                {LEVEL_CLASSES.map((levelClass) => (
                  <span key={levelClass} className={cn('size-3 rounded-xs', levelClass)} />
                ))}
                <span>{t('appDashboard.heatmap.more')}</span>
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

export type { ActivityHeatmapCardProps }
