import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { StatCard } from '@/components/StatCard'
import { prefersReducedMotion } from '@/components/motion/Reveal'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

import { EmgCurve } from './EmgCurve'

/**
 * Données FICTIVES de démonstration (F04) : aucune mesure réelle.
 * Elles alimentent les vrais composants de l'application pour la maquette.
 */
const VOLUME_SPARKLINE = [3.2, 3.8, 3.5, 4.1, 3.9, 4.4, 4.6]
const LOAD_SPARKLINE = [78, 82, 74, 80, 71, 76, 68]
const SESSIONS_SPARKLINE = [2, 3, 2, 4, 3, 5, 6]

/**
 * Aperçu de l'application (F04) : maquette « tableau de bord + signal »
 * construite avec les vrais composants (StatCard, Card, courbe EMG).
 * Légère parallaxe verticale au défilement, désactivée si
 * `prefers-reduced-motion` est actif.
 */
export function AppPreview({ className }: { className?: string }) {
  const { t } = useTranslation()
  const frameRef = useRef<HTMLDivElement>(null)

  // Parallaxe : translation verticale discrète du cadre selon la position
  // dans le viewport (rAF, sans dépendance).
  useEffect(() => {
    if (prefersReducedMotion()) return
    const node = frameRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return

    let frame = 0
    const apply = () => {
      frame = 0
      const rect = node.getBoundingClientRect()
      const viewport = window.innerHeight
      if (rect.bottom < 0 || rect.top > viewport) return
      // -1 (hors écran bas) → +1 (hors écran haut), centré à 0.
      const progress = (viewport - rect.top) / (viewport + rect.height)
      node.style.transform = `translateY(${((progress - 0.5) * -24).toFixed(1)}px)`
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const observer = new IntersectionObserver(schedule)
    observer.observe(node)
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  return (
    <div
      ref={frameRef}
      className={cn(
        'will-change-transform rounded-(--radius-lg) border border-border/60 bg-card p-4 shadow-popover sm:p-6',
        className,
      )}
    >
      {/* Barre de fenêtre fictive (marque neutre, aucune ressemblance avec OS tiers). */}
      <div className="mb-4 flex items-center gap-1.5" aria-hidden="true">
        <span className="size-2.5 rounded-full bg-muted-foreground/30" />
        <span className="size-2.5 rounded-full bg-muted-foreground/30" />
        <span className="size-2.5 rounded-full bg-muted-foreground/30" />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t('marketing.preview.stats.volumeLabel')}
          value={4.6}
          unit={t('marketing.preview.stats.volumeUnit')}
          delta={t('marketing.preview.stats.volumeDelta')}
          deltaTrend="up"
          sparkline={VOLUME_SPARKLINE}
        />
        <StatCard
          label={t('marketing.preview.stats.loadLabel')}
          value={68}
          unit={t('marketing.preview.stats.loadUnit')}
          delta={t('marketing.preview.stats.loadDelta')}
          deltaTrend="down"
          sparkline={LOAD_SPARKLINE}
        />
        <StatCard
          label={t('marketing.preview.stats.sessionsLabel')}
          value={6}
          delta={t('marketing.preview.stats.sessionsDelta')}
          deltaTrend="up"
          sparkline={SESSIONS_SPARKLINE}
        />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>{t('marketing.preview.signalTitle')}</CardTitle>
          <p className="text-sm text-muted-foreground">{t('marketing.preview.signalSubtitle')}</p>
        </CardHeader>
        <CardContent>
          <EmgCurve seed={12} />
        </CardContent>
      </Card>
    </div>
  )
}
