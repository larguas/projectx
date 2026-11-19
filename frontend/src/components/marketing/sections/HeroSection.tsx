import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'

import { prefersReducedMotion, Reveal } from '@/components/motion/Reveal'
import { Button } from '@/components/ui/button'
import { env } from '@/lib/env'

import { EmgCurve } from '../EmgCurve'

/**
 * Hero (F04) : photo plein cadre en noir et blanc, parallaxe discrète au
 * défilement, titre avec mot-clé en dégradé. La photo dépasse le cadre de la
 * section (`-top-[15%] h-[130%]`) pour que la translation ne laisse jamais de
 * vide ; `prefers-reduced-motion` : photo statique.
 */
export function HeroSection() {
  const { t } = useTranslation()
  const photoRef = useRef<HTMLImageElement>(null)

  // Parallaxe : la photo défile plus lentement que le contenu (rAF, passif).
  useEffect(() => {
    if (prefersReducedMotion()) return
    const node = photoRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    let frame = 0
    const apply = () => {
      frame = 0
      const offset = Math.min(window.scrollY * 0.2, 130)
      node.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const observer = new IntersectionObserver(schedule)
    observer.observe(node)
    window.addEventListener('scroll', schedule, { passive: true })
    apply()
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate flex min-h-[calc(100svh-4rem)] w-full items-center overflow-hidden bg-inverse-surface"
    >
      {/* Photo plein cadre : parallaxe + voiles de lisibilité. */}
      <img
        ref={photoRef}
        src="/photos/hero-effort.webp"
        width={2400}
        height={1350}
        alt=""
        aria-hidden="true"
        fetchPriority="high"
        decoding="async"
        className="absolute inset-x-0 -top-[15%] -z-10 h-[130%] w-full object-cover will-change-transform"
      />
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

          {/* Signature EMG : la courbe se dessine sous l'appel à l'action. */}
          <Reveal delay={320} className="w-full max-w-md lg:mx-0">
            <EmgCurve seed={7} strokeClassName="stroke-inverse-accent" className="opacity-40" />
          </Reveal>
        </div>
      </div>
    </section>
  )
}
