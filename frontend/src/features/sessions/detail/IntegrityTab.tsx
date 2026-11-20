import { Database } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { FeaturePlaceholder } from '@/components/FeaturePlaceholder'

/**
 * Onglet « Intégrité des données » (F10) : `GET /sessions/{id}/ingestion/` est
 * désormais dans le contrat OpenAPI et répond en local, mais le branchement de
 * la vue (flux par appareil, séquences manquantes) reste une tâche séparée —
 * emplacement prêt, aucune donnée inventée.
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
