import { useLayoutEffect, useRef, useState } from 'react'
import type { FocusEvent as ReactFocusEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Activity, BarChart3, Move3D, Share2, TrendingUp } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { cn } from '@/lib/utils'

import { buildEmgSamples, EmgCurve } from '../EmgCurve'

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
    focusRingClass: 'focus-visible:ring-bento-emg',
    detail: {
      line1Key: 'marketing.features.emgDetailLine1',
      line2Key: 'marketing.features.emgDetailLine2',
      statKey: 'marketing.features.emgDetailStat',
    },
  },
  {
    icon: Move3D,
    titleKey: 'marketing.features.imuTitle',
    textKey: 'marketing.features.imuText',
    chipClass: 'bg-bento-imu/15 text-bento-imu',
    focusRingClass: 'focus-visible:ring-bento-imu',
    detail: {
      line1Key: 'marketing.features.imuDetailLine1',
      line2Key: 'marketing.features.imuDetailLine2',
      statKey: 'marketing.features.imuDetailStat',
    },
  },
  {
    icon: BarChart3,
    titleKey: 'marketing.features.chartsTitle',
    textKey: 'marketing.features.chartsText',
    chipClass: 'bg-bento-charts/15 text-bento-charts',
    focusRingClass: 'focus-visible:ring-bento-charts',
    detail: {
      line1Key: 'marketing.features.chartsDetailLine1',
      line2Key: 'marketing.features.chartsDetailLine2',
      statKey: 'marketing.features.chartsDetailStat',
    },
  },
  {
    icon: TrendingUp,
    titleKey: 'marketing.features.progressTitle',
    textKey: 'marketing.features.progressText',
    chipClass: 'bg-bento-progress/15 text-bento-progress',
    focusRingClass: 'focus-visible:ring-bento-progress',
    detail: {
      line1Key: 'marketing.features.progressDetailLine1',
      line2Key: 'marketing.features.progressDetailLine2',
      statKey: 'marketing.features.progressDetailStat',
    },
  },
  {
    icon: Share2,
    titleKey: 'marketing.features.sharingTitle',
    textKey: 'marketing.features.sharingText',
    chipClass: 'bg-bento-sharing/15 text-bento-sharing',
    focusRingClass: 'focus-visible:ring-bento-sharing',
    detail: {
      line1Key: 'marketing.features.sharingDetailLine1',
      line2Key: 'marketing.features.sharingDetailLine2',
      statKey: 'marketing.features.sharingDetailStat',
    },
  },
] as const

/**
 * ——— Données illustratives : source unique (F04) ———
 * Les trois graphiques bento RENDENT ces tableaux et leurs infobulles y LISENT
 * les valeurs affichées : aucune duplication entre le visuel et le réticule.
 */

/** Signal EMG illustratif (seed 3, comme le rendu) : mêmes échantillons que le tracé. */
const EMG_SAMPLES = buildEmgSamples(3)
/** Bord droit du viewBox du signal (= « maintenant » du signal défilant). */
const EMG_VIEW_WIDTH = EMG_SAMPLES[EMG_SAMPLES.length - 1].x
/** Fenêtre temporelle illustrative lisible sur le signal, en secondes. */
const EMG_WINDOW_SECONDS = 30

/** Barres « graphiques » : semaines 1→7. Les hauteurs rendues sont exactement
 *  ces valeurs (en %) : proportions inchangées par rapport à l'ancienne liste. */
const BAR_DATA = [
  { week: 1, value: 34 },
  { week: 2, value: 52 },
  { week: 3, value: 41 },
  { week: 4, value: 68 },
  { week: 5, value: 57 },
  { week: 6, value: 82 },
  { week: 7, value: 96 },
] as const
/** Pic de la série : référence relative des infobulles barres. */
const BAR_VALUE_MAX = Math.max(...BAR_DATA.map((bar) => bar.value))

