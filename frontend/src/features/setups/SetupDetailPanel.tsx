import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, GitBranch, Lock, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMemo, useState } from 'react'

import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { PlacementGuideCard } from './PlacementGuideCard'
import { PlacementPreviewMap, previewMarkers } from './PlacementPreviewMap'
import { SetupChannelsDialog } from './SetupChannelsDialog'
import { SetupDeleteDialog } from './SetupDeleteDialog'
import { SetupEditDialog } from './SetupEditDialog'
import { SetupNewVersionDialog } from './SetupNewVersionDialog'
import { getSetup, getSetupLineage, setupPhotoUrl } from './setupApi'

/** Libellé du côté (valeurs du backend : `left` / `right` / `na`). */
function sideLabel(t: ReturnType<typeof useTranslation>['t'], side: string): string {
  switch (side) {
    case 'left':
      return t('setups.sides.left')
    case 'right':
      return t('setups.sides.right')
    default:
      return t('setups.sides.na')
  }
}

/**
 * Détail d'un placement (F09) : canaux, aperçu du positionnement sur le schéma
 * anatomique (quand les canaux portent une géométrie), historique des versions
 * (lignée via `parent`), « Nouvelle version » et guides de placement par
 * muscle. Un setup utilisé par une séance est figé : le bandeau l'explique et
 * oriente vers la nouvelle version ; les actions d'édition ne s'affichent que
 * si `editable` (cohérent avec le gel côté backend) et si l'utilisateur a
 * l'écriture. La suppression ne concerne que la version courante non figée —
 * les autres refus (calibrations, versions enfants) restent au backend (409).
 */
