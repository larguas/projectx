/**
 * F09 — Aperçu LECTURE SEULE du placement des capteurs sur le schéma anatomique,
 * affiché dans le détail d'un setup. Réutilise la même librairie que l'éditeur
 * (`react-muscle-highlighter`) avec des marqueurs numérotés non interactifs.
 *
 * Seuls les canaux portant une géométrie (`position_x` / `position_y` /
 * `body_view`) sont dessinés ; les setups saisis classiquement (sans
 * coordonnées) n'affichent donc aucun schéma. Les numéros des marqueurs
 * correspondent à l'index des lignes de canaux du détail.
 */

import Body, { type ExtendedBodyPart } from 'react-muscle-highlighter'
import { useTranslation } from 'react-i18next'

import { useChartTheme, withAlpha } from '@/lib/chart-theme'
import { cn } from '@/lib/utils'

import { ALL_SLOTS } from './BodyPlacementCanvas'
import { NON_PLACEABLE_SLUGS, type PlacementView } from './visual-placement-mapping'
import type { SetupChannel } from './setupApi'

/** Marqueur numéroté dérivé d'un canal géolocalisé. */
interface PreviewMarker {
  /** Numéro affiché = index du canal dans la liste + 1 (correspond aux lignes). */
  number: number
  view: PlacementView
  x: number
  y: number
  muscleName: string
}

/**
 * Filtre les canaux portant une géométrie complète et les convertit en
 * marqueurs numérotés (numéro = position dans `channels`, +1).
 */
export function previewMarkers(channels: readonly SetupChannel[]): PreviewMarker[] {
  const markers: PreviewMarker[] = []
  channels.forEach((channel, index) => {
    if (channel.position_x === null || channel.position_y === null || channel.body_view === null) {
      return
    }
    markers.push({
      number: index + 1,
      view: channel.body_view,
      x: channel.position_x,
      y: channel.position_y,
      muscleName: channel.muscle.name,
    })
  })
  return markers
}

export function PlacementPreviewMap({
  channels,
  gender,
  className,
}: {
  channels: readonly SetupChannel[]
  /** Silhouette du sportif (comme l'éditeur : sexe du profil athlète). */
  gender: 'male' | 'female'
  className?: string
}) {
  const { t } = useTranslation()
  const theme = useChartTheme()

  const markers = previewMarkers(channels)
  const views: readonly PlacementView[] = ['front', 'back']

  // Une entrée `data` PAR slug rendu (quirk de la librairie : sans elle le
  // remplissage foncé cusiné dans les assets est conservé). Aucune zone n'est
  // mise en avant ici — l'aperçu est purement informatif.
  const data: ExtendedBodyPart[] = ALL_SLOTS.map((slug) => ({ slug }))

  return (
    <div className={cn('grid gap-6 sm:grid-cols-2', className)}>
      {views.map((view) => {
        const viewMarkers = markers.filter((marker) => marker.view === view)
        if (viewMarkers.length === 0) return null
        return (
          <figure key={view} className="mx-auto w-full max-w-[240px] space-y-2">
            <figcaption className="text-center text-xs font-medium text-muted-foreground">
              {t(`setups.visual.${view}`)}
            </figcaption>
            <div className="relative">
              {/* Silhouette décorative : l'information porteuse est la liste des
                  canaux (numéros) ; les marqueurs sont en aria-hidden. */}
              <div aria-hidden="true" className="[&_svg]:h-auto [&_svg]:w-full">
                <Body
                  data={data}
                  side={view}
                  gender={gender}
                  border={theme.border}
                  defaultFill={withAlpha(theme.mutedForeground, 0.12)}
                  disabledParts={[...NON_PLACEABLE_SLUGS]}
                />
              </div>
              <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                {viewMarkers.map((marker) => (
                  <span
                    key={marker.number}
                    title={marker.muscleName}
                    className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-background bg-primary text-xs font-semibold text-primary-foreground shadow-sm"
                    style={{ left: `${marker.x * 100}%`, top: `${marker.y * 100}%` }}
                  >
                    {marker.number}
                  </span>
                ))}
              </div>
            </div>
          </figure>
        )
      })}
    </div>
  )
}
