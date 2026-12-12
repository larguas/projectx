/**
 * F22 — Invite de pesée (« check-in dû »).
 *
 * L'état vient du backend (`progress.check_in`) : le frontend n'invente aucune
 * règle — il affiche l'invitation quand le serveur indique que la pesée est
 * due (dernière pesée + intervalle du plan dépassé, ou premier enregistrement).
 */

import { Scale } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import type { CheckInStatus } from './bodyWeightApi'

interface CheckInBannerProps {
  checkIn: CheckInStatus
  /** Ouvre le formulaire de pesée. */
  onLogWeight: () => void
}

export function CheckInBanner({ checkIn, onLogWeight }: CheckInBannerProps) {
  const { t } = useTranslation()

  if (!checkIn.due) return null

  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-xl border border-border/60 bg-primary/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
    >
      <div className="flex items-start gap-3">
        <Scale className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div>
          <p className="text-sm font-medium text-foreground">{t('bodyWeight.checkIn.title')}</p>
          <p className="text-sm text-muted-foreground">
            {checkIn.days_overdue > 0
              ? t('bodyWeight.checkIn.overdueMessage', { count: checkIn.days_overdue })
              : t('bodyWeight.checkIn.dueMessage')}
          </p>
        </div>
      </div>
      <Button size="sm" onClick={onLogWeight} className="sm:ml-4 sm:shrink-0">
        {t('bodyWeight.checkIn.action')}
      </Button>
    </div>
  )
}
