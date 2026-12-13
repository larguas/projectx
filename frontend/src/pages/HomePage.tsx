import { useTranslation } from 'react-i18next'

import { Seo } from '@/components/marketing/Seo'
import { env } from '@/lib/env'

import { AudiencesSection } from '@/components/marketing/sections/AudiencesSection'
import { CompatibilitySection } from '@/components/marketing/sections/CompatibilitySection'
import { DataSection } from '@/components/marketing/sections/DataSection'
import { FaqSection } from '@/components/marketing/sections/FaqSection'
import { FeaturesSection } from '@/components/marketing/sections/FeaturesSection'
import { FinalCtaSection } from '@/components/marketing/sections/FinalCtaSection'
import { HeroSection } from '@/components/marketing/sections/HeroSection'
import { HowItWorksSection } from '@/components/marketing/sections/HowItWorksSection'
import { PlatformSection } from '@/components/marketing/sections/PlatformSection'
import { PricingSection } from '@/components/marketing/sections/PricingSection'

/**
 * Page d'accueil du site vitrine (F04) : défilement vertical unique,
 * dix sections. Le layout (en-tête, pied de page) vient de MarketingLayout.
 */
export function HomePage() {
  const { t } = useTranslation()

  return (
    <>
      <Seo
        title={t('marketing.seo.home.title', { app: env.appName })}
        description={t('marketing.seo.home.description', { app: env.appName })}
      />
      <HeroSection />
      <HowItWorksSection />
      <FeaturesSection />
      <PlatformSection />
      <AudiencesSection />
      <DataSection />
      <CompatibilitySection />
      <PricingSection />
      <FaqSection />
      <FinalCtaSection />
    </>
  )
}
