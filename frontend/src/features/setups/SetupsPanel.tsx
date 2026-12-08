import { useQuery } from '@tanstack/react-query'
import { LayoutGrid, Lock, Plus, Users } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'

import { queryKeys } from '@/api/queryKeys'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { findOwnProfile } from '@/features/athletes/athleteApi'
import { useAthleteAccess } from '@/features/athletes/useAthleteAccess'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

import { CalibrationsSection } from './CalibrationsSection'
import { CompareView } from './CompareView'
import { SetupCreateDialog } from './SetupCreateDialog'
import { SetupDetailPanel } from './SetupDetailPanel'
import { VisualPlacementEditor } from './VisualPlacementEditor'
import { listCurrentSetups, type SensorSetup } from './setupApi'

type View = 'list' | 'compare' | 'calibrations' | 'visual'

/** Badge du niveau de détail (valeur du backend : `simple` / `detailed`). */
function DetailLevelBadge({ setup }: { setup: SensorSetup }) {
  const { t } = useTranslation()
  return (
    <Badge variant={setup.detail_level === 'detailed' ? 'default' : 'secondary'}>
      {t(`setups.levels.${setup.detail_level}`)}
    </Badge>
  )
}

/**
 * Placements de capteurs et calibrations (F09) : liste des versions courantes
 * du sportif actif, assistant de création, comparaison de deux placements et
 * calibrations. Le détail d'un setup s'ouvre via `?setup=<id>`.
 */
