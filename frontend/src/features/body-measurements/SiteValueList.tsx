/**
 * F24 — Repli clavier/accessibilité du mannequin : les points de la vue
 * courante en inputs (parité corps/liste, comme le `<details>` de
 * VisualPlacementEditor). Lié aux valeurs de la saisie en cours : chaque
 * marqueur du mannequin a ici un champ clavier équivalent.
 *
 * Les libellés, repères et l'indicateur `bilateral` viennent du catalogue
 * backend (données) ; le frontend ne fait que les choisir selon la langue.
 *
 * Points BILATÉRAUX (membres) : un sélecteur de côté (« les deux côtés »,
 * gauche, droite) + UN champ par côté sélectionné. Les points du tronc ont un
 * champ unique. Aucune borne de valeur n'est affichée ni imposée : la saisie
 * est libre (seule la précision de stockage limite la valeur, côté backend).
 */

import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

import {
  pointsForView,
  sidesForChoice,
  valueInputId,
  valueKey,
  type MeasurementSide,
  type MeasurementView,
  type SideChoice,
} from './measurement-points'
import type { MeasurementSite } from './measurementsApi'

export interface SiteValueListProps {
  /** Vue courante (partagée avec le mannequin). */
  view: MeasurementView
  /** Catalogue du backend (libellés/repères/bilatéral). */
  sites: MeasurementSite[]
  /** Valeurs saisies de la saisie en cours (clé `valueKey` → saisie brute). */
  values: Readonly<Record<string, string>>
  /** Erreurs de validation par clé `valueKey` (message). */
  errors: Readonly<Record<string, string>>
  /** Choix de côté par point bilatéral (sélecteur). */
  sides: Readonly<Record<string, SideChoice>>
  onChange: (key: string, value: string) => void
  onSideChange: (code: string, choice: SideChoice) => void
  /** Clé `valueKey` à focaliser (clic sur un marqueur du mannequin). */
  focusedKey: string | null
  className?: string
}

export function SiteValueList({
  view,
  sites,
  values,
  errors,
  sides,
  onChange,
  onSideChange,
  focusedKey,
  className,
}: SiteValueListProps) {
  const { t, i18n } = useTranslation()
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({})

  // Focalisation déclenchée par le clic sur un marqueur du mannequin.
  useEffect(() => {
    if (focusedKey === null) return
    inputRefs.current[focusedKey]?.focus()
  }, [focusedKey])

  const lang = i18n.language.startsWith('en') ? 'en' : 'fr'

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {pointsForView(view).map((point) => {
        const site = sites.find((candidate) => candidate.code === point.code)
        if (site === undefined) return null
        const label = lang === 'en' ? site.label_en : site.label_fr
        const hint = lang === 'en' ? site.hint_en : site.hint_fr
        const hintId = `measurement-hint-${point.code}`
        const choice = sides[point.code] ?? 'both'
        // Bilatéral : un champ par côté sélectionné ; tronc : champ unique.
        const siteSides: readonly (MeasurementSide | '')[] = site.bilateral
          ? sidesForChoice(choice)
          : ['']
        return (
          <div key={point.code} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              {/* Tronc : libellé du champ unique. Bilatéral : simple texte —
                  le sélecteur porte son propre aria-label, chaque champ a son
                  libellé « Point (côté) » (pas de double libellé). */}
              {site.bilateral ? (
                <span className="text-sm font-medium">{label}</span>
              ) : (
                <label htmlFor={valueInputId(point.code, '')} className="text-sm font-medium">
                  {label}
                </label>
              )}
              {site.bilateral ? (
                <Select
                  value={choice}
                  onValueChange={(next) => onSideChange(point.code, next as SideChoice)}
                >
                  <SelectTrigger
                    aria-label={t('bodyMeasurements.sides.ariaLabel', { site: label })}
                    className="h-8 w-40"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="both">{t('bodyMeasurements.sides.both')}</SelectItem>
                    <SelectItem value="left">{t('bodyMeasurements.sides.left')}</SelectItem>
                    <SelectItem value="right">{t('bodyMeasurements.sides.right')}</SelectItem>
                  </SelectContent>
                </Select>
              ) : null}
            </div>

            {siteSides.map((side) => {
              const key = valueKey(point.code, side)
              const id = valueInputId(point.code, side)
              const error = errors[key]
              const sideSuffix =
                side === ''
                  ? ''
                  : ` (${t(
                      side === 'left'
                        ? 'bodyMeasurements.sides.leftInline'
                        : 'bodyMeasurements.sides.rightInline',
                    )})`
              return (
                <div key={key} className="space-y-1">
                  {side !== '' ? (
                    <label htmlFor={id} className="text-sm font-medium">
                      {`${label}${sideSuffix}`}
                    </label>
                  ) : null}
                  <div className="relative">
                    <Input
                      id={id}
                      ref={(element) => {
                        inputRefs.current[key] = element
                      }}
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      value={values[key] ?? ''}
                      onChange={(event) => onChange(key, event.target.value)}
                      aria-invalid={error !== undefined}
                      aria-describedby={hintId}
                      className="pr-10"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
                    >
                      cm
                    </span>
                  </div>
                  {error ? (
                    <p role="alert" className="text-sm text-destructive">
                      {error}
                    </p>
                  ) : null}
                </div>
              )
            })}

            <p id={hintId} className="text-xs text-muted-foreground">
              {hint}
            </p>
          </div>
        )
      })}
    </div>
  )
}
