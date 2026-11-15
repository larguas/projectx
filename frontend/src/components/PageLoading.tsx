import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'

/**
 * État de chargement d'une page ou d'un module chargé en différé (F05) :
 * squelette sobre, annoncé aux lecteurs d'écran via `role="status"`.
 */
export function PageLoading() {
  const { t } = useTranslation()

  return (
    <div role="status" className="flex min-h-[50dvh] flex-col items-center justify-center gap-3">
      <Skeleton className="size-8 rounded-full" />
      <span className="text-sm text-muted-foreground">{t('appShell.loading')}</span>
    </div>
  )
}
