import { useTranslation } from 'react-i18next'
import { Lock, Share2, Undo2 } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { cn } from '@/lib/utils'

const POINTS = [
  { icon: Share2, titleKey: 'marketing.data.sharingTitle', textKey: 'marketing.data.sharingText' },
  {
    icon: Undo2,
    titleKey: 'marketing.data.revocableTitle',
    textKey: 'marketing.data.revocableText',
  },
  { icon: Lock, titleKey: 'marketing.data.privateTitle', textKey: 'marketing.data.privateText' },
] as const

interface DataStat {
  value: string
  label: string
}

/**
 * Visuel « ownership » (décoratif) : le flux de données entre du module dans
 * l'espace de l'utilisateur, où les points gravitent ; un seul chemin sort
 * vers le coach et il est franchi par une serrure — le partage reste explicite.
 * Animations réutilisées du bento (.bento-flow, .bento-ping, .animate-orbit) :
 * état de base statique et lisible sous `prefers-reduced-motion`.
 */
function OwnershipVisual() {
  const { t } = useTranslation()

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 440 420"
      className="mx-auto h-auto w-full max-w-96"
      focusable="false"
    >
      {/* Frontière de l'espace : anneau discret, puis le « coffre » central. */}
      <circle
        cx={230}
        cy={205}
        r={130}
        className="fill-none stroke-inverse-border"
        strokeWidth={1}
        strokeDasharray="2 6"
        opacity={0.5}
      />
      <circle
        cx={230}
        cy={205}
        r={105}
        className="fill-inverse-tile/60 stroke-inverse-border"
        strokeWidth={1.5}
      />

      {/* Points de données en orbite : tout reste dans l'espace de l'utilisateur. */}
      <g className="animate-orbit" style={{ transformOrigin: '230px 205px' }}>
        <circle cx={300} cy={205} r={4} className="fill-inverse-accent/70" />
        <circle cx={160} cy={205} r={3} className="fill-inverse-muted/60" />
      </g>

      {/* Serrure au centre : les données sont verrouillées par défaut. */}
      <g className="bento-glow">
        <path
          d="M 220 186 v -8 a 10 10 0 0 1 20 0 v 8"
          className="fill-none stroke-inverse-foreground"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <rect
          x={217}
          y={186}
          width={26}
          height={22}
          rx={5}
          className="fill-none stroke-inverse-foreground"
          strokeWidth={3}
        />
        <circle cx={230} cy={197} r={2.5} className="fill-inverse-accent" />
      </g>
      <circle
        cx={230}
        cy={197}
        r={34}
        className="bento-ping fill-none stroke-inverse-accent/50"
        strokeWidth={2}
      />
      <text
        x={230}
        y={246}
        textAnchor="middle"
        className="fill-inverse-foreground"
        fontSize={15}
        fontWeight={600}
      >
        {t('marketing.data.visual.you')}
      </text>

      {/* Module de capture (source du flux). */}
      <rect
        x={24}
        y={48}
        width={96}
        height={80}
        rx={18}
        className="fill-inverse-tile stroke-inverse-border"
        strokeWidth={1.5}
      />
      <polyline
        points="38,88 52,88 58,72 66,102 72,80 77,88 94,88"
        className="fill-none stroke-inverse-accent"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x={72} y={154} textAnchor="middle" className="fill-inverse-muted" fontSize={13}>
        {t('marketing.data.visual.module')}
      </text>

      {/* Flux module → espace : tirets en circulation. */}
      <path
        d="M 118 126 Q 130 140 150 138"
        className="fill-none stroke-inverse-border"
        strokeWidth={2}
      />
      <path
        d="M 118 126 Q 130 140 150 138"
        className="bento-flow fill-none stroke-inverse-accent"
        strokeWidth={2.5}
        strokeDasharray="5 9"
        strokeLinecap="round"
      />

      {/* Chemin vers le coach : un seul, franchi par une serrure (partage explicite). */}
      <path
        d="M 315 267 Q 348 284 372 308"
        className="fill-none stroke-inverse-border"
        strokeWidth={2}
      />
      <path
        d="M 315 267 Q 348 284 372 308"
        className="bento-flow fill-none stroke-bento-sharing"
        strokeWidth={2.5}
        strokeDasharray="5 9"
        strokeLinecap="round"
      />
      <g transform="translate(346 286)">
        <circle r={13} className="fill-inverse-surface stroke-inverse-border" strokeWidth={1.5} />
        <path
          d="M -4 -1 v -2.5 a 4 4 0 0 1 8 0 V -1"
          className="fill-none stroke-inverse-accent"
          strokeWidth={2}
          strokeLinecap="round"
        />
        <rect
          x={-6}
          y={-1}
          width={12}
          height={9}
          rx={2.5}
          className="fill-none stroke-inverse-accent"
          strokeWidth={2}
        />
      </g>

      {/* Nœud coach (destinataire, en retrait). */}
      <rect
        x={324}
        y={308}
        width={96}
        height={72}
        rx={18}
        className="fill-inverse-tile stroke-inverse-border"
        strokeWidth={1.5}
      />
      <circle
        cx={372}
        cy={334}
        r={8}
        className="fill-none stroke-inverse-muted"
        strokeWidth={2.5}
      />
      <path
        d="M 352 366 C 352 350 392 350 392 366"
        className="fill-none stroke-inverse-muted"
        strokeWidth={2.5}
        strokeLinecap="round"
      />
      <text x={372} y={404} textAnchor="middle" className="fill-inverse-muted" fontSize={13}>
        {t('marketing.data.visual.coach')}
      </text>
    </svg>
  )
}

