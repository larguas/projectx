import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { getCoach } from '@/features/coaches/coachApi'
import { getTeam } from '@/features/teams/teamApi'

import type { Grant } from './grantsApi'
import { scopeLabelKey } from './scopes'

/** Variantes de badge par statut (les statuts terminaux sont neutres). */
const STATUS_VARIANTS: Record<
  Grant['status'],
  'warning' | 'success' | 'secondary' | 'destructive'
> = {
  pending: 'warning',
  active: 'success',
  revoked: 'secondary',
  expired: 'destructive',
  denied: 'destructive',
}

/** Badge de statut du partage. */
export function GrantStatusBadge({ status }: { status: Grant['status'] }) {
  const { t } = useTranslation()
  return <Badge variant={STATUS_VARIANTS[status]}>{t(`grants.statuses.${status}`)}</Badge>
}

/** Scopes accordés, en langage clair (un scope inconnu s'affiche tel quel). */
export function GrantScopeChips({ scopes }: { scopes: string[] }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap gap-1.5">
      {scopes.map((scope) => {
        const key = scopeLabelKey(scope)
        return (
          <Badge key={scope} variant="outline" className="font-normal">
            {key ? t(key) : scope}
          </Badge>
        )
      })}
    </div>
  )
}

/**
 * Nom du bénéficiaire. Le backend n'expose que les IDs (`grantee_coach_id` /
 * `grantee_team_id`) : on résout le nom via l'annuaire (coach) ou l'équipe,
 * en cache ; en attendant (ou si la requête échoue), un ID tronqué.
 */
export function GrantRecipientName({ grant }: { grant: Grant }) {
  const coachQuery = useQuery({
    queryKey: queryKeys.coaches.detail(grant.grantee_coach_id),
    queryFn: () => getCoach(grant.grantee_coach_id),
    enabled: grant.grantee_type === 'coach',
  })
  const teamQuery = useQuery({
    queryKey: queryKeys.teams.detail(grant.grantee_team_id),
    queryFn: () => getTeam(grant.grantee_team_id),
    enabled: grant.grantee_type === 'team',
  })

  const name =
    grant.grantee_type === 'team'
      ? teamQuery.data?.name || `#${grant.grantee_team_id.slice(0, 8)}`
      : coachQuery.data?.organization_name?.trim() || `#${grant.grantee_coach_id.slice(0, 8)}`

  return <span className="font-medium">{name}</span>
}

/** Badge du type de bénéficiaire (coach ou équipe). */
export function GrantTypeBadge({ granteeType }: { granteeType: Grant['grantee_type'] }) {
  const { t } = useTranslation()
  return <Badge variant="secondary">{t(`grants.granteeTypes.${granteeType}`)}</Badge>
}

/**
 * Ligne d'un partage : carte empilée sur mobile, rangée de tableau sur desktop.
 * Le bouton « Révoquer » n'apparaît que pour les partages en cours (pending/active).
 */
export function GrantRow({
  grant,
  canRevoke,
  expiresAtLabel,
  onRevoke,
}: {
  grant: Grant
  canRevoke: boolean
  /** Libellé de la date d'expiration (ou « sans limite »), formaté par le parent. */
  expiresAtLabel: string
  onRevoke: (grant: Grant) => void
}) {
  const { t } = useTranslation()

  return (
    <li className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <p className="truncate text-sm">
            <GrantRecipientName grant={grant} /> <GrantTypeBadge granteeType={grant.grantee_type} />
          </p>
          <GrantStatusBadge status={grant.status} />
        </div>
        {canRevoke ? (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => onRevoke(grant)}
          >
            {t('sharing.revokeButton')}
          </Button>
        ) : null}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t('sharing.columns.scopes')}</dt>
        <dd>
          <GrantScopeChips scopes={grant.scopes} />
        </dd>
        <dt className="text-muted-foreground">{t('sharing.columns.expiresAt')}</dt>
        <dd>{expiresAtLabel}</dd>
      </dl>
    </li>
  )
}