/** Courbe « progression » : mêmes coordonnées que le tracé d'origine ; la chaîne
 *  `points` et la zone ombrée sont dérivées de ce tableau (sortie identique). */
const PROGRESS_COORDS = '0,84 36,70 72,74 108,52 144,40 180,18 200,10' as const
const PROGRESS_POINTS: readonly { x: number; y: number }[] = PROGRESS_COORDS.split(' ').map(
  (pair) => {
    const [xRaw, yRaw] = pair.split(',')
    return { x: Number(xRaw), y: Number(yRaw) }
  },
)
const PROGRESS_X_MAX = Math.max(...PROGRESS_POINTS.map((point) => point.x))
const PROGRESS_Y_MIN = Math.min(...PROGRESS_POINTS.map((point) => point.y))
const PROGRESS_Y_MAX = Math.max(...PROGRESS_POINTS.map((point) => point.y))

/** Hauteurs de la jauge d'activité du visuel EMG (décorative, sans échelle). */
const METER_HEIGHTS = [40, 72, 55, 90, 65] as const

/** Tuiles à réticule + infobulle (F04) : EMG, barres, progression. IMU et
 *  partage conservent le panneau de détails texte existant. */
type GraphKind = 'emg' | 'bars' | 'progress'

interface GraphTile {
  kind: GraphKind
  /** Teinte du réticule (token `--bento-*`). */
  crosshairClass: string
  /** Teinte de l'étiquette de l'infobulle. */
  accentTextClass: string
}

const GRAPH_TILES: Record<number, GraphTile | undefined> = {
  0: { kind: 'emg', crosshairClass: 'bg-bento-emg', accentTextClass: 'text-bento-emg' },
  2: { kind: 'bars', crosshairClass: 'bg-bento-charts', accentTextClass: 'text-bento-charts' },
  3: {
    kind: 'progress',
    crosshairClass: 'bg-bento-progress',
    accentTextClass: 'text-bento-progress',
  },
}

/** Position par défaut du réticule au focus clavier (~60 % de la largeur). */
const DEFAULT_HOVER_RATIO = 0.6
/** Marge latérale (px) du clamping de l'infobulle dans la tuile. */
const TOOLTIP_EDGE_PAD = 8

/** Pause des animations du visuel au survol/focus de la tuile bento : le
 *  réticule lit alors un état figé (mêmes déclencheurs que l'infobulle). */
const BENTO_PAUSE =
  'group-hover/bento:[animation-play-state:paused] group-focus-within/bento:[animation-play-state:paused]'

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Visuel « signal » : point pulsant + jauge d'activité en respiration, au-dessus
 * de la courbe EMG défilante en continu (effet oscilloscope). Jauge et courbe se
 * mettent en pause au survol/focus de la tuile bento (F04) pour le réticule.
 */
