import { WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useOnlineStatus } from '@/hooks/useOnlineStatus'

/**
 * Bandeau hors-ligne (F05) : visible uniquement sans réseau, positionné en
 * bas de l'écran pour ne pas masquer la navigation. `role="status"` annonce
 * son apparition/disparition aux lecteurs d'écran.
 */
export function OfflineBanner() {
  const { t } = useTranslation()
  const online = useOnlineStatus()

  if (online) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      <p
        role="status"
        className="flex items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background shadow-popover"
      >
        <WifiOff className="size-4 shrink-0" aria-hidden />
        {t('errors.offlineBanner')}
      </p>
    </div>
  )
}
