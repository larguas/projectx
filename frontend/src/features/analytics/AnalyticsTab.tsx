import { BrainCircuit } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { FeaturePlaceholder } from '@/components/FeaturePlaceholder'

/**
 * Onglet « Analyse » (F11) : les endpoints de la feature 09 (`GET
 * /sessions/{id}/analytics/`, `GET …/analytics/runs/`, relance) sont désormais
 * dans le contrat OpenAPI, mais aucune séance de démonstration n'a de run
 * d'analyse (le simulateur F07/F08 n'est pas implémenté) — l'onglet reste un
 * placeholder honnête, aucune donnée n'est inventée en attendant (voir
 * `docs/MOCKS.md`). La fondation d'affichage (types provisoires, catalogue
 * d'indicateurs, formatage) est prête dans ce dossier pour le branchement.
 */
export function AnalyticsTab() {
  const { t } = useTranslation()

  return (
    <FeaturePlaceholder
      icon={BrainCircuit}
      title={t('analytics.unavailable.title')}
      message={t('analytics.unavailable.message')}
    />
  )
}
