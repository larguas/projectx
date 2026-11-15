import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react'

import { useTheme } from '@/components/theme/ThemeProvider'
import { cn } from '@/lib/utils'

/**
 * Toasts (sonner) — thème synchronisé sur le design system, icônes et
 * surfaces aux tokens. Appeler `toast(...)` depuis n'importe où ; monter
 * un seul <Toaster /> à la racine.
 */
function Toaster(props: ToasterProps) {
  const { resolved } = useTheme()
  const { t } = useTranslation()

  return (
    <Sonner
      theme={resolved}
      position="top-center"
      closeButton
      richColors={false}
      customAriaLabel={t('common.notifications')}
      icons={{
        success: <CheckCircle2 className="size-4 text-success" />,
        error: <XCircle className="size-4 text-destructive" />,
        info: <Info className="size-4 text-primary" />,
        warning: <AlertTriangle className="size-4 text-warning" />,
        loading: <Loader2 className="size-4 animate-spin text-muted-foreground" />,
      }}
      toastOptions={{
        closeButtonAriaLabel: t('common.close'),
        classNames: {
          toast: cn(
            'border-border bg-popover text-popover-foreground shadow-popover',
            'rounded-md border p-4',
          ),
          title: 'text-sm font-medium',
          description: 'text-xs text-muted-foreground',
          icon: 'size-4',
          closeButton:
            'rounded-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
