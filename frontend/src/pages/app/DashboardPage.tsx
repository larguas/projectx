import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { CaveatList } from '@/components/CaveatList'
import { Card, CardContent } from '@/components/ui/card'
import { useAuth } from '@/features/authentication/useAuth'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { AttentionList } from '@/features/dashboard/AttentionList'
import { BalanceCard } from '@/features/dashboard/BalanceCard'
import { BodyMap } from '@/features/dashboard/BodyMap'
import { DailyActivityCard } from '@/features/dashboard/DailyActivityCard'
import { MuscleActivityCard } from '@/features/dashboard/MuscleActivityCard'
import { OnboardingChecklist } from '@/features/dashboard/OnboardingChecklist'
import { QuickActions } from '@/features/dashboard/QuickActions'
import { RecentSessionsList } from '@/features/dashboard/RecentSessionsList'
import { StatCardsRow } from '@/features/dashboard/StatCardsRow'
import { TrendCard } from '@/features/dashboard/TrendCard'
import {
  useActiveAthleteId,
  useAthleteSummary,
  useDashboardRecentSessions,
  useOnboardingSignals,
} from '@/features/dashboard/hooks'
import { toMuscleGroups, topBalanceMuscles, toMuscles } from '@/features/dashboard/summary-mapping'
import { SessionCreateDialog } from '@/features/sessions/SessionCreateDialog'

/**
 * Tableau de bord (F13) — page fine : la récupération des données vit dans les
 * hooks `features/dashboard`, chaque section rend son propre état chargement /
 * erreur / vide, pour qu'une indisponibilité partielle n'emporte pas le reste
 * de la page. Le dialogue de création de séance est géré ici (actions rapides,
 * états vides).
 *
 * Phase 2 : la synthèse apporte les blocs `daily_activity` et `muscles`. La
 * sélection d'une zone sur le schéma anatomique (`zone`, état local de page)
 * filtre la tendance uniquement — les autres blocs en sont indépendants. Le
 * frontend ne recalcule aucune agrégation : mapping pur vers les types
 * d'affichage (summary-mapping).
 *
 * Phase 3 : la tendance est portée par un héro immersif en tête de page
 * (panneau sombre, graphique en aire dégradé « volt ») — les cartes
 * statistiques restent en dessous.
 */
