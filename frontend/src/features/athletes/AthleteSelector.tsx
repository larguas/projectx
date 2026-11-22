import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/authentication/useAuth'
import { listGrants } from '@/features/sharing/grantsApi'
import { hasWriteAccess } from '@/features/sharing/scopes'
import { useActiveAthleteStore, validateActiveAthlete } from '@/stores/activeAthleteStore'

import { findOwnProfile } from './athleteApi'
import { athleteDisplayName } from './athleteDisplay'
import { useAuthorizedAthletes } from './useAuthorizedAthletes'

/** Valeur du radio « Moi » (un ID d'athlète est un UUID : aucun risque de collision). */
const SELF_VALUE = 'self'

/** Libellé du niveau d'accès d'un athlète partagé (affichage ; le backend reste l'autorité). */
function AccessLevel({ scopes }: { scopes: string[] | undefined }) {
  const { t } = useTranslation()
  if (!scopes) return null
  return (
    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
      {hasWriteAccess(scopes)
        ? t('appShell.topbar.athleteSelector.readWrite')
        : t('appShell.topbar.athleteSelector.read')}
    </span>
  )
}

/**
 * Sélecteur d'athlète actif (F07), dans la barre supérieure. Ne liste que les
 * sportifs autorisés (propre profil + partages actifs) ; chaque item partagé
 * porte un badge de niveau d'accès (lecture, lecture/écriture). La sélection
 * est persistée dans `activeAthleteStore` et validée au chargement contre la
 * liste (athlète plus autorisé → retour sur soi).
 */
export function AthleteSelector() {
  const { t } = useTranslation()
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId)
  const setActiveAthlete = useActiveAthleteStore((s) => s.setActiveAthlete)

  // Le backend refuse la liste des partages sans e-mail vérifié (403, feature 02) ;
  // un tel utilisateur ne peut détenir aucun grant : on ne demande donc rien.
  const { isEmailVerified } = useAuth()

  const { data: athletes, isPending, isError, refetch } = useAuthorizedAthletes()
  // Partages, pour le badge de niveau d'accès par athlète (requête partagée avec les écrans F07).
  const { data: grantsPage } = useQuery({
    queryKey: queryKeys.grants.list(1),
    queryFn: () => listGrants(1),
    enabled: isEmailVerified,
  })

  // Athlète persisté plus autorisé (partage révoqué, autre session) : retour sur soi.
  useEffect(() => {
    if (athletes) validateActiveAthlete(athletes.map((a) => a.id))
  }, [athletes])

  const ownProfile = findOwnProfile(athletes ?? [])
  const sharedAthletes = (athletes ?? []).filter((a) => a.id !== ownProfile?.id)
  const scopesByAthlete = new Map<string, string[]>()
  for (const grant of grantsPage?.results ?? []) {
    if (grant.status === 'active') scopesByAthlete.set(grant.athlete_id, grant.scopes)
  }

  const activeAthlete = athletes?.find((a) => a.id === activeAthleteId)
  const triggerLabel =
    isPending && !athletes
      ? null
      : activeAthlete
        ? athleteDisplayName(activeAthlete)
        : ownProfile
          ? t('appShell.topbar.athleteSelector.self')
          : t('appShell.topbar.athleteSelector.choose')

  // En cas d'erreur, le déclencheur reste actif : le menu affiche l'état
  // d'erreur avec « Réessayer » (pas de bouton mort sans explication).
  const isEmpty = athletes !== undefined && athletes.length === 0

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="gap-2 px-2"
          disabled={isPending || isEmpty}
          title={isEmpty ? t('appShell.topbar.athleteSelector.empty') : undefined}
        >
          <Users className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {/* Le nom accessible inclut le contexte (« Athlète actif : … »), pas seulement l'item courant. */}
          <span className="sr-only">{t('appShell.topbar.athleteSelector.label')}&nbsp;:</span>
          {triggerLabel === null ? (
            <Skeleton className="h-3.5 w-16" />
          ) : (
            <span className="max-w-28 truncate text-sm font-medium sm:max-w-36">
              {triggerLabel}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {isError ? (
          <div role="alert" className="flex flex-col items-center gap-2 px-2 py-3 text-center">
            <p className="text-sm text-muted-foreground">{t('errorState.defaultMessage')}</p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <>
            <DropdownMenuLabel>{t('appShell.topbar.athleteSelector.label')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={activeAthleteId ?? SELF_VALUE}
              onValueChange={(value) => setActiveAthlete(value === SELF_VALUE ? null : value)}
            >
              {ownProfile ? (
                <>
                  <DropdownMenuRadioItem value={SELF_VALUE}>
                    {t('appShell.topbar.athleteSelector.self')}
                  </DropdownMenuRadioItem>
                  {sharedAthletes.length > 0 ? <DropdownMenuSeparator /> : null}
                </>
              ) : null}
              {sharedAthletes.map((athlete) => (
                <DropdownMenuRadioItem key={athlete.id} value={athlete.id}>
                  <span className="max-w-40 truncate">{athleteDisplayName(athlete)}</span>
                  <AccessLevel scopes={scopesByAthlete.get(athlete.id)} />
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
