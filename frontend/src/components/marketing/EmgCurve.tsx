import { useMemo } from 'react'
import type { CSSProperties } from 'react'

import { cn } from '@/lib/utils'

const WIDTH = 720
const HEIGHT = 180
const MID = HEIGHT / 2
/** Amplitude maximale (marge de sécurité en haut/bas). */
const AMP = MID - 16
/** Part du tracé estompée vers la ligne de base aux bords (mode `live`) :
 *    elle rend la jonction entre les deux copies invisibles. */
const EDGE_FADE = 0.14

interface EmgCurveProps {
  /** Graine déterministe : même signal à chaque rendu (pas d'aléatoire visible au re-render). */
  seed?: number
  className?: string
  /** Classe de couleur du tracé (défaut : l'accent ; sections sombres : `stroke-inverse-accent`). */
  strokeClassName?: string
  /** Teinte de la zone sous la courbe (défaut : accent principal à 10 %). */
  areaClassName?: string
  /**
   * Signal « en direct » : le tracé défile en continu (deux copies bouclées en
   * translation, cf. `.emg-live` dans globals.css) au lieu d'être tracé une
   * fois au chargement. Les bords du signal sont estompés pour que la boucle
   * soit sans couture.
   */
  live?: boolean
}

/** PRNG déterministe (mulberry32) : la courbe est stable entre les rendus. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Point échantillonné du signal : position SVG + enveloppe d'activité relative. */
interface SignalSample {
  x: number
  /** Ordonnée SVG (bornée à la zone de tracé). */
  y: number
  /** Enveloppe d'activité relative, bornée 0…1 (avant estompage des bords). */
  activity: number
}

/**
 * Échantillonne un signal de type EMG : silence relatif ponctué de « bursts »
 * d'activité (enveloppe gaussienne) portés par une oscillation rapide et du
 * jitter — sans aucune donnée réelle, purement illustratif. Source unique des
 * points du tracé ET des valeurs exposées par `buildEmgSamples` (pas de
 * duplication entre rendu et infobulles).
 */
function sampleSignal(seed: number, fadeEdges = false): SignalSample[] {
  const rand = mulberry32(seed)

  // Paquets d'activité : centre, largeur, amplitude relative.
  const bumps: Array<{ center: number; width: number; amp: number }> = []
  let cursor = rand() * WIDTH * 0.12
  while (cursor < WIDTH) {
    if (rand() > 0.35) {
      bumps.push({
        center: cursor + rand() * 40,
        width: 26 + rand() * 48,
        amp: 0.5 + rand() * 0.5,
      })
    }
    cursor += 60 + rand() * 90
  }

  const samples: SignalSample[] = []
  for (let x = 0; x <= WIDTH; x += 3) {
    let envelope = 0
    for (const bump of bumps) {
      const d = (x - bump.center) / bump.width
      envelope += bump.amp * Math.exp(-d * d)
    }
    envelope = Math.min(envelope, 1)

    const carrier = Math.sin(x * 0.52 + seed) * 0.65 + Math.sin(x * 1.9 + seed * 2) * 0.35
    const jitter = (rand() - 0.5) * 0.7
    const baseline = (rand() - 0.5) * 1.6 // micro-bruit même au repos

    let y = MID - envelope * AMP * (carrier + jitter) + baseline

    if (fadeEdges) {
      // Ramène le signal vers la ligne de base aux deux extrémités (rampe
      // cosinus) : la copie adjacente se raccorde sans saut visible.
      const edge = Math.min(x, WIDTH - x) / (WIDTH * EDGE_FADE)
      if (edge < 1) {
        const ramp = 0.5 - 0.5 * Math.cos(Math.PI * edge)
        y = MID + (y - MID) * ramp
      }
    }

    samples.push({ x, y: Math.min(HEIGHT - 4, Math.max(4, y)), activity: envelope })
  }
  return samples
}

/** Tracé + zone du signal, dérivés des échantillons (sortie inchangée). */
function buildSignal(seed: number, fadeEdges = false): { line: string; area: string } {
  const points = sampleSignal(seed, fadeEdges).map(({ x, y }) => `${x} ${y.toFixed(1)}`)
  const line = `M ${points.join(' L ')}`
  const area = `${line} L ${WIDTH} ${HEIGHT} L 0 ${HEIGHT} Z`
  return { line, area }
}

/** Point du signal exposé aux infobulles : position + activité relative. */
export interface EmgSamplePoint {
  /** Position horizontale dans le viewBox du signal (0…720, pas de 3). */
  x: number
  /** Enveloppe d'activité relative à cet endroit, bornée 0…1. */
  activity: number
}

/**
 * Échantillons déterministes du signal illustratif pour une graine : même
 * source que le tracé rendu (le rendu interne reste inchangé). L'activité est
 * l'enveloppe du signal — indépendante de l'estompage des bords, donc identique
 * au rendu live.
 */
export function buildEmgSamples(seed: number): EmgSamplePoint[] {
  return sampleSignal(seed, false).map(({ x, activity }) => ({ x, activity }))
}

/** Tracé + zone d'une copie du signal (réutilisé par les deux copies en mode live). */
function SignalCopy({
  line,
  area,
  strokeClassName,
  areaClassName,
}: {
  line: string
  area: string
  strokeClassName: string
  areaClassName: string
}) {
  return (
    <>
      <path d={area} className={areaClassName} />
      <path
        d={line}
        className={cn('fill-none', strokeClassName)}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  )
}

/**
 * Courbe EMG animée en SVG (F04) : tracé progressif au chargement, zone
 * discrète sous la courbe. En mode `live`, le signal défile en continu
 * (oscilloscope) au lieu d'être dessiné une fois. Décorative (`aria-hidden`)
 * : le sens est porté par les textes de la page. `prefers-reduced-motion` :
 * rendu statique (les animations sont neutralisées dans globals.css).
 */
export function EmgCurve({
  seed = 7,
  className,
  strokeClassName = 'stroke-primary',
  areaClassName = 'fill-primary/10',
  live = false,
}: EmgCurveProps) {
  const { line, area } = useMemo(() => buildSignal(seed, live), [seed, live])

  if (live) {
    return (
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className={cn('block h-auto w-full overflow-hidden', className)}
        style={{ '--emg-shift': `${-WIDTH}px` } as CSSProperties}
        aria-hidden="true"
        focusable="false"
      >
        {/* Deux copies côte à côte : le groupe translate d'une largeur, la
            boucle est donc continue et sans saut. Le défilement se met en
            pause au survol/focus de la tuile bento qui l'héberge (F04) : le
            réticule lit alors la phase figée pour afficher la valeur exacte
            sous le curseur. */}
        <g className="emg-live group-hover/bento:[animation-play-state:paused] group-focus-within/bento:[animation-play-state:paused]">
          <SignalCopy
            line={line}
            area={area}
            strokeClassName={strokeClassName}
            areaClassName={areaClassName}
          />
          <g transform={`translate(${WIDTH} 0)`}>
            <SignalCopy
              line={line}
              area={area}
              strokeClassName={strokeClassName}
              areaClassName={areaClassName}
            />
          </g>
        </g>
      </svg>
    )
  }

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className={cn('block h-auto w-full', className)}
      aria-hidden="true"
      focusable="false"
    >
      <path d={area} className={areaClassName} />
      <path
        d={line}
        pathLength={1}
        className={cn('emg-curve-line fill-none', strokeClassName)}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
