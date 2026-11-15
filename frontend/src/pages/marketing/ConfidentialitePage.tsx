import { LegalBlock, LegalPage } from './LegalPage'

/** Politique de confidentialité — modèle provisoire (F04). */
export function ConfidentialitePage() {
  return (
    <LegalPage titleKey="marketing.legal.privacy.title" seoScope="privacy">
      <LegalBlock
        titleKey="marketing.legal.privacy.dataTitle"
        textKey="marketing.legal.privacy.dataText"
      />
      <LegalBlock
        titleKey="marketing.legal.privacy.sharingTitle"
        textKey="marketing.legal.privacy.sharingText"
      />
      <LegalBlock
        titleKey="marketing.legal.privacy.rightsTitle"
        textKey="marketing.legal.privacy.rightsText"
      />
    </LegalPage>
  )
}
