/**
 * F24 — Mannequin de mensurations : wrapper de `react-muscle-highlighter`
 * (même librairie que le tableau de bord et le placement visuel) avec une
 * couche de marqueurs superposés pour les points du catalogue.
 *
 * Interactions :
 * - clic sur un marqueur → saisie du point ET DU CÔTÉ (le repli clavier
 *   `SiteValueList` reste le chemin d'accès complet) ;
 * - SegmentedControl Face/Dos et Homme/Femme (contrôlé par le parent : la vue
 *   est partagée avec `SiteValueList`) ;
 * - marqueur REMPLI (accent + valeur) si la valeur est saisie, atténué sinon.
 *
 * Mode LECTURE SEULE (`onSitePress` absent — carte « Dernières mensurations ») :
 * les marqueurs deviennent des spans non interactifs (valeur en infobulle),
 * le calque est `aria-hidden` (les valeurs sont énoncées par la liste sr-only
 * de la carte) et le choix Homme/Femme est masqué (silhouette figée : le corps
 * du profil). Le choix Face/Dos reste disponible — les points sont répartis
 * entre les deux vues.
 *
 * Points BILATÉRAUX (membres) : un marqueur PAR côté sélectionné (`sides`) —
 * chaque côté a sa position propre (miroir de l'autre côté, voir
 * `measurement-points`). Les points du tronc ont un marqueur unique.
 *
 * Accessibilité : la silhouette est décorative (`aria-hidden`, comme le
 * tableau de bord / `BodyPlacementCanvas` — les paths de la librairie ne sont
 * pas focusables) ; les marqueurs sont des `<button>` focusables avec libellé
 * ARIA (point + côté éventuel + valeur). Les coordonnées de rendu viennent de
 * `measurement-points` (table pure, testée unitairement).
 */

import Body, { type ExtendedBodyPart, type Slug } from 'react-muscle-highlighter'
import { useTranslation } from 'react-i18next'

import { SegmentedControl } from '@/components/ui/segmented-control'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'
import { cn } from '@/lib/utils'

import {
  markerStyle,
  pointsForView,
  sidesForChoice,
  valueKey,
  type MeasurementGender,
  type MeasurementSide,
  type MeasurementView,
  type SideChoice,
} from './measurement-points'
import type { MeasurementSite } from './measurementsApi'

/**
 * Tous les slugs rendus par la librairie. Une entrée `data` PAR slug est
 * indispensable : sans elle, la librairie conserve le remplissage « anatomique »
 * foncé cusiné dans ses assets au lieu du `defaultFill` clair (le merge n'écrase
 * `styles` que si l'entrée existe). Les slugs absents d'une vue/sexe sont
 * simplement ignorés.
 */
const ALL_SLOTS: readonly Slug[] = [
  'abs',
  'adductors',
  'ankles',
  'biceps',
  'calves',
  'chest',
  'deltoids',
  'feet',
  'forearm',
  'gluteal',
  'hamstring',
  'hands',
  'hair',
  'head',
  'knees',
  'lower-back',
  'neck',
  'obliques',
  'quadriceps',
  'tibialis',
  'trapezius',
  'triceps',
  'upper-back',
]

export interface MeasurementCanvasProps {
  /** Vue courante (partagée avec `SiteValueList`). */
  view: MeasurementView
  onViewChange: (view: MeasurementView) => void
  /** Silhouette courante (défaut : sexe du profil sportif). */
  gender: MeasurementGender
  /** Catalogue du backend (libellés + indicateur `bilateral` pour les ARIA). */
  sites: MeasurementSite[]
  /** Valeurs saisies de la séance en cours, par clé `valueKey(code, side)`. */
  values: Readonly<Record<string, number>>
  /** Choix de côté par point bilatéral (marqueurs dessinés par côté choisi). */
  sides: Readonly<Record<string, SideChoice>>
  /**
   * Clic sur un marqueur → saisie du point et du côté. ABSENT : mode LECTURE
   * SEULE (aperçu des dernières valeurs — marqueurs non interactifs, calque
   * `aria-hidden`, pas de choix de silhouette).
   */
  onSitePress?: (code: string, side: MeasurementSide | '') => void
  /**
   * Changement de silhouette. ABSENT : contrôle masqué (silhouette figée —
   * carte « Dernières mensurations », toujours le corps du profil).
   */
  onGenderChange?: (gender: MeasurementGender) => void
  className?: string
}

