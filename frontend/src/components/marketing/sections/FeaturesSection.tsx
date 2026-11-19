import { useTranslation } from 'react-i18next'
import { Activity, BarChart3, Move3D, Share2, TrendingUp } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'

import { EmgCurve } from '../EmgCurve'

const FEATURES = [
  {
    icon: Activity,
    titleKey: 'marketing.features.emgTitle',
    textKey: 'marketing.features.emgText',
  },
  { icon: Move3D, titleKey: 'marketing.features.imuTitle', textKey: 'marketing.features.imuText' },
  {
    icon: BarChart3,
    titleKey: 'marketing.features.chartsTitle',
    textKey: 'marketing.features.chartsText',
  },
  {
    icon: TrendingUp,
    titleKey: 'marketing.features.progressTitle',
    textKey: 'marketing.features.progressText',
  },
  {
    icon: Share2,
    titleKey: 'marketing.features.sharingTitle',
    textKey: 'marketing.features.sharingText',
  },
] as const

/** Hauteurs relatives des barres « graphiques » (visuel décoratif). */
const BAR_HEIGHTS = [34, 52, 41, 68, 57, 82, 96] as const

/** Visuel « mouvement IMU » : point en orbite lente autour du centre. */
function ImuVisual() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto mt-4 size-32 rounded-full border border-inverse-border sm:mt-6"
    >
      <span className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-inverse-accent/50" />
      <span className="absolute inset-0 animate-orbit">
        <span className="absolute top-1/2 -left-1.5 size-3 -translate-y-1/2 rounded-full bg-inverse-accent shadow-popover" />
      </span>
    </div>
  )
}

/** Visuel « graphiques » : barres qui grandissent en cascade au chargement. */
function BarsVisual() {
  return (
    <div aria-hidden="true" className="mt-4 flex h-24 items-end gap-2 sm:mt-6">
      {BAR_HEIGHTS.map((height, index) => (
        <span
          key={index}
          className="bento-bar w-full rounded-t-sm bg-inverse-accent/70"
          style={{ height: `${height}%`, animationDelay: `${index * 90}ms` }}
        />
      ))}
    </div>
  )
}

/** Visuel « progression » : ligne ascendante tracée progressivement. */
function ProgressVisual() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 96"
      className="mt-4 h-auto w-full sm:mt-6"
      focusable="false"
    >
      <polyline
        points="0,84 36,70 72,74 108,52 144,40 180,18 200,10"
        pathLength={1}
        className="bento-draw fill-none stroke-inverse-accent"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="200" cy="10" r="4" className="fill-inverse-accent" />
    </svg>
  )
}

/** Visuel « partage » : deux cercles reliés, point de liaison pulsant. */
function SharingVisual() {
  return (
    <div aria-hidden="true" className="relative mx-auto mt-4 flex h-24 w-full items-center sm:mt-6">
      <span className="absolute left-2 size-14 rounded-full border border-inverse-border" />
      <span className="absolute right-2 size-14 rounded-full border border-inverse-border" />
      <span className="animate-pulse-soft absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-inverse-accent" />
    </div>
  )
}

/** Visuel par tuile : la première (EMG) porte la vraie courbe animée. */
function FeatureVisual({ index }: { index: number }) {
  switch (index) {
    case 0:
      return (
        <EmgCurve seed={3} strokeClassName="stroke-inverse-accent" className="mt-4 opacity-90" />
      )
    case 1:
      return <ImuVisual />
    case 2:
      return <BarsVisual />
    case 3:
      return <ProgressVisual />
    default:
      return <SharingVisual />
  }
}

/**
 * Fonctionnalités (F04) : grille « bento » sur bande sombre inversée
 * (ancre « Produit »). Les visuels sont décoratifs et animés ; le sens est
 * porté par les textes. `prefers-reduced-motion` : animations neutralisées.
 */
export function FeaturesSection() {
  const { t } = useTranslation()

  return (
    <section id="produit" tabIndex={-1} className="w-full scroll-mt-20 bg-inverse-surface">
      <div className="mx-auto flex w-full max-w-(--container-marketing) flex-col gap-6 px-4 py-16 sm:px-6 sm:py-24">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 className="text-heading font-semibold tracking-tight text-inverse-foreground">
              {t('marketing.features.title')}
            </h2>
            <p className="max-w-prose text-sm text-inverse-muted">
              {t('marketing.features.intro')}
            </p>
          </div>
        </header>

        {/* Bento : la tuile EMG s'étale (courbe), les autres se répartissent. */}
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, index) => (
            <li key={feature.titleKey} className={index === 0 ? 'sm:col-span-2' : undefined}>
              <Reveal delay={(index % 3) * 80}>
                <div className="flex h-full flex-col gap-3 rounded-(--radius-lg) border border-inverse-border bg-inverse-tile p-6 transition-transform duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-1">
                  <span className="flex size-11 items-center justify-center rounded-full bg-inverse-accent/15 text-inverse-accent">
                    <feature.icon aria-hidden="true" />
                  </span>
                  <h3 className="text-lg font-semibold text-inverse-foreground">
                    {t(feature.titleKey)}
                  </h3>
                  <p className="text-sm leading-relaxed text-inverse-muted">{t(feature.textKey)}</p>
                  <FeatureVisual index={index} />
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
