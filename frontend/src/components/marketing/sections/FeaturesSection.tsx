import { useTranslation } from 'react-i18next'
import { Activity, BarChart3, Move3D, Share2, TrendingUp } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { cn } from '@/lib/utils'

import { EmgCurve } from '../EmgCurve'

/**
 * Chaque métrique porte sa propre teinte (`--bento-*`, tokens.css) : l'EMG
 * garde l'accent de marque, les autres reprennent la palette des graphiques du
 * thème sombre. Le visuel animé de chaque tuile est coloré dans la même tonalité.
 */
const FEATURES = [
  {
    icon: Activity,
    titleKey: 'marketing.features.emgTitle',
    textKey: 'marketing.features.emgText',
    chipClass: 'bg-bento-emg/15 text-bento-emg',
  },
  {
    icon: Move3D,
    titleKey: 'marketing.features.imuTitle',
    textKey: 'marketing.features.imuText',
    chipClass: 'bg-bento-imu/15 text-bento-imu',
  },
  {
    icon: BarChart3,
    titleKey: 'marketing.features.chartsTitle',
    textKey: 'marketing.features.chartsText',
    chipClass: 'bg-bento-charts/15 text-bento-charts',
  },
  {
    icon: TrendingUp,
    titleKey: 'marketing.features.progressTitle',
    textKey: 'marketing.features.progressText',
    chipClass: 'bg-bento-progress/15 text-bento-progress',
  },
  {
    icon: Share2,
    titleKey: 'marketing.features.sharingTitle',
    textKey: 'marketing.features.sharingText',
    chipClass: 'bg-bento-sharing/15 text-bento-sharing',
  },
] as const

/** Hauteurs relatives des barres « graphiques » (visuel décoratif). */
const BAR_HEIGHTS = [34, 52, 41, 68, 57, 82, 96] as const

/** Hauteurs de la jauge d'activité du visuel EMG (décorative, sans échelle). */
const METER_HEIGHTS = [40, 72, 55, 90, 65] as const

/**
 * Visuel « signal » : point pulsant + jauge d'activité en respiration, au-dessus
 * de la courbe EMG défilante en continu (effet oscilloscope).
 */
function EmgLiveVisual() {
  return (
    <div aria-hidden="true" className="mt-4 flex flex-col gap-3 sm:mt-6">
      <div className="flex items-center justify-between">
        <span className="animate-pulse-soft size-2 rounded-full bg-bento-emg" />
        <div className="flex h-5 items-end gap-1">
          {METER_HEIGHTS.map((height, index) => (
            <span
              key={index}
              className="bento-bar-live w-1.5 rounded-full bg-bento-emg/70"
              style={{
                height: `${height}%`,
                animationDuration: `${1.6 + (index % 3) * 0.4}s`,
                animationDelay: `${-index * 0.35}s`,
              }}
            />
          ))}
        </div>
      </div>
      <EmgCurve
        live
        seed={3}
        strokeClassName="stroke-bento-emg"
        areaClassName="fill-bento-emg/15"
        className="opacity-90"
      />
    </div>
  )
}

/** Visuel « mouvement IMU » : capteur en orbite avec traînée, sur cibles concentriques. */
function ImuVisual() {
  return (
    <svg
      aria-hidden="true"
      viewBox="-60 -60 120 120"
      className="mx-auto mt-4 size-36 sm:mt-6"
      focusable="false"
    >
      {/* Cibles concentriques, en s'estompant vers le centre. */}
      <circle r={58} className="fill-none stroke-inverse-border" strokeWidth={1.5} />
      <circle r={38} className="fill-none stroke-inverse-border" opacity={0.6} strokeWidth={1} />
      <circle r={18} className="fill-none stroke-inverse-border" opacity={0.4} strokeWidth={1} />
      <circle r={2.5} className="fill-bento-imu/60" />
      {/* Groupe en orbite (cf. .animate-orbit) : le point capteur entraîne sa
          traînée — les arcs sont tracés derrière lui, dans le sens du mouvement.
          Le halo néon teal suit le capteur (cf. .bento-glow). */}
      <g className="animate-orbit bento-glow bento-glow-imu">
        <path
          d="M -24.5 52.6 A 58 58 0 0 1 -57.9 2"
          className="fill-none stroke-bento-imu/35"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <path
          d="M -44.4 37.3 A 58 58 0 0 1 -57.9 2"
          className="fill-none stroke-bento-imu/70"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <circle cx={-58} cy={0} r={8} className="fill-bento-imu/25" />
        <circle cx={-58} cy={0} r={4} className="fill-bento-imu" />
      </g>
    </svg>
  )
}

