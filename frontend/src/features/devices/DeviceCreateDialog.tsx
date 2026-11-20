import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { authErrorMessage } from '@/features/authentication/authErrors'

import { createDevice } from './deviceApi'
import { useDeviceModels } from './useDeviceModels'

interface DeviceFormValues {
  device_model: string
  serial_number: string
  name: string
  firmware_version: string
}

function buildSchema(t: TFunction) {
  return z.object({
    device_model: z.string().min(1, t('devices.errors.modelRequired')),
    // Même règle que le backend (`CreateDeviceSerializer` : `serial_number`, max 100).
    serial_number: z
      .string()
      .trim()
      .min(1, t('devices.errors.serialInvalid'))
      .max(100, t('devices.errors.serialInvalid')),
    // Champs optionnels côté backend : chaîne vide autorisée (traduite en `undefined` à l'envoi).
    name: z.string().max(200, t('devices.errors.nameInvalid')),
    firmware_version: z.string().max(50, t('devices.errors.firmwareInvalid')),
  })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function createErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'conflict':
        return t('devices.errors.duplicateSerial')
      case 'validation':
        return t('devices.errors.validation')
      case 'forbidden':
        return t('devices.errors.forbidden')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Enregistrement d'un capteur (F08) : modèle du catalogue + numéro de série
 * (identifiant matériel), nom et firmware optionnels. Le backend reste l'autorité
 * (`validation` 400, `conflict` 409 si le numéro de série est déjà enregistré).
 * Le corps du formulaire n'est monté que lorsque le dialogue est ouvert (Radix
 * démonte le contenu à la fermeture) : pas de chargement du catalogue sinon.
 */
export function DeviceCreateDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DeviceFormBody onOpenChange={onOpenChange} />
      </DialogContent>
    </Dialog>
  )
}

function DeviceFormBody({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { data: models, isPending: modelsPending } = useDeviceModels()

  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const form = useForm<DeviceFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { device_model: '', serial_number: '', name: '', firmware_version: '' },
  })

  // À la fermeture : état propre pour la prochaine ouverture.
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (values: DeviceFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    try {
      await createDevice({
        device_model: values.device_model,
        serial_number: values.serial_number.trim(),
        // Le schéma généré déclare `name`/`firmware_version` requis (défaut : chaîne vide).
        name: values.name.trim(),
        firmware_version: values.firmware_version.trim(),
      })
      toast(t('devices.created'))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.devices.all })
    } catch (error) {
      setFormError(createErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('devices.createTitle')}</DialogTitle>
        <DialogDescription>{t('devices.createDescription')}</DialogDescription>
      </DialogHeader>

      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
        {formError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {formError}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="device-model" className="text-sm font-medium">
            {t('devices.form.modelLabel')}
          </label>
          {modelsPending ? (
            <Skeleton className="h-9 w-full" />
          ) : (
            <>
              <Select
                value={form.watch('device_model') || undefined}
                onValueChange={(value) => form.setValue('device_model', value)}
              >
                <SelectTrigger id="device-model">
                  <SelectValue placeholder={t('devices.form.modelPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {(models ?? []).map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      {model.manufacturer} — {model.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.formState.errors.device_model ? (
                <p role="alert" className="text-sm text-destructive">
                  {form.formState.errors.device_model.message}
                </p>
              ) : null}
            </>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="device-serial" className="text-sm font-medium">
            {t('devices.form.serialLabel')}
          </label>
          <Input
            id="device-serial"
            placeholder={t('devices.form.serialPlaceholder')}
            {...form.register('serial_number')}
          />
          {form.formState.errors.serial_number ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.serial_number.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="device-name" className="text-sm font-medium">
            {t('devices.form.nameLabel')}
          </label>
          <Input
            id="device-name"
            placeholder={t('devices.form.namePlaceholder')}
            {...form.register('name')}
          />
          {form.formState.errors.name ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.name.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="device-firmware" className="text-sm font-medium">
            {t('devices.form.firmwareLabel')}
          </label>
          <Input
            id="device-firmware"
            placeholder={t('devices.form.firmwarePlaceholder')}
            {...form.register('firmware_version')}
          />
          {form.formState.errors.firmware_version ? (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.firmware_version.message}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
          >
            {t('common.close')}
          </Button>
          <Button type="submit" disabled={submitting || modelsPending}>
            {submitting ? t('devices.submitting') : t('devices.submit')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
