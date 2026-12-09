import { cn } from '@/lib/utils'

/**
 * Anneau d'activité (style Apple Watch) piloté par un token CSS : piste
 * translucide + arc de progression à la teinte `accentVar` (ex. `--chart-1`,
 * `--success`). Décoratif (`aria-hidden`) — la valeur reste portée par le
 * contenu sémantique de la carte. `fraction` bornée à 0..1.
 */
export function ActivityRing({
  fraction,
  accentVar,
  className,
}: {
  /** Progression 0..1 (bornée). */
  fraction: number
  /** Référence de token de la teinte (jamais de couleur en dur). */
  accentVar: string
  className?: string
}) {
  const radius = 20
  const circumference = 2 * Math.PI * radius
  const pct = Math.min(1, Math.max(0, fraction))
  return (
    <svg viewBox="0 0 48 48" className={cn('size-14 shrink-0', className)} aria-hidden="true">
      <circle
        cx="24"
        cy="24"
        r={radius}
        fill="none"
        strokeWidth={5}
        style={{ stroke: `color-mix(in oklab, var(${accentVar}) 22%, transparent)` }}
      />
      {pct > 0 ? (
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          strokeWidth={5}
          strokeLinecap="round"
          style={{ stroke: `var(${accentVar})` }}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct)}
          transform="rotate(-90 24 24)"
        />
      ) : null}
    </svg>
  )
}
