import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Dumbbell, ImagePlus, Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { listExerciseImageLibrary, type ExerciseImageLibrary } from './exerciseApi'

/** Limites des photos d'exercices (contrat backend : JPEG/PNG/WebP, 5 Mo max). */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp'

/** État du brouillon de photo dans le formulaire d'exercice. */
export type ExerciseImageDraft =
  /** Aucune photo (création) ou photo retirée (édition). */
  | { kind: 'none' }
  /** Conserve la photo actuelle (édition) — aucun appel backend à l'enregistrement. */
  | { kind: 'keep' }
  /** Choix d'une photo de la bibliothèque partagée. */
  | { kind: 'library'; slug: string }
  /** Upload d'une photo personnalisée. */
  | { kind: 'upload'; file: File }

export interface ExerciseImagePickerProps {
  /** Photo actuelle de l'exercice (édition) : `null` = aucune. */
  currentUrl: string | null
  currentLibrarySlug: string | null
  /** État du brouillon (contrôlé par le formulaire). */
  value: ExerciseImageDraft
  onChange: (next: ExerciseImageDraft) => void
}

/** Anti-rebond de la saisie de recherche (ms). */
const SEARCH_DEBOUNCE_MS = 300

/** Crée une copie à délai fixe de la valeur (style useDeviceClientInfo). */
function useDebouncedValue<T>(value: T, delayMs = SEARCH_DEBOUNCE_MS): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(id)
  }, [value, delayMs])
  return debounced
}

/**
 * Sélecteur de photo d'un exercice (F08) : grille de la bibliothèque partagée
 * (parcours complet + recherche) OU upload d'un fichier personnalisé
 * (JPEG/PNG/WebP, 5 Mo max — limites vérifiées localement avant toute envoi).
 *
 * La recherche transite par le backend (`GET /exercises/images/library/?search=`)
 * avec anti-rebond de 300 ms ; `placeholderData: keepPreviousData` conserve la
 * grille précédente pendant le chargement réseau.
 *
 * Le brouillon est contrôlé par le formulaire ; le composant ne décide pas du
 * nombre de soumissions : l'appel API est fait par le formulaire selon le
 * changement de valeur.
 */
