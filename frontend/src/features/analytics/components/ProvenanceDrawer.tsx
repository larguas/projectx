import * as React from 'react'
import { useTranslation } from 'react-i18next'

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'

import { formatRunDate } from '../format'
import type { Provenance } from '../types'

interface ProvenanceDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Traçabilité du run (tout vient du backend — rien n'est recalculé). */
  provenance: Provenance
}

/** Ligne libellé/valeur du tiroir (empilée, mobile d'abord). */
function ProvenanceRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

/** Valeur d'un paramètre moteur → chaîne (objets imbriqués en JSON). */
function formatParamValue(value: unknown, locale: string): string {
  if (value === null) return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  if (typeof value === 'number') return new Intl.NumberFormat(locale).format(value)
  return String(value)
}

/**
 * Tiroir de traçabilité (F11) : version d'algorithme, date de traitement,
 * fréquences d'échantillonnage, modèles de capteurs, calibration, protocole et
 * paramètres du moteur tels que fournis par le backend. Champs absents →
 * « Non renseignée » — aucune donnée inventée.
 */
export function ProvenanceDrawer({ open, onOpenChange, provenance }: ProvenanceDrawerProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const notAvailable = t('analytics.provenance.notAvailable')

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent data-testid="analytics-provenance-drawer" className="overflow-y-auto">
        {/* `pr-10` : le bouton de fermeture du Sheet occupe le coin supérieur droit. */}
        <SheetHeader className="pr-10">
          <SheetTitle>{t('analytics.provenance.title')}</SheetTitle>
          <SheetDescription>{t('analytics.provenance.description')}</SheetDescription>
        </SheetHeader>

        <dl className="flex flex-col gap-4 px-6 pb-6">
          <ProvenanceRow label={t('analytics.provenance.algorithmVersion')}>
            {provenance.algorithmVersion}
          </ProvenanceRow>

          <ProvenanceRow label={t('analytics.provenance.processedAt')}>
            {provenance.processedAt ? formatRunDate(provenance.processedAt, locale) : notAvailable}
          </ProvenanceRow>

          <ProvenanceRow label={t('analytics.provenance.sampleRate')}>
            {provenance.sampleRates.length > 0 ? (
              <ul className="flex flex-col gap-1 tabular-nums">
                {provenance.sampleRates.map((entry) => (
                  <li key={entry.dataType}>
                    {entry.dataType} : {new Intl.NumberFormat(locale).format(entry.rate)} Hz
                  </li>
                ))}
              </ul>
            ) : (
              notAvailable
            )}
          </ProvenanceRow>

          <ProvenanceRow label={t('analytics.provenance.deviceModel')}>
            {provenance.deviceModels.length > 0 ? provenance.deviceModels.join(', ') : notAvailable}
          </ProvenanceRow>

          <ProvenanceRow label={t('analytics.provenance.calibration')}>
            {/* Une ligne par canal disposant d'une référence MVC applicable. */}
            {provenance.calibratedChannels.length > 0 ? (
              <ul className="flex flex-col gap-1 tabular-nums">
                {provenance.calibratedChannels.map((channelId) => (
                  <li key={channelId}>{new Intl.NumberFormat(locale).format(channelId)}</li>
                ))}
              </ul>
            ) : (
              notAvailable
            )}
          </ProvenanceRow>

          {/* Contexte de séance : placement déclaré, sinon « Non renseignée ». */}
          <ProvenanceRow label={t('analytics.provenance.setup')}>
            {provenance.setupName ?? notAvailable}
          </ProvenanceRow>

          <ProvenanceRow label={t('analytics.provenance.protocolVersion')}>
            {provenance.protocolVersion !== null
              ? new Intl.NumberFormat(locale).format(provenance.protocolVersion)
              : notAvailable}
          </ProvenanceRow>

          <ProvenanceRow label={t('analytics.provenance.filters')}>
            {provenance.params === null ? (
              notAvailable
            ) : (
              <ul className="flex flex-col gap-1.5">
                {Object.entries(provenance.params).map(([key, value]) => (
                  <li key={key} className="flex flex-col gap-0.5">
                    <span>{key}</span>
                    <span className={typeof value === 'object' ? 'font-mono text-xs' : undefined}>
                      {formatParamValue(value, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ProvenanceRow>
        </dl>
      </SheetContent>
    </Sheet>
  )
}
