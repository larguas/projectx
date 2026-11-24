import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { ImportWizard } from '@/features/imports/ImportWizard'

/** Import CSV sans capteur (F17) : coque fine, la logique vit dans `features/imports`. */
export function ImportsPage() {
  const { t } = useTranslation()

  return (
    <>
      <PageHeader
        eyebrow={t('appShell.nav.imports')}
        title={t('imports.title')}
        description={t('imports.description')}
      />
      <ImportWizard />
    </>
  )
}
