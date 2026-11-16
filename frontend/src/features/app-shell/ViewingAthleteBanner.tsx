import { UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { Button } from '@/components/ui/button'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

/**
 * Bannière « vous consultez les données de… » (F07) : affichée sous la barre
 * supérieure dès que l'athlète actif n'est pas le propre profil, avec un
 * raccourci pour revenir à ses propres données.
 */
export function ViewingAthleteBanner() {
  const { t } = useTranslation()
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId)
  const setActiveAthlete = useActiveAthleteStore((s) => s.setActiveAthlete)
  const { data: athletes } = useAuthorizedAthletes()

  if (activeAthleteId === null) return null
  const athlete = athletes?.find((a) => a.id === activeAthleteId)
  // Liste encore en chargement, ou athlète déjà réinitialisé par la validation.
  if (!athlete) return null

  return (
    <div
      role="status"
      className="flex flex-col gap-2 border-b border-border/60 bg-accent/50 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
    >
      <p className="flex items-center gap-2 text-sm font-medium">
        <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        {t('appShell.viewingBanner.message', { name: athleteDisplayName(athlete) })}
      </p>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 self-start sm:self-auto"
        onClick={() => setActiveAthlete(null)}
      >
        {t('appShell.viewingBanner.backToSelf')}
      </Button>
    </div>
  )
}
