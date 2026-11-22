/**
 * F13 — Actions rapides du tableau de bord : nouvelle séance (dialogue),
 * module PC et placements (liens vers les écrans dédiés).
 */

import type { ReactNode } from 'react'
import { Crosshair, MonitorSmartphone, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

interface QuickActionsProps {
  /** Ouvre le dialogue de création de séance (géré par la page). */
  onCreateSession: () => void
}

/** Bouton-ligne : icône + libellé + indicateur « aller » discret. */
function ActionLink({
  to,
  icon: Icon,
  children,
}: {
  to: string
  icon: typeof Plus
  children: ReactNode
}) {
  const { t } = useTranslation()

  return (
    <Link
      to={to}
      className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex-1">{children}</span>
      <span aria-hidden="true" className="text-xs text-muted-foreground">
        {t('appDashboard.quickActions.go')}
      </span>
    </Link>
  )
}

/** Actions rapides : nouvelle séance, module PC, placement. */
export function QuickActions({ onCreateSession }: QuickActionsProps) {
  const { t } = useTranslation()

  return (
    <Card>
      <CardContent className="flex flex-col gap-2 p-4 sm:p-6">
        <h2 className="px-3 text-subheading font-semibold tracking-tight sm:px-0">
          {t('appDashboard.quickActions.title')}
        </h2>
        <Button type="button" size="sm" onClick={onCreateSession}>
          <Plus aria-hidden="true" />
          {t('appDashboard.quickActions.newSession')}
        </Button>
        <ActionLink to="/app/settings/clients" icon={MonitorSmartphone}>
          {t('appDashboard.quickActions.connectPcModule')}
        </ActionLink>
        <ActionLink to="/app/setups" icon={Crosshair}>
          {t('appDashboard.quickActions.declareSetup')}
        </ActionLink>
      </CardContent>
    </Card>
  )
}
