import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Button } from '@/components/ui/button'

/** Appel final (F04) : titre, sous-titre, deux boutons. */
export function FinalCtaSection() {
  const { t } = useTranslation()

  return (
    <section className="mx-auto w-full max-w-(--container-marketing) px-4 py-16 sm:px-6 sm:py-24">
      <Reveal>
        <div className="flex flex-col items-center gap-5 rounded-(--radius-lg) bg-primary/5 px-6 py-16 text-center sm:py-20">
          <h2 className="text-title font-semibold tracking-tight">
            {t('marketing.finalCta.title')}
          </h2>
          <p className="max-w-md text-base text-muted-foreground">
            {t('marketing.finalCta.subtitle')}
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg">
              <Link to="/register?next=/">
                {t('marketing.finalCta.ctaStart')}
                <ArrowRight />
              </Link>
            </Button>
            <Button asChild variant="secondary" size="lg">
              <Link to="/login?next=/">{t('marketing.finalCta.ctaLogin')}</Link>
            </Button>
          </div>
        </div>
      </Reveal>
    </section>
  )
}