/** Visuel « graphiques » : barres en respiration continue, déphasées, sur grille discrète. */
function BarsVisual() {
  return (
    <div aria-hidden="true" className="relative mt-4 h-24 sm:mt-6">
      {/* Grille de repère, quasi invisible. */}
      <div className="absolute inset-x-0 top-1/3 border-t border-inverse-border" />
      <div className="absolute inset-x-0 top-2/3 border-t border-inverse-border" />
      <div className="flex h-full items-end gap-2">
        {BAR_HEIGHTS.map((height, index) => (
          <span
            key={index}
            className={cn(
              'bento-bar-live w-full rounded-t-sm bg-bento-charts/60',
              // La barre la plus haute est pleine de teinte : point focal halé.
              index === BAR_HEIGHTS.length - 1 && 'bento-glow bento-glow-charts bg-bento-charts',
            )}
            style={{
              height: `${height}%`,
              animationDuration: `${2.4 + (index % 4) * 0.5}s`,
              animationDelay: `${-index * 0.7}s`,
            }}
          />
        ))}
      </div>
    </div>
  )
}

/** Visuel « progression » : courbe ascendante tracée, zone ombrée, impulsion qui la parcourt. */
function ProgressVisual() {
  const points = '0,84 36,70 72,74 108,52 144,40 180,18 200,10'

  return (
    <svg
      aria-hidden="true"
      viewBox="-2 -2 214 104"
      className="mt-4 h-auto w-full sm:mt-6"
      focusable="false"
    >
      {/* Zone sous la courbe : ancre visuelle de la tendance. */}
      <path
        d={`M ${points.replaceAll(',', ' ')} L 200 96 L 0 96 Z`}
        className="fill-bento-progress/15"
      />
      <polyline
        points={points}
        pathLength={1}
        className="bento-draw fill-none stroke-bento-progress"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Impulsion lumineuse qui parcourt la courbe, en boucle. */}
      <polyline
        points={points}
        pathLength={1}
        className="bento-pulse fill-none stroke-inverse-foreground"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Point d'arrivée + halo pulsant, halés de la teinte progression. */}
      <g className="bento-glow bento-glow-progress">
        <circle cx="200" cy="10" r="4" className="fill-bento-progress" />
        <circle
          cx="200"
          cy="10"
          r="4"
          className="bento-ping fill-none stroke-bento-progress"
          strokeWidth={2}
        />
      </g>
    </svg>
  )
}

/** Visuel « partage » : deux nœuds reliés, flux de tirets en circulation, halo d'arrivée. */
function SharingVisual() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 96"
      className="mt-4 h-auto w-full sm:mt-6"
      focusable="false"
    >
      {/* Lien de base + flux animé qui le parcourt. */}
      <line x1={44} y1={48} x2={156} y2={48} className="stroke-inverse-border" strokeWidth={2} />
      <line
        x1={44}
        y1={48}
        x2={156}
        y2={48}
        className="bento-flow stroke-bento-sharing"
        strokeWidth={2.5}
        strokeDasharray="5 9"
        strokeLinecap="round"
      />
      {/* Nœud émetteur. */}
      <circle
        cx={28}
        cy={48}
        r={16}
        className="fill-none stroke-inverse-border"
        strokeWidth={1.5}
      />
      <circle cx={28} cy={48} r={5} className="fill-bento-sharing/70" />
      {/* Nœud récepteur + halo d'arrivée, halés de la teinte partage. */}
      <circle
        cx={172}
        cy={48}
        r={16}
        className="fill-none stroke-inverse-border"
        strokeWidth={1.5}
      />
      <g className="bento-glow bento-glow-sharing">
        <circle cx={172} cy={48} r={5} className="fill-bento-sharing" />
        <circle
          cx={172}
          cy={48}
          r={8}
          className="bento-ping fill-none stroke-bento-sharing"
          strokeWidth={2}
        />
      </g>
    </svg>
  )
}

/** Visuel par tuile : la première (EMG) porte le signal défilant en continu. */
function FeatureVisual({ index }: { index: number }) {
  switch (index) {
    case 0:
      return <EmgLiveVisual />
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
                  <span
                    className={cn(
                      'flex size-11 items-center justify-center rounded-full',
                      feature.chipClass,
                    )}
                  >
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
