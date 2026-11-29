import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Camera, FileImage, ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { setUserPhoto } from '@/features/account-settings/accountApi'
import type { components } from '@/api/schema'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type User = components['schemas']['User']

/** Limites des photos de profil (contrat backend : JPEG/PNG/WebP, 5 Mo max). */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'

export interface ProfilePhotoUploaderProps {
  /** Photo de profil courante (`/media/...`) ou `null`. */
  photoUrl: string | null
  /** Appelé après une mise à jour réussie (upload ou retrait). */
  onUpdated?: (user: User) => void
}

/**
 * Bloc « Photo de profil » partagé (F07) : aperçu, upload depuis un fichier OU
 * capture via l'appareil photo (flux `getUserMedia`, caméra réelle au lieu du
 * sélecteur de fichiers), retrait, validation côté client (type et taille) avant
 * tout appel réseau, puis synchronisation des caches et du store de session.
 *
 * La photo appartient au compte (`POST /users/me/photo/`), pas au profil sportif
 * ou coach : elle est affichée dans les trois contextes (réglages, profil
 * sportif, profil coach) avec la même API.
 */
export function ProfilePhotoUploader({ photoUrl, onUpdated }: ProfilePhotoUploaderProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const fileInputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  // Photo courante conservée localement : la prop sert d'initiale et de resync
  // externe (session store, panneaux) ; après un échange réussi, on met à jour
  // la copie locale pour que l'aperçu reflète la réponse backend.
  const [currentPhoto, setCurrentPhoto] = useState<string | null>(photoUrl)
  useEffect(() => setCurrentPhoto(photoUrl), [photoUrl])

  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)
  const [cameraLoading, setCameraLoading] = useState(false)

  // Aperçu local du fichier choisi (URL locale, jamais de bytes du serveur).
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    },
    [previewUrl],
  )

  // Arrêt des pistes vidéo à la fermeture de la caméra et au démontage.
  useEffect(() => {
    if (!cameraStream) return
    const stream = cameraStream
    return () => {
      stream.getTracks().forEach((track) => track.stop())
    }
  }, [cameraStream])

  // Attache le flux de la caméra au <video> une fois le rendu fait.
  useEffect(() => {
    const video = videoRef.current
    if (video && cameraStream) {
      video.srcObject = cameraStream
    }
  }, [cameraStream])

  const displayedUrl = previewUrl ?? currentPhoto

  async function openCamera() {
    if (busy || cameraStream) return
    setError(null)
    setCameraLoading(true)
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('camera-unsupported')
      }
      // Caméra avant (selfie) : indicateur ignoré sur les ordinateurs sans
      // caméra frontale distincte — l'appareil par défaut est utilisé.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
      })
      setCameraStream(stream)
    } catch {
      setError(t('profilePhoto.cameraUnavailable'))
    } finally {
      setCameraLoading(false)
    }
  }

  function closeCamera() {
    setCameraStream(null)
  }

  function capturePhoto() {
    const video = videoRef.current
    if (!video) return
    const width = video.videoWidth || 1280
    const height = video.videoHeight || 720
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      setError(t('profilePhoto.cameraUnavailable'))
      return
    }
    context.drawImage(video, 0, 0, width, height)
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError(t('profilePhoto.cameraUnavailable'))
          return
        }
        const captured = new File([blob], 'photo-capture.jpg', { type: 'image/jpeg' })
        setFile(captured)
        setCameraStream(null)
      },
      'image/jpeg',
      0.9,
    )
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null
    event.target.value = ''
    setError(null)
    if (!selected) {
      return
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      setError(t('profilePhoto.wrongType'))
      return
    }
    if (selected.size > PHOTO_MAX_BYTES) {
      setError(t('profilePhoto.tooLarge'))
      return
    }
    setFile(selected)
  }

  async function persist(next: File | null) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const user = await setUserPhoto(next)
      toast(t(next ? 'profilePhoto.saved' : 'profilePhoto.removed'))
      setFile(null)
      setCurrentPhoto(user.photo)
      // La photo figure dans le compte, le profil sportif et le profil coach :
      // on invalide les trois domaines pour que tous les caches se rafraîchissent.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.users.me() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.athletes.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.coaches.all }),
      ])
      onUpdated?.(user)
    } catch (apiError) {
      setError(
        authErrorMessage(apiError, {
          network: t('auth.errors.network'),
          fallback: t('auth.errors.server'),
        }),
      )
    } finally {
      setBusy(false)
    }
  }

  function save() {
    if (!file) return
    void persist(file)
  }

  function remove() {
    void persist(null)
  }

  function cancel() {
    setFile(null)
    setError(null)
  }

  const cameraActive = cameraStream !== null

  return (
    <fieldset
      className="space-y-4 rounded-lg border border-border/60 bg-muted/20 p-4"
      aria-busy={busy}
    >
      <legend className="text-sm font-medium">{t('profilePhoto.label')}</legend>

      {cameraActive ? (
        <div className="flex flex-col items-center gap-3">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full max-w-sm rounded-lg border border-border/60 bg-black object-cover"
            aria-label={t('profilePhoto.cameraTitle')}
          />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button type="button" size="sm" onClick={capturePhoto}>
              <Camera className="size-4" aria-hidden />
              {t('profilePhoto.cameraCapture')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={closeCamera}>
              {t('profilePhoto.cancel')}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div
          className={cn(
            'flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/60 bg-muted/40 sm:size-28',
            !displayedUrl && 'text-muted-foreground',
          )}
        >
          {displayedUrl ? (
            <img
              src={displayedUrl}
              alt={t('profilePhoto.previewAlt')}
              className="aspect-square size-full object-cover"
              draggable={false}
            />
          ) : (
            <ImagePlus className="size-8" aria-hidden />
          )}
        </div>

        <div className="flex flex-col items-center gap-2 text-center sm:items-start sm:text-left">
          {file ? (
            <p className="text-sm font-medium text-foreground">{file.name}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {currentPhoto ? t('profilePhoto.descriptionCurrent') : t('profilePhoto.description')}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {file ? `${formatBytes(file.size)} — ` : ''}
            {t('profilePhoto.hint')}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy || cameraActive}
            >
              <FileImage className="size-4" aria-hidden />
              {t('profilePhoto.chooseFile')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void openCamera()}
              disabled={busy || cameraActive || cameraLoading}
            >
              <Camera className="size-4" aria-hidden />
              {cameraLoading ? t('profilePhoto.cameraOpening') : t('profilePhoto.takePhoto')}
            </Button>
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={PHOTO_ACCEPT}
        className="hidden"
        aria-label={t('profilePhoto.chooseFile')}
        data-testid="profile-photo-file-input"
        onChange={handleFileChange}
      />

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {file || currentPhoto ? (
        <div className="flex flex-wrap items-center gap-2">
          {file ? (
            <>
              <Button type="button" size="sm" onClick={save} disabled={busy}>
                {busy ? t('profilePhoto.saving') : t('profilePhoto.savePhoto')}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={cancel} disabled={busy}>
                {t('profilePhoto.cancel')}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={remove}
              disabled={busy}
            >
              <X className="size-4" aria-hidden />
              {t('profilePhoto.remove')}
            </Button>
          )}
        </div>
      ) : null}
    </fieldset>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`
}
