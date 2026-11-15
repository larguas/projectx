import { LegalBlock, LegalPage } from './LegalPage'

/** Conditions générales d'utilisation — modèle provisoire (F04). */
export function CguPage() {
  return (
    <LegalPage titleKey="marketing.legal.cgu.title" seoScope="cgu">
      <LegalBlock
        titleKey="marketing.legal.cgu.purposeTitle"
        textKey="marketing.legal.cgu.purposeText"
      />
      <LegalBlock titleKey="marketing.legal.cgu.useTitle" textKey="marketing.legal.cgu.useText" />
      <LegalBlock
        titleKey="marketing.legal.cgu.liabilityTitle"
        textKey="marketing.legal.cgu.liabilityText"
      />
    </LegalPage>
  )
}