function EmgLiveVisual() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="animate-pulse-soft size-2 rounded-full bg-bento-emg" />
        <div className="flex h-5 items-end gap-1">
          {METER_HEIGHTS.map((height, index) => (
            <span
              key={index}
              className={cn('bento-bar-live w-1.5 rounded-full bg-bento-emg/70', BENTO_PAUSE)}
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
    <svg aria-hidden="true" viewBox="-60 -60 120 120" className="mx-auto size-36" focusable="false">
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
    <div aria-hidden="true" className="relative h-24">
      {/* Grille de repère, quasi invisible. */}
      <div className="absolute inset-x-0 top-1/3 border-t border-inverse-border" />
      <div className="absolute inset-x-0 top-2/3 border-t border-inverse-border" />
      <div className="flex h-full items-end gap-2">
        {BAR_DATA.map((bar, index) => (
          <span
            key={bar.week}
            className={cn(
              'bento-bar-live w-full rounded-t-sm bg-bento-charts/60',
              // La barre la plus haute est pleine de teinte : point focal halé.
              index === BAR_DATA.length - 1 && 'bento-glow bento-glow-charts bg-bento-charts',
              BENTO_PAUSE,
            )}
            style={{
              height: `${bar.value}%`,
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
  // Chaîne de points dérivée du tableau source (sortie identique au tracé d'origine).
  const points = PROGRESS_POINTS.map(({ x, y }) => `${x},${y}`).join(' ')

  return (
    <svg aria-hidden="true" viewBox="-2 -2 214 104" className="h-auto w-full" focusable="false">
      {/* Zone sous la courbe : ancre visuelle de la tendance. */}
      <path
        d={`M ${points.replaceAll(',', ' ')} L ${PROGRESS_X_MAX} 96 L 0 96 Z`}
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
        className={cn('bento-pulse fill-none stroke-inverse-foreground', BENTO_PAUSE)}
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
    <svg aria-hidden="true" viewBox="0 0 200 96" className="h-auto w-full" focusable="false">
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

/** Position du réticule en px dans la zone de la tuile. */
interface GraphHoverPos {
  x: number
  width: number
  /** Phase du défilement EMG à l'instant figé (px, 0…720) : garantit que
   *  l'infobulle lit l'échantillon VISIBLE sous le curseur. 0 sans animation
   *  (reduced-motion) ou hors tuile EMG. */
  emgOffset: number
}

/**
 * Phase courante du défilement du signal EMG : à la pause au survol, l'échantillon
 * visible en abscisse p est celui de `p + phase` (les deux copies bouclées sont
 * identiques). Sans animation — reduced-motion, ou jsdom sans layout — le groupe
 * est à sa position d'origine → 0.
 */
function readEmgOffset(root: HTMLElement): number {
  const group = root.querySelector<SVGGElement>('.emg-live')
  if (group === null || typeof DOMMatrix === 'undefined') return 0
  const transform = getComputedStyle(group).transform
  if (transform === 'none' || transform === '') return 0
  try {
    const tx = new DOMMatrix(transform).m41
    return ((-tx % EMG_VIEW_WIDTH) + EMG_VIEW_WIDTH) % EMG_VIEW_WIDTH
  } catch {
    return 0
  }
}

/**
 * Réticule + infobulle d'une tuile graphique bento (F04).
 * - Souris : suit le pointeur (pointerenter/pointermove) ; masqué au départ.
 * - Tactile : un tap épingule l'infobulle à la position touchée, un second tap
 *   la retire (le « sticky hover » tactile ne suffit pas sur tous les navigateurs).
 * - Clavier : au focus, position par défaut (~60 % de la largeur) ; masquée au blur.
 * Le départ du pointeur remet la position à zéro (sauf bouton encore focusé ou
 * épingle tactile active) : un focus clavier « frais » repart donc du défaut.
 * La visibilité souris/focus est portée par les classes `group-hover/bento:` /
 * `group-focus-within/bento:` (même mécanisme que le panneau IMU/partage) ;
 * l'épingle tactile ajoute `opacity-100` en complément.
 * À chaque début de session, la phase du défilement EMG est lue une fois : le
 * signal étant figé pendant la session, l'infobulle lit bien l'échantillon visible.
 */
function useGraphHover(t: TFunction) {
  const [pos, setPos] = useState<GraphHoverPos | null>(null)
  const [pinned, setPinned] = useState(false)
  const tipRef = useRef<HTMLSpanElement | null>(null)
  const [tipWidth, setTipWidth] = useState(0)

  // Largeur réelle de l'infobulle (contenu variable) pour borner le clamping.
  useLayoutEffect(() => {
    const tip = tipRef.current
    if (tip !== null) setTipWidth(tip.clientWidth)
  }, [pos, t])

  function positionFromPointer(e: ReactPointerEvent<HTMLButtonElement>): GraphHoverPos {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: clamp(e.clientX - rect.left, 0, rect.width),
      width: rect.width,
      emgOffset: readEmgOffset(e.currentTarget),
    }
  }

  return {
    pos,
    pinned,
    tipRef,
    tipWidth,
    onPointerEnter: (e: ReactPointerEvent<HTMLButtonElement>) => setPos(positionFromPointer(e)),
    onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => {
      // Tactile : le glissement n'a de sens qu'après un tap épinglant.
      if (e.pointerType === 'touch' && !pinned) return
      const rect = e.currentTarget.getBoundingClientRect()
      if (rect.width <= 0) return
      // Lecture synchrone : `currentTarget` n'est plus valide une fois le
      // handler terminé (React le met à null), pas dans l'updater d'état.
      const offset = readEmgOffset(e.currentTarget)
      setPos((current) => ({
        x: clamp(e.clientX - rect.left, 0, rect.width),
        width: rect.width,
        // Phase figée à l'entrée : le défilement est en pause pendant la session.
        emgOffset: current?.emgOffset ?? offset,
      }))
    },
    onPointerLeave: (e: ReactPointerEvent<HTMLButtonElement>) => {
      // Tactile : le pointerleave suit la levée du doigt — une épingle active
      // doit survivre (le second tap la retire).
      if (e.pointerType === 'touch' && pinned) return
      // Bouton encore focusé : l'infobulle reste affichée via
      // `group-focus-within`, on garde donc sa position.
      if (e.currentTarget === document.activeElement) return
      setPos(null)
    },
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.pointerType !== 'touch') return
      const rect = e.currentTarget.getBoundingClientRect()
      if (rect.width <= 0) return
      if (pinned) {
        // Le premier tap a focusé le bouton : sans blur, `group-focus-within`
        // laisserait l'infobulle affichée après le dé-épinglage.
        e.currentTarget.blur()
        setPinned(false)
        return
      }
      // Focus explicite : fige le défilement via `group-focus-within` même sur
      // les plateformes où un tap ne met pas en focus un bouton (iOS).
      e.currentTarget.focus()
      setPos(positionFromPointer(e))
      setPinned(true)
    },
    onPointerCancel: () => setPinned(false),
    onFocus: (e: ReactFocusEvent<HTMLButtonElement>) => {
      const rect = e.currentTarget.getBoundingClientRect()
      // Lecture synchrone de la phase : le défilement vient de se figer sur cet
      // instant, et `currentTarget` n'est plus valide dans l'updater d'état.
      const offset = readEmgOffset(e.currentTarget)
      // Premier focus (clavier) : position par défaut ~60 % ; un survol ou un tap
      // déjà actif garde sa position.
      setPos((current) => ({
        x: current?.x ?? rect.width * DEFAULT_HOVER_RATIO,
        width: rect.width > 0 ? rect.width : (current?.width ?? 0),
        emgOffset: offset,
      }))
    },
    onBlur: () => setPinned(false),
  }
}

/**
 * Contenu de l'infobulle pour une position (ratio 0…1 dans la tuile). Lit les
 * tableaux source unique ci-dessus : EMG en continu, barres et progression avec
 * accroche au point le plus proche. Valeurs relatives uniquement (« Ex. »).
 */
function graphTooltipContent(
  kind: GraphKind,
  ratio: number,
  emgOffset: number,
  t: TFunction,
): { label: string; value: string } {
  if (kind === 'emg') {
    const viewX = clamp(ratio * EMG_VIEW_WIDTH, 0, EMG_VIEW_WIDTH)
    const step = EMG_SAMPLES[1].x - EMG_SAMPLES[0].x
    // Le signal défile : à l'instant figé, l'échantillon VISIBLE en `viewX` est
    // celui de `viewX + phase`. Sans animation (reduced-motion), phase = 0.
    const visibleX = (viewX + emgOffset) % EMG_VIEW_WIDTH
    const index = clamp(Math.round(visibleX / step), 0, EMG_SAMPLES.length - 1)
    const sample = EMG_SAMPLES[index]
    // L'extrémité droite du signal défilant est le « maintenant ».
    const secondsAgo = Math.round(((EMG_VIEW_WIDTH - viewX) / EMG_VIEW_WIDTH) * EMG_WINDOW_SECONDS)
    return {
      label: t('marketing.features.emgTooltipTime', { seconds: secondsAgo }),
      value: t('marketing.features.emgTooltipActivity', {
        value: Math.round(sample.activity * 100),
      }),
    }
  }

  if (kind === 'bars') {
    const index = clamp(Math.floor(ratio * BAR_DATA.length), 0, BAR_DATA.length - 1)
    const bar = BAR_DATA[index]
    return {
      label: t('marketing.features.barsTooltipLabel', { week: bar.week }),
      value: t('marketing.features.barsTooltipValue', {
        value: Math.round((bar.value / BAR_VALUE_MAX) * 100),
      }),
    }
  }

  // Progression : accroche au point de la courbe le plus proche du curseur.
  const viewX = clamp(ratio * PROGRESS_X_MAX, 0, PROGRESS_X_MAX)
  let index = 0
  let bestDist = Number.POSITIVE_INFINITY
  for (const [i, point] of PROGRESS_POINTS.entries()) {
    const dist = Math.abs(point.x - viewX)
    if (dist < bestDist) {
      bestDist = dist
      index = i
    }
  }
  const point = PROGRESS_POINTS[index]
  // Niveau relatif de la série : 0 au premier point, 100 au dernier.
  const level = Math.round(((PROGRESS_Y_MAX - point.y) / (PROGRESS_Y_MAX - PROGRESS_Y_MIN)) * 100)
  return {
    label: t('marketing.features.progressTooltipLabel', { week: index + 1 }),
    value: t('marketing.features.progressTooltipValue', { value: level }),
  }
}

/**
 * Visuel d'une tuile bento (F04). Deux régimes d'interaction :
 * - IMU et partage : au survol/focus, le visuel s'estompe et un panneau de
 *   détails concrets apparaît par-dessus (texte i18n, valeurs « Ex. »).
 * - EMG, barres, progression : le visuel reste lisible et ses animations se
 *   mettent en pause ; un réticule vertical (teinte de la métrique) suit le
 *   curseur/tactile/focus et une infobulle compacte affiche la valeur de la
 *   donnée illustrative à cette position. Sur mobile, un tap épingule l'infobulle.
 *
 * Accessibilité : le bouton est l'élément focusable (tabindex natif) et porte le
 * libellé ARIA via i18n. Réticule et infobulle restent en permanence dans le DOM
 * — opacité 0 hors interaction, jamais display:none. `prefers-reduced-motion` :
 * la transition est neutralisée globalement (durée ~0) → apparition instantanée.
 */
function FeatureDetailVisual({
  feature,
  index,
}: {
  feature: (typeof FEATURES)[number]
  index: number
}) {
  const { t } = useTranslation()
  const graph = GRAPH_TILES[index]
  const hover = useGraphHover(t)

  if (graph === undefined) {
    return (
      <button
        type="button"
        aria-label={t('marketing.features.detailLabel', { metric: t(feature.titleKey) })}
        className={cn(
          'group/bento relative mt-4 flex min-h-44 w-full cursor-default items-center rounded-(--radius-md) text-left outline-none sm:mt-6',
          'focus-visible:ring-2',
          feature.focusRingClass,
        )}
      >
        {/* Visuel animé (décoratif) : s'estompe pour laisser passer le panneau. */}
        <span className="block w-full transition-opacity duration-(--duration-base) ease-(--ease-soft) group-hover/bento:opacity-40 group-focus-within/bento:opacity-40">
          <FeatureVisual index={index} />
        </span>

        {/* Panneau de détails : par-dessus le visuel, révélé au survol/focus. */}
        <span className="pointer-events-none absolute inset-x-3 bottom-3 rounded-(--radius-sm) border border-inverse-border bg-inverse-surface/85 p-4 opacity-0 backdrop-blur-sm transition-opacity duration-(--duration-base) ease-(--ease-soft) group-hover/bento:opacity-100 group-focus-within/bento:opacity-100">
          <span className="block space-y-1.5">
            <span className="block text-sm leading-snug text-inverse-foreground">
              {t(feature.detail.line1Key)}
            </span>
            <span className="block text-sm leading-snug text-inverse-foreground">
              {t(feature.detail.line2Key)}
            </span>
          </span>
          <span
            className={cn(
              'mt-3 inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-xs font-medium',
              feature.chipClass,
            )}
          >
            {t(feature.detail.statKey)}
          </span>
        </span>
      </button>
    )
  }

  // Tuile graphique : réticule + infobulle, visuel en pause au survol/focus.
  const pos = hover.pos ?? { x: 0, width: 0, emgOffset: 0 }
  const ratio = pos.width > 0 ? pos.x / pos.width : DEFAULT_HOVER_RATIO
  const tooltip = graphTooltipContent(graph.kind, ratio, pos.emgOffset, t)
  // L'infobulle suit le réticule, bornée dans la tuile (largeur mesurée).
  const tipLeft =
    hover.tipWidth > 0
      ? clamp(
          pos.x - hover.tipWidth / 2,
          TOOLTIP_EDGE_PAD,
          Math.max(TOOLTIP_EDGE_PAD, pos.width - hover.tipWidth - TOOLTIP_EDGE_PAD),
        )
      : pos.x

  return (
    <button
      type="button"
      aria-label={t('marketing.features.graphTileAria', { metric: t(feature.titleKey) })}
      className={cn(
        'group/bento relative mt-4 flex min-h-44 w-full cursor-default items-center rounded-(--radius-md) text-left outline-none sm:mt-6',
        'focus-visible:ring-2',
        feature.focusRingClass,
      )}
      onPointerEnter={hover.onPointerEnter}
      onPointerMove={hover.onPointerMove}
      onPointerLeave={hover.onPointerLeave}
      onPointerDown={hover.onPointerDown}
      onPointerCancel={hover.onPointerCancel}
      onFocus={hover.onFocus}
      onBlur={hover.onBlur}
    >
      {/* Visuel animé (décoratif) : reste lisible, animations en pause au survol/focus. */}
      <span className="block w-full">
        <FeatureVisual index={index} />
      </span>

      {/* Réticule vertical : teinte de la métrique, suit le curseur (borné). */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-y-0 w-px opacity-0 transition-opacity duration-(--duration-base) ease-(--ease-soft)',
          'group-hover/bento:opacity-100 group-focus-within/bento:opacity-100',
          hover.pinned && 'opacity-100',
          graph.crosshairClass,
        )}
        style={{ left: pos.x }}
      />

      {/* Infobulle compacte : suit le réticule, clamped dans la tuile. */}
      <span
        ref={hover.tipRef}
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-2 rounded-(--radius-sm) border border-inverse-border bg-inverse-surface/85 px-3 py-2 opacity-0 backdrop-blur-sm transition-opacity duration-(--duration-base) ease-(--ease-soft)',
          'group-hover/bento:opacity-100 group-focus-within/bento:opacity-100',
          hover.pinned && 'opacity-100',
        )}
        style={{ left: tipLeft }}
      >
        <span className={cn('block whitespace-nowrap text-xs font-medium', graph.accentTextClass)}>
          {tooltip.label}
        </span>
        <span className="block whitespace-nowrap text-xs text-inverse-muted">{tooltip.value}</span>
      </span>
    </button>
  )
}

/**
 * Fonctionnalités (F04) : grille « bento » sur bande sombre inversée
 * (ancre « Produit »). Les visuels sont décoratifs et animés ; le sens est
 * porté par les textes. Au survol/focus du visuel, IMU et partage révèlent un
 * panneau de détails, tandis que EMG, barres et progression figurent un réticule
 * + infobulle sur leurs données d'exemple (cf. FeatureDetailVisual).
 * `prefers-reduced-motion` : animations neutralisées.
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
                  <FeatureDetailVisual feature={feature} index={index} />
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
