import { BrainCircuit } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { FeaturePlaceholder } from '@/components/FeaturePlaceholder'

/**
 * Onglet « Analyse » (F11) : les endpoints de la feature 09 du backend
 * (`GET /sessions/{id}/analytics/`, `GET …/analytics/runs/`, relance) ne sont
 * pas encore exposés par le contrat OpenAPI — impossible de les appeler avec
 * le client généré, aucune donnée n'est inventée en attendant (voir
 * `docs/MOCKS.md`). La fondation d'affichage (types provisoires, catalogue
 * d'indicateurs, formatage) est prête dans ce dossier pour la feature 09.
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