export function DashboardPage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const firstName = user?.first_name?.trim() || ''

  const athleteId = useActiveAthleteId()
  // Synthèse par défaut (month/rms, sans zone) : partagée avec l'onboarding
  // (même clé). La tendance refait sa propre requête quand une zone est cible.
  const summaryQuery = useAthleteSummary(athleteId)
  // Le sexe n'est pas dans la synthèse : il vient du profil de l'athlète actif.
  // Seuls 'male'/'female' sont passés (silhouettes de la librairie) ; sinon
  // undefined → silhouette par défaut (male).
  const authorizedAthletesQuery = useAuthorizedAthletes()
  const recentSessionsQuery = useDashboardRecentSessions()
  const onboarding = useOnboardingSignals()

  const [isCreateOpen, setCreateOpen] = useState(false)
  const openCreateSession = () => setCreateOpen(true)
  // Zone ciblée (code de groupe musculaire) : sélection sur le schéma, reprise
  // par la tendance. Re-cliquer une zone active retire la cible.
  const [zone, setZone] = useState<string | null>(null)
  // Squelettes tant qu'on ne sait pas quel profil afficher (liste des sportifs
  // autorisés en cours de chargement) ou que la synthèse charge — sinon les
  // libellés vides « flasheraient » avant l'arrivée des données. Compte neuf :
  // une fois la liste résolue (vide), `athleteId` reste `null` et la requête
  // désactivée ne serait jamais « pending » → états vides déjà résolus, pas un
  // chargement en cours.
  const summaryPending =
    (athleteId === null && authorizedAthletesQuery.isPending) ||
    (athleteId !== null && summaryQuery.isPending)

  // Mapping pur backend → types d'affichage (valeurs et tri du backend).
  const muscleGroups = useMemo(
    () => toMuscleGroups(summaryQuery.data?.muscles.groups ?? []),
    [summaryQuery.data],
  )
  // Découpe G/D par muscle : équilibre + schéma anatomique (côtés mesurés).
  const muscles = useMemo(
    () => toMuscles(summaryQuery.data?.muscles.muscles ?? []),
    [summaryQuery.data],
  )
  const balanceMuscles = useMemo(() => topBalanceMuscles(muscles), [muscles])
  const athleteGender = useMemo<'male' | 'female' | undefined>(() => {
    if (athleteId === null) return undefined
    const profile = authorizedAthletesQuery.data?.find((athlete) => athlete.id === athleteId)
    const sex = profile?.sex
    return sex === 'male' || sex === 'female' ? sex : undefined
  }, [athleteId, authorizedAthletesQuery.data])
  const zoneLabel = muscleGroups.find((group) => group.code === zone)?.name
  // Réserves du bloc muscles (codes backend, localisés comme les réserves de
  // tendance) : affichées sous le schéma / l'équilibre quand non vides.
  const muscleCaveats = useMemo(
    () =>
      (summaryQuery.data?.muscles.caveats ?? []).map((code) =>
        t(`analytics.caveats.${code}`, {
          defaultValue: t('analytics.caveats.unknown', { code }),
        }),
      ),
    [summaryQuery.data, t],
  )

  const handleZoneSelect = (code: string) => setZone((current) => (current === code ? null : code))

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('appShell.nav.dashboard')}
        title={t('appDashboard.title')}
        description={firstName ? t('appDashboard.welcome', { name: firstName }) : undefined}
      />

      {/* Hero immersif : la tendance dynamique, sur toute la largeur.
          Surface sombre immersive (identique en thème clair et sombre) :
          halo volt décoratif, grille de points, graphique en aire. */}
      <section
        aria-label={t('appDashboard.hero.title')}
        className="relative overflow-hidden rounded-3xl border border-inverse-border bg-inverse-surface text-inverse-foreground shadow-elevated"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[42rem] -translate-x-1/2 rounded-full bg-[image:var(--gradient-volt)] opacity-[0.22] blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,var(--inverse-border)_1px,transparent_1.5px)] bg-[size:26px_26px] opacity-50"
        />
        <div className="relative flex flex-col gap-5 p-4 sm:gap-6 sm:p-6 lg:p-8">
          <TrendCard
            bare
            athleteId={athleteId}
            zone={zone}
            zoneLabel={zoneLabel}
            onZoneClear={() => setZone(null)}
            onCreateSession={openCreateSession}
          />
        </div>
      </section>

      <StatCardsRow
        isPending={summaryPending}
        isError={summaryQuery.isError}
        sessions={summaryQuery.data?.sessions}
        muscles={summaryQuery.data?.muscles}
        onRetry={() => void summaryQuery.refetch()}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Colonne 1 : schéma anatomique (sélection de zone) + équilibre G/D. */}
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
              <div>
                <h2 className="text-subheading font-semibold tracking-tight">
                  {t('appDashboard.bodyMap.title')}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('appDashboard.bodyMap.description')}
                </p>
              </div>
              <BodyMap
                groups={muscleGroups}
                muscles={muscles}
                activeGroupCode={zone}
                loading={summaryPending}
                gender={athleteGender}
                onZoneSelect={handleZoneSelect}
              />
            </CardContent>
          </Card>
          <BalanceCard muscles={balanceMuscles} loading={summaryPending} />
          {muscleCaveats.length > 0 ? <CaveatList items={muscleCaveats} /> : null}
        </div>

        {/* Colonnes 2-3 : activité quotidienne et musculaire par groupe. */}
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <DailyActivityCard
            days={summaryQuery.data?.daily_activity.days ?? []}
            loading={summaryPending}
            isError={summaryQuery.isError}
            onRetry={() => void summaryQuery.refetch()}
            onCreateSession={openCreateSession}
          />
          <MuscleActivityCard groups={muscleGroups} loading={summaryPending} />
        </div>
      </div>

      {/* Sections existantes, inchangées. */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-2">
          <AttentionList sessions={summaryQuery.data?.sessions} />
          <RecentSessionsList
            isPending={athleteId !== null && recentSessionsQuery.isPending}
            isError={recentSessionsQuery.isError}
            sessions={recentSessionsQuery.data?.results}
            onRetry={() => void recentSessionsQuery.refetch()}
            onCreateSession={openCreateSession}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <OnboardingChecklist signals={onboarding.signals} isPending={onboarding.isPending} />
          <QuickActions onCreateSession={openCreateSession} />
        </div>
      </div>

      <SessionCreateDialog open={isCreateOpen} onOpenChange={setCreateOpen} />
    </div>
  )
}
