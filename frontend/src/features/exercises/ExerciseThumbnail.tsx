import { Dumbbell } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

import { ClipVideo } from './ClipVideo'

export interface ExerciseThumbnailProps {
  /** URL de la boucle d'animation (`animation_url`), ou `null`. */
  animationUrl?: string | null
  /** URL de l'image, ou `null` → placeholder neutre (aucune image inventée). */
  imageUrl?: string | null
  /** Nom affiché de l'exercice (utilisé dans l'attribut `alt`). */
  name: string
  className?: string
}

/**
 * Miniature d'un exercice (F08) : boucle d'animation quand elle existe (jouée en
 * lecture continue), photo originale sinon, placeholder neutre (barre de charge)
 * quand l'exercice n'a ni animation ni photo.
 */
export function ExerciseThumbnail({
  animationUrl,
  imageUrl,
  name,
  className,
}: ExerciseThumbnailProps) {
  const { t } = useTranslation()
  if (animationUrl) {
    return (
      <ClipVideo
        src={animationUrl}
        alt={t('exercises.imageAlt', { name })}
        className={cn('shrink-0 rounded-md', className)}
      />
    )
  }
  if (!imageUrl) {
    return (
      <span
        className={cn(
          'flex shrink-0 items-center justify-center rounded-md border border-dashed border-border bg-muted/50',
          className,
        )}
      >
        <Dumbbell className="size-4 text-muted-foreground/60" aria-hidden />
      </span>
    )
  }
  return (
    <img
      src={imageUrl}
      alt={t('exercises.imageAlt', { name })}
      loading="lazy"
      draggable={false}
      className={cn('shrink-0 rounded-md object-cover', className)}
    />
  )
}