export function SetupDetailPanel({
  setupId,
  hasWrite,
  gender,
  onBack,
  onNavigate,
}: {
  setupId: string
  /** Confort d'interface (F07) : le backend reste l'autorité (403/409 gérés). */
  hasWrite: boolean
  /** Silhouette de l'aperçu (sexe du profil athlète, comme l'éditeur visuel). */
  gender: 'male' | 'female'
  onBack: () => void
  /** Navigation vers une autre version de la lignée. */
  onNavigate: (setupId: string) => void
}) {
  const { t, i18n } = useTranslation()
  const [editOpen, setEditOpen] = useState(false)
  const [channelsOpen, setChannelsOpen] = useState(false)
  const [newVersionOpen, setNewVersionOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const {
    data: setup,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.setups.detail(setupId),
    queryFn: () => getSetup(setupId),
  })

  // Lignée (plus ancienne → plus récente) : chaîne `parent` remontée côté client.
  const { data: lineage, isPending: lineagePending } = useQuery({
    queryKey: queryKeys.setups.lineage(setupId),
    queryFn: () => getSetupLineage(setupId),
    enabled: !isPending && !isError,
  })

  // Muscles distincts des canaux (pour les guides de placement).
  const distinctMuscles = useMemo(() => {
    const seen = new Map<string, string>()
    for (const channel of setup?.channels ?? []) {
      if (!seen.has(channel.muscle.id)) seen.set(channel.muscle.id, channel.muscle.name)
    }
    return [...seen.entries()]
  }, [setup])

  const formatDate = (value: string) => {
    try {
      return new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', { dateStyle: 'medium' }).format(
        new Date(value),
      )
    } catch {
      return value
    }
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          {t('setups.backToList')}
        </Button>
        <Card role="alert">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('errorState.defaultMessage')}
            </p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (isPending || setup === undefined) {
    return (
      <div className="space-y-6" aria-busy data-testid="setup-detail-loading">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-48 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </div>
    )
  }

  const frozen = setup.is_used
  // `editable` du backend est cohérent avec le gel : un setup utilisé renvoie
  // `false` même pour un acteur qui porte l'écriture. Le seul chemin de
  // modification d'un setup figé reste « Nouvelle version » (toujours proposée
  // si `hasWrite`).
  const editable = setup.editable && hasWrite

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          {t('setups.backToList')}
        </Button>
        <div className="flex flex-wrap gap-2">
          {editable ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="size-4" aria-hidden />
                {t('setups.edit')}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setChannelsOpen(true)}>
                <Plus className="size-4" aria-hidden />
                {t('setups.channelsAction')}
              </Button>
            </>
          ) : null}
          {hasWrite ? (
            <Button size="sm" onClick={() => setNewVersionOpen(true)}>
              <RefreshCw className="size-4" aria-hidden />
              {t('setups.newVersionAction')}
            </Button>
          ) : null}
          {/* Suppression : seulement sur une version courante non figée. Le
              backend refuse aussi calibrations et versions enfants (409) —
              l'UI n'anticipe que ce qu'elle connaît (`is_current`, `editable`). */}
          {editable && setup.is_current ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 className="size-4" aria-hidden />
              {t('setups.deleteAction')}
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardContent className="space-y-5 pt-6">
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">{setup.name}</h2>
              <Badge variant="outline">{t('setups.version', { version: setup.version })}</Badge>
              <Badge variant={setup.detail_level === 'detailed' ? 'default' : 'secondary'}>
                {t(`setups.levels.${setup.detail_level}`)}
              </Badge>
              {frozen ? (
                <Badge variant="secondary">
                  <Lock className="size-3" aria-hidden />
                  {t('setups.frozen')}
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {t('setups.createdOn', { date: formatDate(setup.created_at) })}
            </p>
            {setup.notes !== '' ? (
              <p className="whitespace-pre-line rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
                {setup.notes}
              </p>
            ) : null}
          </header>

          {frozen ? (
            <div
              role="status"
              className="flex flex-col gap-2 rounded-xl border border-border bg-muted/40 p-4 sm:flex-row sm:items-center"
            >
              <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <p className="text-sm text-muted-foreground">{t('setups.frozenBanner')}</p>
              {hasWrite ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0 sm:ml-auto"
                  onClick={() => setNewVersionOpen(true)}
                >
                  {t('setups.newVersionAction')}
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* Aperçu du positionnement sur le schéma (capteurs géolocalisés
              uniquement — les setups saisis classiquement n'ont pas de
              coordonnées). Les numéros des marqueurs suivent l'index des
              lignes de canaux ci-dessous. */}
          {previewMarkers(setup.channels).length > 0 ? (
            <section aria-label={t('setups.previewTitle')}>
              <h3 className="mb-3 text-sm font-medium">{t('setups.previewTitle')}</h3>
              <PlacementPreviewMap channels={setup.channels} gender={gender} />
            </section>
          ) : null}

          <section aria-label={t('setups.channelsTitle')}>
            <h3 className="mb-3 text-sm font-medium">{t('setups.channelsHeading')}</h3>
            {setup.channels.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('setups.noChannels')}</p>
            ) : (
              <ul className="grid gap-3">
                {setup.channels.map((channel, index) => {
                  const photoUrl = setupPhotoUrl(channel.photo)
                  return (
                    <li
                      key={channel.id}
                      className="rounded-xl border border-border/70 bg-muted/20 p-4"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                        {/* Numéro assorti aux marqueurs de l'aperçu ci-dessus. */}
                        <span
                          aria-hidden="true"
                          className="flex size-5 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
                        >
                          {index + 1}
                        </span>
                        <span className="font-medium">{channel.muscle.name}</span>
                        <Badge variant="outline" className="text-xs">
                          {sideLabel(t, channel.side)}
                        </Badge>
                        <span className="text-muted-foreground">
                          {t('setups.channelNumber', { number: channel.channel_id })}
                        </span>
                        <span className="text-muted-foreground">
                          {channel.device ? channel.device.name : t('setups.noDevice')}
                        </span>
                      </div>
                      <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                        {channel.position_note !== '' ? (
                          <div>
                            <dt className="inline font-medium">
                              {t('setups.form.positionNoteLabel')} :{' '}
                            </dt>
                            <dd className="inline">{channel.position_note}</dd>
                          </div>
                        ) : null}
                        {channel.inter_electrode_distance_mm !== null ? (
                          <div>
                            <dt className="inline font-medium">{t('setups.distance')} : </dt>
                            <dd className="inline">
                              {t('setups.distanceValue', {
                                value: channel.inter_electrode_distance_mm,
                              })}
                            </dd>
                          </div>
                        ) : null}
                        {channel.skin_prep_done !== null ? (
                          <div>
                            <dt className="inline font-medium">
                              {t('setups.form.skinPrepLabel')} :{' '}
                            </dt>
                            <dd className="inline">
                              {channel.skin_prep_done ? t('common.yes') : t('common.no')}
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                      {photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={t('setups.channelPhotoLabel', { muscle: channel.muscle.name })}
                          className="mt-3 max-h-40 w-auto rounded-lg border border-border/60 object-contain"
                        />
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section aria-label={t('setups.lineageTitle')}>
            <h3 className="mb-3 flex items-center gap-1.5 text-sm font-medium">
              <GitBranch className="size-4 text-muted-foreground" aria-hidden />
              {t('setups.lineageTitle')}
            </h3>
            {lineagePending ? (
              <div className="space-y-2" aria-busy>
                <Skeleton className="h-8 w-1/2" />
                <Skeleton className="h-8 w-1/3" />
              </div>
            ) : lineage && lineage.length > 0 ? (
              <ol className="space-y-1.5">
                {lineage.map((version) => (
                  <li key={version.id}>
                    <button
                      type="button"
                      onClick={() => onNavigate(version.id)}
                      className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring ${
                        version.id === setup.id ? 'border-border bg-muted/40' : 'border-transparent'
                      }`}
                    >
                      <span className="font-medium">
                        {t('setups.version', { version: version.version })}
                      </span>
                      {version.is_current ? (
                        <Badge variant="secondary" className="text-xs">
                          {t('setups.currentVersion')}
                        </Badge>
                      ) : null}
                      {version.is_used ? (
                        <Lock className="size-3.5 text-muted-foreground" aria-hidden />
                      ) : null}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {formatDate(version.created_at)}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">{t('setups.noLineage')}</p>
            )}
          </section>

          {distinctMuscles.length > 0 ? (
            <section aria-label={t('setups.guidesTitle')}>
              <h3 className="mb-3 text-sm font-medium">{t('setups.guidesTitle')}</h3>
              <div className="grid gap-3 lg:grid-cols-2">
                {distinctMuscles.map(([muscleId, muscleName]) => (
                  <PlacementGuideCard key={muscleId} muscleId={muscleId} muscleName={muscleName} />
                ))}
              </div>
            </section>
          ) : null}
        </CardContent>
      </Card>

      {editable ? (
        <SetupEditDialog open={editOpen} onOpenChange={setEditOpen} setup={setup} />
      ) : null}
      {editable ? (
        <SetupChannelsDialog open={channelsOpen} onOpenChange={setChannelsOpen} setup={setup} />
      ) : null}
      <SetupNewVersionDialog
        open={newVersionOpen}
        onOpenChange={setNewVersionOpen}
        setup={setup}
        onCreated={(id) => onNavigate(id)}
      />
      <SetupDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        setup={setup}
        onDeleted={onBack}
      />
    </div>
  )
}
