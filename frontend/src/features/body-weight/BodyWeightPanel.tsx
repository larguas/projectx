/**
 * F22 — Suivi du poids de corps : panneau principal.
 *
 * Le suivi est strictement PERSONNEL (API propriétaire uniquement) : la page
 * utilise toujours le PROPRE profil sportif — jamais l'athlète actif du
 * sélecteur (qui peut être un profil partagé en lecture). Sans profil
 * sportif, invitation à en créer un.
 *
 * Toutes les règles (check-in dû, tendance, écart à l'objectif) viennent du
 * backend : le panneau affiche et déclenche, il ne recalcule rien.
 */

import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Plus, Scale, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { findOwnProfile } from '@/features/athletes/athleteApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'

import { CheckInBanner } from './CheckInBanner'
import { EntryList } from './EntryList'
import { LogWeightDialog } from './LogWeightDialog'
import { PlanDialog } from './PlanDialog'
import { WeightChartCard } from './WeightChartCard'
import { WeightSummary } from './WeightSummary'
import { useBodyWeightProgress, useWeightEntries, useWeightPlan } from './hooks'
import type { WeightEntry } from './bodyWeightApi'

export function BodyWeightPanel() {
  const { t, i18n } = useTranslation()
  const athletesQuery = useAuthorizedAthletes()

  // Profil « soi » : le backend ne renseigne `email` que pour le propriétaire.
  const ownProfile = athletesQuery.data ? findOwnProfile(athletesQuery.data) : undefined
  const athleteId = ownProfile?.id ?? null

  const progressQuery = useBodyWeightProgress(athleteId)
  const planQuery = useWeightPlan(athleteId)
  const [page, setPage] = useState(1)
  const entriesQuery = useWeightEntries(athleteId, { page })

  const [logOpen, setLogOpen] = useState(false)
  const [editEntry, setEditEntry] = useState<WeightEntry | undefined>(undefined)
  const [planOpen, setPlanOpen] = useState(false)

  // Compte neuf : requêtes désactivées, pas de squelette infini.
  const isPending = athleteId !== null && (progressQuery.isPending || planQuery.isPending)
  const isError = athleteId !== null && progressQuery.isError

  const openCreate = () => {
    setEditEntry(undefined)
    setLogOpen(true)
  }
  const openEdit = (entry: WeightEntry) => {
    setEditEntry(entry)
    setLogOpen(true)
  }

  const progress = progressQuery.data
  const checkIn = progress?.check_in
  const plan = planQuery.data

  let content: ReactNode
  if (athletesQuery.isPending) {
    content = (
      <div className="flex flex-col gap-6" aria-busy>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-40 w-full" />
          ))}
        </div>
        <Skeleton className="h-80 w-full" />
      </div>
    )
  } else if (athletesQuery.isError) {
    content = <ErrorState onRetry={() => void athletesQuery.refetch()} />
  } else if (athleteId === null) {
    // Aucun profil sportif : le suivi pondéral suppose un profil.
    // (EmptyState ne rend pas d'enfants : CTA en lien séparé, pattern F19.)
    content = (
      <div className="flex flex-col items-center gap-4">
        <EmptyState
          title={t('bodyWeight.noProfileTitle')}
          message={t('bodyWeight.noProfileMessage')}
          icon={Scale}
          className="w-full"
        />
        <Button asChild>
          <Link to="/app/account/sport">{t('bodyWeight.noProfileAction')}</Link>
        </Button>
      </div>
    )
  } else {
    content = (
      <>
        {checkIn ? <CheckInBanner checkIn={checkIn} onLogWeight={openCreate} /> : null}

        <WeightSummary progress={progress} loading={isPending} />

        <WeightChartCard
          progress={progress}
          state={
            isPending
              ? 'loading'
              : isError
                ? 'error'
                : (progress?.entry_count ?? 0) === 0
                  ? 'empty'
                  : 'ready'
          }
          onRetry={() => void progressQuery.refetch()}
          emptyMessage={t('bodyWeight.chart.emptyMessage')}
          emptyActionLabel={t('bodyWeight.chart.emptyAction')}
          onEmptyAction={openCreate}
        />

        {/* Plan effectif : objectif, fréquence, rappels — configurables. */}
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4 sm:p-5">
            <div className="min-w-0">
              <p className="text-sm font-medium">{t('bodyWeight.plan.summaryTitle')}</p>
              {plan ? (
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {plan.target_weight_kg !== null
                    ? t('bodyWeight.plan.summaryTarget', {
                        kg: new Intl.NumberFormat(i18n.language, {
                          maximumFractionDigits: 1,
                        }).format(plan.target_weight_kg),
                      })
                    : t('bodyWeight.plan.summaryNoTarget')}
                  {' — '}
                  {/* Intervalle d'un jour : le libellé seul suffit (« Quotidien »),
                      la parenthèse « (tous les 1 jour) » n'apporte rien. */}
                  {plan.interval_days === 1
                    ? t(`bodyWeight.plan.frequencies.${plan.frequency}`)
                    : t('bodyWeight.plan.summaryFrequency', {
                        frequency: t(`bodyWeight.plan.frequencies.${plan.frequency}`),
                        days: plan.interval_days,
                      })}
                  {plan.reminders_enabled ? '' : ` — ${t('bodyWeight.plan.summaryRemindersOff')}`}
                </p>
              ) : (
                <Skeleton className="mt-1 h-4 w-64 max-w-full" />
              )}
            </div>
            <Button variant="secondary" size="sm" onClick={() => setPlanOpen(true)}>
              <Settings2 aria-hidden className="size-4" />
              {t('bodyWeight.plan.configure')}
            </Button>
          </CardContent>
        </Card>

        <EntryList
          athleteId={athleteId}
          entries={entriesQuery.data?.results}
          isPending={entriesQuery.isPending}
          isError={entriesQuery.isError}
          onRetry={() => void entriesQuery.refetch()}
          page={page}
          hasNext={entriesQuery.data?.next != null}
          hasPrevious={entriesQuery.data?.previous != null}
          onPageChange={setPage}
          onEdit={openEdit}
          onCreate={openCreate}
        />

        <LogWeightDialog
          open={logOpen}
          onOpenChange={(open) => {
            setLogOpen(open)
            if (!open) setEditEntry(undefined)
          }}
          athleteId={athleteId}
          entry={editEntry}
        />

        <PlanDialog open={planOpen} onOpenChange={setPlanOpen} athleteId={athleteId} plan={plan} />
      </>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t('appShell.nav.bodyWeight')}
        title={t('bodyWeight.title')}
        description={t('bodyWeight.description')}
        actions={
          athleteId !== null && !athletesQuery.isPending && !athletesQuery.isError ? (
            <Button onClick={openCreate}>
              <Plus aria-hidden className="size-4" />
              {t('bodyWeight.logAction')}
            </Button>
          ) : undefined
        }
      />
      {content}
    </div>
  )
}
