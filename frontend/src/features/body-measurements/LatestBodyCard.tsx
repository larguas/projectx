/**
 * F24 — Carte « Dernières mensurations » : le corps avec la DERNIÈRE valeur
 * par point ET par côté (même rendu que le mannequin de saisie, en lecture
 * seule) — l'état actuel des mesures, d'un coup d'œil, à côté des courbes.
 *
 * Les valeurs viennent de la synthèse de progression (`GET …/progress/`,
 * `latest_cm` calculé CÔTÉ SERVEUR) : le frontend affiche, il ne recalcule
 * rien (même principe que `MeasurementsChartCard`).
 *
 * Accessibilité : les marqueurs du mannequin en lecture seule sont décoratifs
 * (calque `aria-hidden`) ; les valeurs sont énoncées via une liste sr-only
 * (point + côté éventuel + tour de mètre). Silhouette figée sur le sexe du
 * profil ; seul le choix Face/Dos reste disponible (points répartis entre les
 * deux vues).
 */

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { MeasurementCanvas } from './MeasurementCanvas'
import {
  asSide,
  valueKey,
  type MeasurementGender,
  type MeasurementView,
} from './measurement-points'
import type { MeasurementProgress, MeasurementSite } from './measurementsApi'

interface LatestBodyCardProps {
  /** Synthèse de progression (peut être `undefined` pendant le chargement). */
  progress: MeasurementProgress | undefined
  /** Catalogue (libellés des points) ; `undefined` = chargement. */
  sites: MeasurementSite[] | undefined
  /** État du corps de la carte (partagé avec la carte de courbes). */
  state: 'loading' | 'error' | 'empty' | 'ready'
  /** Silhouette : sexe du profil sportif (figée — pas de sélecteur). */
  defaultGender: MeasurementGender
  onRetry?: () => void
  emptyMessage?: string
}

export function LatestBodyCard({
  progress,
  sites,
  state,
  defaultGender,
  onRetry,
  emptyMessage,
}: LatestBodyCardProps) {
  const { t, i18n } = useTranslation()
  const [view, setView] = useState<MeasurementView>('front')

  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))

  // Dernière valeur par (point, côté) — indexée par clé `valueKey(code, side)`.
  const series = progress?.sites ?? []
  const values = useMemo(() => {
    const record: Record<string, number> = {}
    for (const candidate of progress?.sites ?? []) {
      record[valueKey(candidate.site_code, asSide(candidate.side))] = candidate.latest_cm
    }
    return record
  }, [progress])

  // Libellé d'un point dans la langue de l'interface (catalogue = données).
  const lang = i18n.language.startsWith('en') ? 'en' : 'fr'
  const labelFor = (code: string): string => {
    const site = sites?.find((candidate) => candidate.code === code)
    if (site === undefined) return code
    return lang === 'en' ? site.label_en : site.label_fr
  }
  const sideInline = (side: string): string => {
    if (side === 'left') return ` (${t('bodyMeasurements.sides.leftInline')})`
    if (side === 'right') return ` (${t('bodyMeasurements.sides.rightInline')})`
    return ''
  }
  const formatCm = (value: number) =>
    `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value)} cm`

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('bodyMeasurements.latest.title')}</CardTitle>
        <CardDescription>
          {progress?.last_measured_on
            ? t('bodyMeasurements.latest.lastMeasured', {
                date: formatDate(progress.last_measured_on),
              })
            : t('bodyMeasurements.latest.description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {state === 'loading' ? (
          <div aria-busy>
            <Skeleton className="mx-auto h-96 w-full max-w-[320px]" />
          </div>
        ) : state === 'error' ? (
          <ErrorState onRetry={onRetry} />
        ) : state === 'empty' ? (
          <EmptyState message={emptyMessage} className="border-0 bg-transparent py-8" />
        ) : (
          <>
            {/* Mannequin en LECTURE SEULE : pas de callback de saisie → marqueurs
                non interactifs ; pas de callback de silhouette → choix masqué.
                `sides` vide : les points bilatéraux portent un marqueur PAR côté
                (côté sans donnée = pastille atténuée, comme dans la saisie). */}
            <MeasurementCanvas
              view={view}
              onViewChange={setView}
              gender={defaultGender}
              sites={sites ?? []}
              values={values}
              sides={{}}
            />

            {/* Valeurs énoncées (les marqueurs décoratifs sont aria-hidden). */}
            <ul className="sr-only" aria-label={t('bodyMeasurements.latest.srListLabel')}>
              {series.map((candidate) => (
                <li
                  key={valueKey(candidate.site_code, asSide(candidate.side))}
                >{`${labelFor(candidate.site_code)}${sideInline(candidate.side)} — ${formatCm(candidate.latest_cm)}`}</li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}
