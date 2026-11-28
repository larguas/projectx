import { Dumbbell } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

export interface ExerciseThumbnailProps {
  /** URL de l'image, ou `null` → placeholder neutre (aucune image inventée). */
  imageUrl: string | null
  /** Nom affiché de l'exercice (utilisé dans l'attribut `alt`). */
  name: string
  className?: string
}

/**
 * Miniature d'un exercice (F08) : photo originale (bibliothèque ou upload, servie
 * backend sous `/media/`) ou placeholder (barre de charge) quand l'exercice n'a pas de photo.
 */
export function ExerciseThumbnail({ imageUrl, name, className }: ExerciseThumbnailProps) {
  const { t } = useTranslation()
  if (imageUrl === null) {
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
