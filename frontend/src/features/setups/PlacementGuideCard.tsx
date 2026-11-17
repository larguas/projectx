import { useQuery } from '@tanstack/react-query'
import { BookOpen, ImageOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'

import { getPlacementGuide } from './placementGuideApi'

/** URL d'affichage de l'image du guide (chemin relatif servi sous `/media/`). */
function guideImageUrl(image: string | null): string | null {
  return image === null || image === '' ? null : `/media/${image.replace(/^\//, '')}`
}

export interface PlacementGuideCardProps {
  muscleId: string
  /** Nom du muscle (affiché dans l'en-tête). */
  muscleName?: string
  /** Mode compact : affichage en ligne sous un canal de l'assistant. */
  compact?: boolean
}

/**
 * Guide de placement d'un muscle (F09) : texte, référence et image fournis par
 * le backend (`GET /muscles/{id}/placement-guide/`). Un muscle sans guide est
 * un état vide attendu (404), jamais une erreur.
 */
export function PlacementGuideCard({
  muscleId,
  muscleName,
  compact = false,
}: PlacementGuideCardProps) {
  const { t } = useTranslation()
  const {
    data: guide,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.placementGuides.byMuscle(muscleId),
    queryFn: () => getPlacementGuide(muscleId),
    // Pas de rejeu automatique : le 404 (aucun guide) est géré en service.
    retry: false,
  })

  if (isPending) {
    return compact ? (
      <Skeleton className="h-8 w-full" />
    ) : (
      <div className="space-y-2">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    )
  }

  if (isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('errorState.defaultMessage')}{' '}
        <button type="button" className="underline" onClick={() => void refetch()}>
          {t('common.retry')}
        </button>
      </p>
    )
  }

  if (guide === null) {
    return compact ? (
      <p className="text-xs text-muted-foreground">{t('setups.guide.none')}</p>
    ) : (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <ImageOff className="size-4" aria-hidden />
        {t('setups.guide.none')}
      </p>
    )
  }

  const imageUrl = guideImageUrl(guide.image)

  if (compact) {
    return (
      <div className="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
        <p className="mb-1 flex items-center gap-1.5 font-medium text-foreground">
          <BookOpen className="size-3.5" aria-hidden />
          {t('setups.guide.title')}
          {muscleName ? (
            <Badge variant="secondary" className="ml-auto">
              {muscleName}
            </Badge>
          ) : null}
        </p>
        <p className="line-clamp-3 whitespace-pre-line">{guide.instructions}</p>
        <p className="mt-1.5 text-[11px] italic">
          {t('setups.guide.reference', { reference: guide.reference })}
        </p>
      </div>
    )
  }

  return (
    <article className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4">
      <header className="flex items-center gap-2">
        <BookOpen className="size-4 text-muted-foreground" aria-hidden />
        <h4 className="text-sm font-medium">{t('setups.guide.title')}</h4>
        {muscleName ? (
          <Badge variant="secondary" className="ml-auto">
            {muscleName}
          </Badge>
        ) : null}
      </header>
      <p className="text-sm font-medium">{guide.title}</p>
      <p className="whitespace-pre-line text-sm text-muted-foreground">{guide.instructions}</p>
      <p className="text-xs italic text-muted-foreground">
        {t('setups.guide.reference', { reference: guide.reference })}
      </p>
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={t('setups.guide.imageLabel', { muscle: muscleName ?? '' })}
          className="max-h-64 w-auto rounded-lg border border-border/60 object-contain"
        />
      ) : null}
    </article>
  )
}