/**
 * « Vos données vous appartiennent » (F04) : bande sombre inversée entre les
 * sections claires. Manifesto à gauche (titre accentué + trois engagements en
 * liste), visuel du flux de données à droite, ligne de chiffres en bas —
 * l'asymétrie remplace l'ancienne grille de trois cartes égales.
 */
export function DataSection() {
  const { t } = useTranslation()
  const stats = t('marketing.data.stats', { returnObjects: true }) as unknown as DataStat[]

  return (
    <section className="w-full bg-inverse-surface">
      <div className="mx-auto w-full max-w-(--container-marketing) px-4 py-16 sm:px-6 sm:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
          <Reveal>
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-3">
                <h2 className="text-title font-semibold tracking-tight text-inverse-foreground">
                  {t('marketing.data.title')}{' '}
                  <span className="text-inverse-accent">{t('marketing.data.titleAccent')}</span>
                </h2>
                <p className="max-w-prose text-base leading-relaxed text-inverse-muted">
                  {t('marketing.data.intro')}
                </p>
              </div>

              {/* Engagements en liste (remplace les trois cartes égales). */}
              <ul className="divide-y divide-inverse-border">
                {POINTS.map((point) => (
                  <li
                    key={point.titleKey}
                    className="flex items-start gap-4 py-5 first:pt-0 last:pb-0"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-inverse-accent/15 text-inverse-accent">
                      <point.icon aria-hidden="true" strokeWidth={1.75} />
                    </span>
                    <div className="flex min-w-0 flex-col gap-1 pt-0.5">
                      <h3 className="text-base font-semibold text-inverse-foreground">
                        {t(point.titleKey)}
                      </h3>
                      <p className="text-sm leading-relaxed text-inverse-muted">
                        {t(point.textKey)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>

          <Reveal delay={120}>
            <OwnershipVisual />
          </Reveal>
        </div>

        {/* Ligne de chiffres : la promesse en trois temps. */}
        <Reveal delay={200}>
          <dl className="mt-14 grid gap-8 border-t border-inverse-border pt-8 sm:grid-cols-3 sm:gap-6">
            {stats.map((stat, index) => (
              <div
                key={stat.label}
                className={cn(
                  'flex flex-col-reverse gap-1.5',
                  index > 0 && 'sm:border-l sm:border-inverse-border sm:pl-6',
                )}
              >
                <dt className="text-sm leading-snug text-inverse-muted">{stat.label}</dt>
                <dd className="text-title font-semibold tracking-tight text-inverse-accent">
                  {stat.value}
                </dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  )
}
