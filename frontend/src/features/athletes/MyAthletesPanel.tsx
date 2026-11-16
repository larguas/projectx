import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { listGrants } from '@/features/sharing/grantsApi'
import { hasWriteAccess } from '@/features/sharing/scopes'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

import { findOwnProfile, type AthleteProfile } from './athleteApi'
import { athleteDisplayName } from './athleteDisplay'
import { useAuthorizedAthletes } from './useAuthorizedAthletes'

/** Badge de niveau d'accès (lecture / lecture-écriture) ; le backend reste l'autorité. */
function AccessBadge({ scopes }: { scopes: string[] | undefined }) {
  const { t } = useTranslation()
  if (!scopes) return null
  const readWrite = hasWriteAccess(scopes)
  return (
    <span
      className={
        readWrite
          ? 'inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary'
          : 'inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground'
      }
    >
      {readWrite ? t('myAthletes.accessLevels.readWrite') : t('myAthletes.accessLevels.read')}
    </span>
  )
}

/**
 * Section « Mes sportifs » (F07, côté coach) : les sportifs qui m'ont accordé un
 * partage actif, avec le niveau d'accès et un accès rapide (définir l'athlète
 * actif puis ouvrir son tableau de bord). Le propre profil n'est pas listé.
 */
export function MyAthletesPanel() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId)
  const setActiveAthlete = useActiveAthleteStore((s) => s.setActiveAthlete)

  const athletesQuery = useAuthorizedAthletes()
  // Partages (requête partagée avec le sélecteur et les autres écrans F07) :
  // niveaux d'accès par athlète.
  const { data: grantsPage, isPending: grantsPending } = useQuery({
    queryKey: queryKeys.grants.list(1),
    queryFn: () => listGrants(1),
  })

  const ownProfile = findOwnProfile(athletesQuery.data ?? [])
  const sharedAthletes: AthleteProfile[] = (athletesQuery.data ?? []).filter(
    (athlete) => athlete.id !== ownProfile?.id,
  )

  // Scopes actifs par athlète (un partage actif suffit ; le backend reste l'autorité).
  const scopesByAthlete = new Map<string, string[]>()
  for (const grant of grantsPage?.results ?? []) {
    if (grant.status === 'active') scopesByAthlete.set(grant.athlete_id, grant.scopes)
  }

  const onConsult = (athlete: AthleteProfile) => {
    setActiveAthlete(athlete.id)
    navigate('/app')
  }

  const isPending = athletesQuery.isPending || grantsPending
  const isEmpty = !isPending && sharedAthletes.length === 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('myAthletes.title')}</CardTitle>
        <CardDescription>{t('myAthletes.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {athletesQuery.isError ? (
          <ErrorState onRetry={() => void athletesQuery.refetch()} />
        ) : isPending ? (
          <div className="space-y-3" aria-busy data-testid="my-athletes-loading">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <Skeleton className="h-5 w-1/3" />
                <Skeleton className="hidden h-5 flex-1 sm:block" />
                <Skeleton className="h-8 w-32" />
              </div>
            ))}
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Users aria-hidden className="size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">{t('myAthletes.emptyTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">{t('myAthletes.emptyMessage')}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
            {sharedAthletes.map((athlete) => (
              <li
                key={athlete.id}
                className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  {/* Pas de nom côté backend (point ouvert F07) : le libellé est le sport, puis l'ID. */}
                  <p className="truncate text-sm font-medium">{athleteDisplayName(athlete)}</p>
                </div>
                <AccessBadge scopes={scopesByAthlete.get(athlete.id)} />
                <Button
                  size="sm"
                  variant={activeAthleteId === athlete.id ? 'secondary' : 'ghost'}
                  className="shrink-0"
                  onClick={() => onConsult(athlete)}
                >
                  {t('myAthletes.openButton')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
