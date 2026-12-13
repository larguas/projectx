/**
 * F24 — Suivi des mensurations : contenu de l'onglet « Mensurations ».
 *
 * Le suivi est strictement PERSONNEL (API propriétaire uniquement) : la page
 * utilise toujours le PROPRE profil sportif — jamais l'athlète actif du
 * sélecteur (qui peut être un profil partagé en lecture). Sans profil sportif,
 * invitation à en créer un (même motif que le suivi pondéral, F22).
 *
 * Toutes les règles (dernière valeur, écart, compteur) viennent du backend :
 * le panneau affiche et déclenche, il ne recalcule rien. Le mannequin de
 * SAISIE vit dans le dialogue (`SessionDialog`) ; ici, la carte « Dernières
 * mensurations » (mannequin en lecture seule, à côté des courbes) + l'historique.
 */

import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Plus, Ruler } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { findOwnProfile } from '@/features/athletes/athleteApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'

import { LatestBodyCard } from './LatestBodyCard'
import { MeasurementsChartCard } from './MeasurementsChartCard'
import { SessionDialog } from './SessionDialog'
import { SessionList } from './SessionList'
import type { MeasurementGender } from './measurement-points'
import { useMeasurementEntries, useMeasurementProgress, useMeasurementSites } from './hooks'
import type { MeasurementEntry } from './measurementsApi'

export function MeasurementsPanel() {
  const { t } = useTranslation()
  const athletesQuery = useAuthorizedAthletes()

  // Profil « soi » : le backend ne renseigne `email` que pour le propriétaire.
  const ownProfile = athletesQuery.data ? findOwnProfile(athletesQuery.data) : undefined
  const athleteId = ownProfile?.id ?? null

  const sitesQuery = useMeasurementSites(athleteId)
  const progressQuery = useMeasurementProgress(athleteId)
  const [page, setPage] = useState(1)
  const entriesQuery = useMeasurementEntries(athleteId, { page })

  const [sessionOpen, setSessionOpen] = useState(false)
  const [editEntry, setEditEntry] = useState<MeasurementEntry | undefined>(undefined)

  // Silhouette par défaut : sexe du profil (`non_binary`/absent → homme).
  const defaultGender: MeasurementGender = ownProfile?.sex === 'female' ? 'female' : 'male'

  const openCreate = () => {
    setEditEntry(undefined)
    setSessionOpen(true)
  }
  const openEdit = (entry: MeasurementEntry) => {
    setEditEntry(entry)
    setSessionOpen(true)
  }

  const progress = progressQuery.data
  const sites = sitesQuery.data

  // État des cartes (courbes + dernières mensurations) : chargement → erreur
  // → vide → prêt (mêmes requêtes : catalogue + progression).
  const dataState =
    sitesQuery.isPending || progressQuery.isPending
      ? 'loading'
      : sitesQuery.isError || progressQuery.isError
        ? 'error'
        : (progress?.session_count ?? 0) === 0
          ? 'empty'
          : 'ready'

  let content: ReactNode
  if (athletesQuery.isPending) {
    content = (
      <div className="flex flex-col gap-6" aria-busy>
        <Skeleton className="h-80 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  } else if (athletesQuery.isError) {
    content = <ErrorState onRetry={() => void athletesQuery.refetch()} />
  } else if (athleteId === null) {
    // Aucun profil sportif : le suivi suppose un profil.
    // (EmptyState ne rend pas d'enfants : CTA en lien séparé, pattern F19.)
    content = (
      <div className="flex flex-col items-center gap-4">
        <EmptyState
          title={t('bodyMeasurements.noProfileTitle')}
          message={t('bodyMeasurements.noProfileMessage')}
          icon={Ruler}
          className="w-full"
        />
        <Button asChild>
          <Link to="/app/account/sport">{t('bodyMeasurements.noProfileAction')}</Link>
        </Button>
      </div>
    )
  } else {
    content = (
      <>
        <div className="flex justify-end">
          <Button onClick={openCreate}>
            <Plus aria-hidden className="size-4" />
            {t('bodyMeasurements.newSessionAction')}
          </Button>
        </div>

        {/* État actuel des mesures sur le corps + courbes : côte à côte sur
            grand écran (le corps en colonne fixe), empilés en dessous. Les deux
            cartes partagent la MÊME hauteur (grille étirée : le graphique prend
            la hauteur restante de sa carte). */}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <MeasurementsChartCard
            progress={progress}
            sites={sites}
            state={dataState}
            fill
            onRetry={() => {
              void sitesQuery.refetch()
              void progressQuery.refetch()
            }}
            emptyMessage={t('bodyMeasurements.chart.emptyMessage')}
            emptyActionLabel={t('bodyMeasurements.chart.emptyAction')}
            onEmptyAction={openCreate}
          />

          <LatestBodyCard
            progress={progress}
            sites={sites}
            state={dataState}
            defaultGender={defaultGender}
            onRetry={() => {
              void sitesQuery.refetch()
              void progressQuery.refetch()
            }}
            emptyMessage={t('bodyMeasurements.latest.emptyMessage')}
          />
        </div>

        <SessionList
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

        <SessionDialog
          open={sessionOpen}
          onOpenChange={(open) => {
            setSessionOpen(open)
            if (!open) setEditEntry(undefined)
          }}
          athleteId={athleteId}
          entry={editEntry}
          sites={sites}
          defaultGender={defaultGender}
        />
      </>
    )
  }

  return <div className="flex flex-col gap-6">{content}</div>
}
