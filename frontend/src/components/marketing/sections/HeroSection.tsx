import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Button } from '@/components/ui/button'
import { env } from '@/lib/env'

/**
 * Plans du montage hero (F04) : photos traitées dans la même famille visuelle
 * (noir et blanc, contraste renforcé) pour former un tout unique et garantir la
 * lisibilité du texte posé dessus. Ordre = arc d'entraînement : force
 * (deadlift) → départ (course) → vitesse (sprint urbain) → puissance
 * fonctionnelle (traction). Le 1er plan sert aussi d'état statique
 * `prefers-reduced-motion` et de capture e2e. Décoratif : `alt=""`.
 */
const SLIDES = [
  '/photos/hero-deadlift.webp',
  '/photos/hero-race-start.webp',
  '/photos/hero-run.webp',
  '/photos/hero-pullup.webp',
] as const

/**
 * Hero (F04) : montage de quatre photos en fondu croisé avec zoom lent alterné
 * (Ken Burns), 6 s par plan — cf. `.hero-slide` / `.hero-dot` dans globals.css.
 * Tout est piloté en CSS : premier plan statique sous `prefers-reduced-motion`,
 * indicateurs synchronisés sans aucun timer JavaScript.
 */
export function HeroSection() {
  const { t } = useTranslation()

  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate flex min-h-[calc(100svh-4rem)] w-full items-center overflow-hidden bg-inverse-surface"
    >
      {/* Montage photo : fondu croisé + zoom lent, voiles de lisibilité par-dessus. */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 overflow-hidden">
        {SLIDES.map((src, index) => (
          <img
            key={src}
            src={src}
            width={2400}
            height={1350}
            alt=""
            loading={index === 0 ? 'eager' : 'lazy'}
            fetchPriority={index === 0 ? 'high' : 'auto'}
            decoding="async"
            className="hero-slide"
          />
        ))}
      </div>
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-inverse-surface/55" />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 -z-10 h-44 bg-gradient-to-t from-inverse-surface via-inverse-surface/35 to-transparent"
      />

      <div className="mx-auto w-full max-w-(--container-marketing) px-4 py-24 sm:px-6 lg:py-28">
        {/* Sujet photo au centre-gauche : sur grand écran, le texte occupe la
            moitié droite ; mobile d'abord, centré. */}
        <div className="flex flex-col items-center gap-7 text-center lg:ml-auto lg:max-w-2xl lg:items-start lg:text-left">
          <Reveal>
            <p className="rounded-full border border-inverse-border bg-inverse-surface/40 px-4 py-1.5 text-xs font-medium tracking-[0.16em] text-inverse-muted uppercase backdrop-blur-sm">
              {t('marketing.hero.eyebrow')}
            </p>
          </Reveal>

          <Reveal delay={80}>
            <h1
              id="hero-title"
              className="text-display font-semibold tracking-tight text-inverse-foreground"
            >
              {t('marketing.hero.titleStart')}{' '}
              <span className="text-hero-gradient">{t('marketing.hero.titleAccent')}</span>
            </h1>
          </Reveal>

          <Reveal delay={160}>
            <p className="max-w-xl text-subheading text-inverse-foreground/80">
              {t('marketing.hero.subtitle', { app: env.appName })}
            </p>
          </Reveal>

          <Reveal delay={240}>
            <div className="flex flex-wrap items-center justify-center gap-3 lg:justify-start">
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
        </div>
      </div>

      {/* Indicateurs du plan en cours (décoratifs, synchronisés en CSS). */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-5 z-10 flex justify-center gap-2"
      >
        {SLIDES.map((src) => (
          <span key={src} className="hero-dot size-1.5 rounded-full bg-inverse-foreground" />
        ))}
      </div>
    </section>
  )
}