export function ExerciseImagePicker({
  currentUrl,
  currentLibrarySlug,
  value,
  onChange,
}: ExerciseImagePickerProps) {
  const { t } = useTranslation()

  const [searchInput, setSearchInput] = useState('')
  const debouncedSearch = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS)
  const trimmedSearch = debouncedSearch.trim()

  const {
    data: library,
    isPending,
    isError,
  } = useQuery({
    queryKey: queryKeys.exercises.imageLibrary(trimmedSearch || undefined),
    queryFn: () => listExerciseImageLibrary(trimmedSearch || undefined),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })

  const [fileError, setFileError] = useState<string | null>(null)

  const uploadPreviewUrl = useMemo(
    () => (value.kind === 'upload' ? URL.createObjectURL(value.file) : null),
    [value],
  )
  useEffect(
    () => () => {
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl)
    },
    [uploadPreviewUrl],
  )

  // URL de l'aperçu : upload (URL locale), bibliothèque (lien du seed), photo
  // actuelle (éditeur qui garde), sinon placeholder.
  const libraryUrl =
    value.kind === 'library'
      ? (library?.find((entry) => entry.slug === value.slug)?.url ?? currentUrl)
      : null
  const previewUrl =
    value.kind === 'upload'
      ? uploadPreviewUrl
      : value.kind === 'library'
        ? libraryUrl
        : value.kind === 'keep'
          ? currentUrl
          : null

  function currentFileName(): string | null {
    if (value.kind === 'upload') return value.file.name
    return null
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    setFileError(null)
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFileError(t('exercises.photo.wrongType'))
      return
    }
    if (file.size > IMAGE_MAX_BYTES) {
      setFileError(t('exercises.photo.tooLarge'))
      return
    }
    onChange({ kind: 'upload', file })
  }

  const showRemove = (value.kind === 'keep' && currentUrl !== null) || value.kind === 'library'

  const count = library?.length ?? 0

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">{t('exercises.photo.label')}</legend>

      {/* Aperçu : le conteneur épouse l'image carrée (jamais de recadrage) */}
      <div className="mx-auto w-full max-w-40 overflow-hidden rounded-lg border border-border/60 bg-muted/30">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt={t('exercises.photo.previewAlt')}
            className="aspect-square w-full object-cover"
            loading="lazy"
            draggable={false}
          />
        ) : (
          <div className="flex aspect-square w-full items-center justify-center gap-2 text-sm text-muted-foreground">
            <ImagePlus className="size-5" aria-hidden />
            <span>{t('exercises.photo.empty')}</span>
          </div>
        )}
      </div>

      {/* Fichier choisi (upload) */}
      {value.kind === 'upload' ? (
        <p
          className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
          aria-live="polite"
        >
          <span className="font-medium text-foreground">
            {currentFileName()} ({formatBytes(value.file.size)})
          </span>
          <button
            type="button"
            className="underline underline-offset-2 hover:text-foreground"
            onClick={() => onChange({ kind: 'none' })}
          >
            {t('exercises.photo.removeUpload')}
          </button>
        </p>
      ) : null}

      {fileError ? (
        <p role="alert" className="text-sm text-destructive">
          {fileError}
        </p>
      ) : null}

      {/* Bibliothèque */}
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">
          {t('exercises.photo.libraryTitle')}
        </p>

        {/* Recherche (anti-rebond, débit backend) */}
        <div className="relative">
          <label htmlFor="exercise-photo-search" className="sr-only">
            {t('exercises.photo.searchLabel')}
          </label>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id="exercise-photo-search"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={t('exercises.photo.searchPlaceholder')}
            className="h-10 pl-9 pr-9 text-sm [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          {searchInput ? (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label={t('exercises.photo.searchClear')}
              className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>

        {isPending ? (
          <p className="text-sm text-muted-foreground">{t('exercises.photo.libraryLoading')}</p>
        ) : isError && !library ? (
          <p className="text-sm text-muted-foreground">{t('exercises.photo.libraryError')}</p>
        ) : library && library.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {trimmedSearch
              ? t('exercises.photo.noResults', { query: trimmedSearch })
              : t('exercises.photo.libraryEmpty')}
          </p>
        ) : (
          <>
            {/* Compteur purement visuel : les entrées restent désignées par leur libellé ARIA. */}
            <p className="text-xs text-muted-foreground" aria-hidden="true">
              {t('exercises.photo.resultsCount', { count })}
            </p>
            <ul
              className="grid max-h-[65vh] grid-cols-3 gap-2 overflow-y-auto p-1 sm:grid-cols-4 md:grid-cols-5"
              aria-label={t('exercises.photo.libraryAriaLabel')}
            >
              {(library ?? []).map((entry: ExerciseImageLibrary) => {
                const selected = value.kind === 'library' && value.slug === entry.slug
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      aria-label={t('exercises.photo.libraryItemLabel', { label: entry.label })}
                      onClick={() =>
                        onChange(
                          selected ? { kind: 'none' } : { kind: 'library', slug: entry.slug },
                        )
                      }
                      className={cn(
                        'flex w-full flex-col overflow-hidden rounded-md border bg-background text-left transition-colors',
                        selected
                          ? 'ring-2 ring-primary border-primary'
                          : 'border-border hover:border-foreground/40',
                      )}
                    >
                      {entry.url ? (
                        <img
                          src={entry.url}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          className="aspect-square w-full object-cover"
                        />
                      ) : (
                        <span className="flex aspect-square w-full items-center justify-center bg-muted/50">
                          <Dumbbell className="size-4 text-muted-foreground/60" aria-hidden />
                        </span>
                      )}
                      <span className="line-clamp-1 px-1.5 py-1 text-[11px] leading-tight">
                        {entry.label}
                      </span>
                      {entry.slug === currentLibrarySlug ? (
                        <span className="bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          {t('exercises.photo.current')}
                        </span>
                      ) : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>

      {/* Upload */}
      <div className="space-y-1.5">
        <label
          htmlFor="exercise-photo-upload"
          className="text-xs font-medium text-muted-foreground"
        >
          {t('exercises.photo.uploadTitle')}
        </label>
        <input
          id="exercise-photo-upload"
          type="file"
          accept={IMAGE_ACCEPT}
          className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-muted/70"
          onChange={handleFileChange}
        />
        <p className="text-xs text-muted-foreground">{t('exercises.photo.uploadHint')}</p>
      </div>

      {/* Supprimer la photo courante */}
      {showRemove ? (
        <button
          type="button"
          onClick={() => onChange({ kind: 'none' })}
          className="text-sm text-destructive underline underline-offset-2 hover:text-destructive/80"
        >
          {t('exercises.photo.removeCurrent')}
        </button>
      ) : null}

      {/* Texte d'aide : état courant */}
      {value.kind === 'keep' ? (
        <p className="text-xs text-muted-foreground">{t('exercises.photo.keepCurrent')}</p>
      ) : null}
    </fieldset>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`
}
