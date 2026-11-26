import { LegalBlock, LegalPage } from './LegalPage'

/** Politique de confidentialité (F04, statut actualisé F20). */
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
      <LegalBlock
        titleKey="marketing.legal.privacy.conservationTitle"
        textKey="marketing.legal.privacy.conservationText"
      />
    </LegalPage>
  )
}
