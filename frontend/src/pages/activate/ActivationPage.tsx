import { useTranslation } from 'react-i18next'

import { AuthCard } from '@/features/authentication/AuthCard'
import { ActivationPanel } from '@/features/activation/ActivationPanel'

/**
 * Approbation du module PC (F06) : page publique mais protégée — sans session,
 * `RequireAuth` renvoie vers la connexion en conservant `?code=…`, puis on
 * revient ici. Le mot de passe n'est jamais demandé dans le module.
 */
export function ActivationPage() {
  const { t } = useTranslation()

  return (
    <AuthCard title={t('activation.title')} description={t('activation.description')}>
      <ActivationPanel />
    </AuthCard>
  )
}