export function MeasurementCanvas({
  view,
  onViewChange,
  gender,
  onGenderChange,
  sites,
  values,
  sides,
  onSitePress,
  className,
}: MeasurementCanvasProps) {
  const { t, i18n } = useTranslation()
  const chartTheme = useChartTheme()

  // Libellé d'un point du catalogue dans la langue de l'interface.
  const labelFor = (code: string): string => {
    const site = sites.find((candidate) => candidate.code === code)
    if (site === undefined) return code
    return i18n.language.startsWith('en') ? site.label_en : site.label_fr
  }

  // Libellé + côté pour les ARIA des marqueurs : « Biceps (côté gauche) ».
  const sideInline = (side: MeasurementSide | ''): string => {
    if (side === '') return ''
    const key =
      side === 'left' ? 'bodyMeasurements.sides.leftInline' : 'bodyMeasurements.sides.rightInline'
    return ` (${t(key)})`
  }

  const formatValue = (value: number): string =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value)

  // Une entrée par slug (voir `ALL_SLOTS`) : sans elle la librairie conserve le
  // remplissage foncé de ses assets. Aucune zone n'est mise en avant ici (pas
  // d'interaction zone) : le rendu est uniforme.
  const data: ExtendedBodyPart[] = ALL_SLOTS.map((slug) => ({ slug }))

  // Mode lecture seule : aucun callback de saisie → marqueurs décoratifs.
  const readOnly = onSitePress === undefined

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <SegmentedControl<MeasurementView>
          options={[
            { value: 'front', label: t('bodyMeasurements.canvas.front') },
            { value: 'back', label: t('bodyMeasurements.canvas.back') },
          ]}
          value={view}
          onValueChange={onViewChange}
          aria-label={t('bodyMeasurements.canvas.viewLabel')}
        />
        {onGenderChange === undefined ? null : (
          <SegmentedControl<MeasurementGender>
            options={[
              { value: 'male', label: t('bodyMeasurements.canvas.male') },
              { value: 'female', label: t('bodyMeasurements.canvas.female') },
            ]}
            value={gender}
            onValueChange={onGenderChange}
            aria-label={t('bodyMeasurements.canvas.genderLabel')}
          />
        )}
      </div>

      <div className="relative mx-auto w-full max-w-[320px]">
        {/* La librairie fixe width/height en attributs ; le CSS les remplace pour
            suivre la colonne (ratio 1:2 du viewBox, centré). */}
        <div aria-hidden="true" className="[&_svg]:h-auto [&_svg]:w-full">
          <Body
            data={data}
            side={view}
            gender={gender}
            border={chartTheme.border}
            defaultFill={withAlpha(chartTheme.mutedForeground, 0.12)}
          />
        </div>

        {/* Marqueurs des points de la vue courante : un PAR côté pour les points
            bilatéraux (côtés sélectionnés), unique pour le tronc. Rempli
            (accent + valeur) si saisi, atténué sinon ; focusable, libellé ARIA.
            Lecture seule : spans décoratifs (calque aria-hidden — la carte
            énonce les valeurs via sa liste sr-only), valeur en infobulle. */}
        <div
          aria-hidden={readOnly ? true : undefined}
          className="pointer-events-none absolute inset-0"
        >
          {pointsForView(view).map((point) => {
            const site = sites.find((candidate) => candidate.code === point.code)
            const bilateral = site?.bilateral === true
            const markerSides: readonly (MeasurementSide | '')[] = bilateral
              ? sidesForChoice(sides[point.code] ?? 'both')
              : ['']
            return markerSides.map((side) => {
              const style = markerStyle(point.code, gender, side)
              if (style === null) return null
              const key = valueKey(point.code, side)
              const value = values[key]
              const filled = value !== undefined
              const label = `${labelFor(point.code)}${sideInline(side)}`
              if (readOnly) {
                return filled ? (
                  <span
                    key={key}
                    title={`${label} : ${formatValue(value)} cm`}
                    className="absolute flex size-auto min-w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-primary bg-primary px-1.5 py-0.5 text-xs font-semibold tabular-nums text-primary-foreground shadow-sm"
                    style={{ left: style.left, top: style.top }}
                  >
                    {formatValue(value)}
                  </span>
                ) : (
                  <span
                    key={key}
                    className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-foreground/70 bg-background/90 shadow-sm"
                    style={{ left: style.left, top: style.top }}
                  />
                )
              }
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={
                    filled
                      ? t('bodyMeasurements.canvas.markerWith', {
                          site: label,
                          value: `${formatValue(value)} cm`,
                        })
                      : t('bodyMeasurements.canvas.marker', { site: label })
                  }
                  onClick={() => onSitePress?.(point.code, side)}
                  className={cn(
                    'pointer-events-auto absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 shadow-sm transition-transform duration-(--duration-fast)',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    filled
                      ? 'size-auto min-w-7 border-primary bg-primary px-1.5 py-0.5 text-xs font-semibold tabular-nums text-primary-foreground'
                      : 'size-4 border-foreground/70 bg-background/90 hover:scale-110',
                  )}
                  style={{ left: style.left, top: style.top }}
                >
                  {filled ? formatValue(value) : null}
                </button>
              )
            })
          })}
        </div>
      </div>
    </div>
  )
}
