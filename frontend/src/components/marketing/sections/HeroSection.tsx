import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Button } from '@/components/ui/button'
import { env } from '@/lib/env'

import { EmgCurve } from '../EmgCurve'

/** Hero (F04) : grand titre, sous-titre, deux boutons, courbe EMG animée. */
export function HeroSection() {
  const { t } = useTranslation()

  return (
    <section
      aria-labelledby="hero-title"
      className="mx-auto flex w-full max-w-(--container-marketing) flex-col items-center gap-8 px-4 pb-16 pt-20 text-center sm:px-6 sm:pb-24 sm:pt-28"
    >
      <Reveal>
        <h1 id="hero-title" className="text-display font-semibold tracking-tight">
          {t('marketing.hero.title')}
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-subheading text-muted-foreground">
          {t('marketing.hero.subtitle', { app: env.appName })}
        </p>
      </Reveal>

      <Reveal delay={100}>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="lg">
            <Link to="/register?next=/">
              {t('marketing.hero.ctaStart')}
              <ArrowRight />
            </Link>
          </Button>
          <Button asChild variant="secondary" size="lg">
            <Link to="/login?next=/">{t('marketing.hero.ctaLogin')}</Link>
          </Button>
        </div>
      </Reveal>

      {/* Courbe décorative : le sens est porté par les textes de la page. */}
      <Reveal delay={200} className="mt-4 w-full">
        <EmgCurve seed={7} />
      </Reveal>
    </section>
  )
}