export function SetupsPanel() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [createOpen, setCreateOpen] = useState(false)

  // Sportif cible : l'athlète actif (coach) ou le propre profil (sportif).
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId)
  const {
    data: athletes,
    isPending: athletesPending,
    isError: athletesError,
    refetch: refetchAthletes,
  } = useAuthorizedAthletes()
  const ownProfile = findOwnProfile(athletes ?? [])
  const access = useAthleteAccess()
  const targetAthleteId = activeAthleteId ?? ownProfile?.id ?? null

  const view: View =
    searchParams.get('view') === 'compare'
      ? 'compare'
      : searchParams.get('view') === 'calibrations'
        ? 'calibrations'
        : searchParams.get('view') === 'visual' && access.hasWrite
          ? 'visual'
          : 'list'
  const selectedSetupId = searchParams.get('setup')

  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)
  const setParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams)
    if (value === null) params.delete(key)
    else params.set(key, value)
    setSearchParams(params)
  }

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.setups.currentList(targetAthleteId ?? '', page),
    queryFn: () => listCurrentSetups(targetAthleteId as string, page),
    enabled: targetAthleteId !== null,
  })

  const setups = data?.results ?? []

  // Silhouette des schémas (éditeur visuel + aperçu du détail) : sexe du
  // profil athlète cible, sinon `male`.
  const targetGender =
    (athletes ?? []).find((athlete) => athlete.id === targetAthleteId)?.sex === 'female'
      ? 'female'
      : 'male'

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('setups.eyebrow')}
        title={t('setups.title')}
        description={t('setups.description')}
        actions={
          access.hasWrite && targetAthleteId !== null ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" aria-hidden />
              {t('setups.newSetup')}
            </Button>
          ) : undefined
        }
      />

      {/* Le paramètre `setup` prime sur les onglets (détail en pleine page). */}
      {selectedSetupId !== null ? (
        <SetupDetailPanel
          setupId={selectedSetupId}
          hasWrite={access.hasWrite}
          gender={targetGender}
          onBack={() => setParam('setup', null)}
          onNavigate={(id) => setParam('setup', id)}
        />
      ) : (
        <Tabs
          value={view}
          onValueChange={(value) => setParam('view', value === 'list' ? null : value)}
        >
          <TabsList className="w-fit">
            <TabsTrigger value="list">{t('setups.tab.placements')}</TabsTrigger>
            <TabsTrigger value="compare">{t('setups.tab.compare')}</TabsTrigger>
            <TabsTrigger value="calibrations">{t('setups.tab.calibrations')}</TabsTrigger>
            {access.hasWrite && targetAthleteId !== null ? (
              <TabsTrigger value="visual">{t('setups.visual.tab')}</TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="list">
            <Card>
              <CardContent className="space-y-4 pt-6">
                <p className="text-sm text-muted-foreground" aria-live="polite">
                  {t('setups.count', { count: data?.count ?? 0 })}
                </p>

                {isError ? (
                  <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
                    <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
                    <p className="max-w-sm text-sm text-muted-foreground">
                      {t('errorState.defaultMessage')}
                    </p>
                    <Button variant="secondary" size="sm" onClick={() => void refetch()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                ) : athletesPending || (targetAthleteId !== null && isPending) ? (
                  <div className="space-y-3" aria-busy data-testid="setups-loading">
                    {[0, 1, 2].map((row) => (
                      <Skeleton key={row} className="h-16 w-full rounded-xl" />
                    ))}
                  </div>
                ) : targetAthleteId === null ? (
                  // Sans athlète cible la requête est désactivée (isPending resterait
                  // vrai à jamais) : état vide dédié plutôt que squelette éternel.
                  athletesError ? (
                    <div
                      role="alert"
                      className="flex flex-col items-center gap-3 py-10 text-center"
                    >
                      <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
                      <p className="max-w-sm text-sm text-muted-foreground">
                        {t('errorState.defaultMessage')}
                      </p>
                      <Button variant="secondary" size="sm" onClick={() => void refetchAthletes()}>
                        {t('common.retry')}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2 py-10 text-center">
                      <Users className="size-8 text-muted-foreground/60" aria-hidden />
                      <p className="text-sm font-medium">{t('setups.selectAthleteTitle')}</p>
                      <p className="max-w-sm text-sm text-muted-foreground">
                        {t('setups.selectAthleteMessage')}
                      </p>
                    </div>
                  )
                ) : setups.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-center">
                    <LayoutGrid className="size-8 text-muted-foreground/60" aria-hidden />
                    <p className="text-sm font-medium">{t('setups.emptyTitle')}</p>
                    <p className="max-w-sm text-sm text-muted-foreground">
                      {t('setups.emptyMessage')}
                    </p>
                    {access.hasWrite && targetAthleteId !== null ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-2"
                        onClick={() => setCreateOpen(true)}
                      >
                        {t('setups.newSetup')}
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <>
                    <ul className="grid gap-3 sm:grid-cols-2">
                      {setups.map((setup) => (
                        <li key={setup.id}>
                          <Link
                            to={`?setup=${setup.id}`}
                            className="block rounded-xl border border-border/70 bg-muted/20 p-4 transition-colors hover:border-border hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <p className="min-w-0 truncate text-sm font-medium">{setup.name}</p>
                              {setup.is_used ? (
                                <Badge variant="secondary" className="shrink-0">
                                  <Lock className="size-3" aria-hidden />
                                  {t('setups.frozen')}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {t('setups.version', { version: setup.version })}
                            </p>
                            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <DetailLevelBadge setup={setup} />
                              <span>
                                {t('setups.channelCount', { count: setup.channels.length })}
                              </span>
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>

                    {data?.next ? (
                      <div className="flex justify-center">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setParam('page', String(page + 1))}
                        >
                          {t('common.nextPage')}
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="compare">
            <CompareView
              setups={setups}
              isPending={isPending}
              valueA={searchParams.get('a')}
              valueB={searchParams.get('b')}
              onParam={(key, value) => setParam(key, value)}
            />
          </TabsContent>

          <TabsContent value="calibrations">
            <CalibrationsSection
              athleteId={targetAthleteId}
              hasWrite={access.hasWrite}
              setups={setups}
            />
          </TabsContent>

          {access.hasWrite && targetAthleteId !== null ? (
            <TabsContent value="visual">
              <VisualPlacementEditor
                athleteId={targetAthleteId}
                defaultGender={targetGender}
                onCreated={() => setParam('view', null)}
              />
            </TabsContent>
          ) : null}
        </Tabs>
      )}

      {targetAthleteId !== null ? (
        <SetupCreateDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          athleteId={targetAthleteId}
        />
      ) : null}
    </div>
  )
}
