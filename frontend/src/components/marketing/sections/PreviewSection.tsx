import { useTranslation } from 'react-i18next'

import { Section } from '@/components/Section'
import { AppPreview } from '../AppPreview'

/** Aperçu de l'application (F04) : maquette construite avec les vrais composants. */
export function PreviewSection() {
  const { t } = useTranslation()

  return (
    <Section
      title={t('marketing.preview.title')}
      description={t('marketing.preview.intro')}
      className="mx-auto w-full max-w-(--container-marketing) px-4 py-16 sm:px-6 sm:py-24"
    >
      <AppPreview />
    </Section>
  )
}
