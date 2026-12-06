import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Button } from '@/components/ui/button'
import { marketingAuthHref, useMarketingNext } from '@/components/marketing/useMarketingNext'

/**
 * Appel final (F04) : photo plein cadre en contre-jour, titre et deux boutons.
 * Le voile sombre garantit la lisibilité du texte (tous thèmes).
 */
export function FinalCtaSection() {
  const { t } = useTranslation()
  const next = useMarketingNext()

  return (
    <section className="relative isolate w-full overflow-hidden bg-inverse-surface">
      <img
        src="/photos/cta-grip.webp"
        width={2000}
        height={1125}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="absolute inset-0 -z-10 h-full w-full object-cover opacity-70"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-inverse-surface/50" />

      <div className="mx-auto flex w-full max-w-(--container-marketing) justify-center px-4 py-20 sm:px-6 sm:py-28">
        <Reveal>
          <div className="flex flex-col items-center gap-5 text-center">
            <h2 className="text-title font-semibold tracking-tight text-inverse-foreground">
              {t('marketing.finalCta.title')}
            </h2>
            <p className="max-w-md text-base text-inverse-muted">
              {t('marketing.finalCta.subtitle')}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg" variant="volt">
                <Link to={marketingAuthHref('/register', next)}>
                  {t('marketing.finalCta.ctaStart')}
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg">
                <Link to={marketingAuthHref('/login', next)}>
                  {t('marketing.finalCta.ctaLogin')}
                </Link>
              </Button>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
