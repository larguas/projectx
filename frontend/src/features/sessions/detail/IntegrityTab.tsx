import { Database } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { FeaturePlaceholder } from '@/components/FeaturePlaceholder'

/**
 * Onglet « Intégrité des données » (F10) : les statistiques d'ingestion par
 * appareil (`GET /sessions/{id}/ingestion/`, feature 07 backend) ne sont pas
 * encore exposées par l'API — emplacement prêt, aucune donnée inventée.
 */
export function IntegrityTab() {
  const { t } = useTranslation()

  return (
    <FeaturePlaceholder
      icon={Database}
      title={t('sessions.placeholders.integrityTitle')}
      message={t('sessions.placeholders.integrityMessage')}
    />
  )
}
