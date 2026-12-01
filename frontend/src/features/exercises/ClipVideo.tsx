import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

export interface ClipVideoProps {
  /** URL de la boucle (servie sous /media/), ou `null` quand absente. */
  src: string
  /** Nom de l'exercice, utilisé dans l'`aria-label`. */
  alt: string
  className?: string
  /** Afficher un badge « Pause » / « Lecture » au survol (détail uniquement). */
  hint?: boolean
}

/** `HTMLMediaElement.play()` renvoie une promesse en navigateur, undefined sous jsdom. */
function tryPlay(el: HTMLVideoElement) {
  const p = el.play()
  if (p && typeof p.catch === 'function') p.catch(() => {})
}

/**
 * Animation défilante d'un exercice (boucle mp4).
 *
 * Lecture automatique muette dès l'affichage ; pause hors écran
 * (IntersectionObserver, marge 100 px) ; reprise à l'entrée dans le viewport
 * tant qu'aucune pause manuelle n'a été faite. Respecte
 * `prefers-reduced-motion` (jamais en lecture). Un clic bascule la lecture/pause.
 */
export function ClipVideo({ src, alt, className, hint = false }: ClipVideoProps) {
  const { t } = useTranslation()
  const ref = useRef<HTMLVideoElement>(null)
  const pausedRef = useRef(false)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    pausedRef.current = paused
  }, [paused])

  useEffect(() => {
    const el = ref.current
    if (!el) return

    let reduceMotion = false
    try {
      reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    } catch {
      reduceMotion = false
    }

    if (reduceMotion) {
      setPaused(true)
      el.pause()
    } else {
      tryPlay(el)
    }

    let observer: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        ([entry]) => {
          const video = ref.current
          if (!video) return
          if (entry.isIntersecting) {
            if (!pausedRef.current) tryPlay(video)
          } else {
            video.pause()
          }
        },
        { rootMargin: '100px 0px' },
      )
      observer.observe(el)
    }

    return () => {
      observer?.disconnect()
      el.pause()
    }
  }, [src])

  const toggle = () => {
    const el = ref.current
    if (!el) return
    if (pausedRef.current) {
      setPaused(false)
      pausedRef.current = false
      tryPlay(el)
    } else {
      setPaused(true)
      pausedRef.current = true
      el.pause()
    }
  }

  return (
    <span className={cn('group relative block overflow-hidden bg-muted/40', className)}>
      <video
        ref={ref}
        src={src}
        aria-label={alt}
        muted
        loop
        playsInline
        disablePictureInPicture
        preload="metadata"
        onClick={toggle}
        className="block h-full w-full cursor-pointer object-cover"
      />
      {hint ? (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center bg-gradient-to-t from-black/60 to-transparent pb-1.5 pt-6 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
          {paused ? t('exercises.clip.tapToPlay') : t('exercises.clip.tapToPause')}
        </span>
      ) : null}
    </span>
  )
}
