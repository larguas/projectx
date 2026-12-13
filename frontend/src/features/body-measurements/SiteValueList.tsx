/**
 * F24 — Repli clavier/accessibilité du mannequin : les points de la vue
 * courante en inputs (parité corps/liste, comme le `<details>` de
 * VisualPlacementEditor). Lié aux valeurs de la séance en cours : chaque
 * marqueur du mannequin a ici un champ clavier équivalent.
 *
 * Les libellés, repères et bornes viennent du catalogue backend (données) ;
 * le frontend ne fait que les choisir selon la langue.
 */

import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { pointsForView, type MeasurementView } from './measurement-points'
import type { MeasurementSite } from './measurementsApi'

export interface SiteValueListProps {
  /** Vue courante (partagée avec le mannequin). */
  view: MeasurementView
  /** Catalogue du backend (libellés/repères/bornes). */
  sites: MeasurementSite[]
  /** Valeurs saisies de la séance en cours (code → saisie brute). */
  values: Readonly<Record<string, string>>
  /** Erreurs de validation par point (message). */
  errors: Readonly<Record<string, string>>
  onChange: (code: string, value: string) => void
  /** Point à focaliser (clic sur un marqueur du mannequin). */
  focusedSite: string | null
  className?: string
}

export function SiteValueList({
  view,
  sites,
  values,
  errors,
  onChange,
  focusedSite,
  className,
}: SiteValueListProps) {
  const { i18n } = useTranslation()
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({})

  // Focalisation déclenchée par le clic sur un marqueur du mannequin.
  useEffect(() => {
    if (focusedSite === null) return
    inputRefs.current[focusedSite]?.focus()
  }, [focusedSite])

  const lang = i18n.language.startsWith('en') ? 'en' : 'fr'

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {pointsForView(view).map((point) => {
        const site = sites.find((candidate) => candidate.code === point.code)
        if (site === undefined) return null
        const id = `measurement-value-${point.code}`
        const error = errors[point.code]
        return (
          <div key={point.code} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor={id} className="text-sm font-medium">
                {lang === 'en' ? site.label_en : site.label_fr}
              </label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {site.min_cm}–{site.max_cm} cm
              </span>
            </div>
            <div className="relative">
              <Input
                id={id}
                ref={(element) => {
                  inputRefs.current[point.code] = element
                }}
                type="number"
                inputMode="decimal"
                step="0.1"
                min={site.min_cm}
                max={site.max_cm}
                value={values[point.code] ?? ''}
                onChange={(event) => onChange(point.code, event.target.value)}
                aria-invalid={error !== undefined}
                aria-describedby={error === undefined ? `${id}-hint` : undefined}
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
            ) : (
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {lang === 'en' ? site.hint_en : site.hint_fr}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}
