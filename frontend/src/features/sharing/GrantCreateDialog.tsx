import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { ApiError } from '@/api/client'
import type { components } from '@/api/schema'
import { queryKeys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { listCoaches } from '@/features/coaches/coachApi'
import { listTeams } from '@/features/teams/teamApi'
import { cn } from '@/lib/utils'

import { createGrant, type CreateGrantInput } from './grantsApi'
import { ACCESS_SCOPES, scopeLabelKey } from './scopes'

type Team = components['schemas']['Team']

interface GrantFormValues {
  granteeType: 'coach' | 'team'
  coachId: string
  teamId: string
  scopes: string[]
  expiresAt: string
}

/** Date du jour en UTC : le backend compare `expires_at` à l'heure UTC. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

function buildSchema(t: TFunction) {
  return z
    .object({
      granteeType: z.enum(['coach', 'team']),
      coachId: z.string(),
      teamId: z.string(),
      scopes: z.array(z.string()),
      expiresAt: z.string(),
    })
    .superRefine((value, ctx) => {
      if (value.granteeType === 'coach' && !value.coachId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['coachId'],
          message: t('sharing.form.recipientRequired'),
        })
      } else if (value.granteeType === 'team' && !value.teamId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['teamId'],
          message: t('sharing.form.recipientRequired'),
        })
      }
      if (value.scopes.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['scopes'],
          message: t('sharing.form.scopesHint'),
        })
      }
      // Date seule : le backend la parse à minuit UTC ; « aujourd'hui » est donc déjà passé.
      if (value.expiresAt && value.expiresAt <= todayIso()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['expiresAt'],
          message: t('sharing.form.expiresAtInvalid'),
        })
      }
    })
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function createErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'conflict':
        return t('sharing.errors.conflict')
      case 'invalid_scope':
        return t('sharing.errors.invalidScope')
      case 'invalid_grantee':
        return t('sharing.errors.invalidGrantee')
      case 'invalid_expiry':
        return t('sharing.errors.invalidExpiry')
      case 'forbidden':
        return t('sharing.errors.forbidden')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Création d'un partage (F07) : destinataire (coach de l'annuaire ou équipe
 * dont je fais partie), au moins un scope, date d'expiration optionnelle.
 * Le backend reste l'autorité (`forbidden` 403 e-mail non vérifié, `conflict`
 * 409 partage déjà existant, `invalid_*` 400).
 */
export function GrantCreateDialog({
  open,
  onOpenChange,
  athleteId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** ID du propre profil sportif (le partage ne concerne que « moi »). */
  athleteId: string
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [coachQuery, setCoachQuery] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const form = useForm<GrantFormValues>({
    resolver: zodResolver(buildSchema(t)),
    defaultValues: { granteeType: 'coach', coachId: '', teamId: '', scopes: [], expiresAt: '' },
  })

  const granteeType = form.watch('granteeType')
  const coachId = form.watch('coachId')
  const teamId = form.watch('teamId')
  const scopes = form.watch('scopes')
  const expiresAt = form.watch('expiresAt')

  // Annuaire des coachs : recherche sur la structure (l'e-mail n'est jamais exposé).
  const trimmedQuery = coachQuery.trim()
  const coachesQuery = useQuery({
    queryKey: queryKeys.coaches.search(trimmedQuery),
    enabled: open,
    queryFn: () => listCoaches(1, trimmedQuery ? { organization_name: trimmedQuery } : {}),
  })
  // Équipes dont je fais partie (page 1) : le dialogue ne vise que mes équipes.
  const teamsQuery = useQuery({
    queryKey: queryKeys.teams.list(1),
    enabled: open,
    queryFn: () => listTeams(1),
  })

  // À la fermeture : état propre pour la prochaine ouverture.
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      form.reset()
      setCoachQuery('')
      setFormError(null)
    }
    onOpenChange(next)
  }

  const onSubmit = async (values: GrantFormValues) => {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setFormError(null)
    const payload: CreateGrantInput = {
      athlete: athleteId,
      grantee_type: values.granteeType,
      grantee_id: values.granteeType === 'coach' ? values.coachId : values.teamId,
      scopes: values.scopes,
      expires_at: values.expiresAt || null,
    }
    try {
      await createGrant(payload)
      toast(t('sharing.created'))
      handleOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.grants.all })
    } catch (error) {
      setFormError(createErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  const teams = teamsQuery.data?.results ?? []

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('sharing.createTitle')}</DialogTitle>
          <DialogDescription>{t('sharing.createDescription')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
          {formError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <Tabs
            value={granteeType}
            onValueChange={(value) =>
              form.setValue('granteeType', value as GrantFormValues['granteeType'], {
                shouldValidate: true,
              })
            }
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="coach">{t('sharing.form.coachTab')}</TabsTrigger>
              <TabsTrigger value="team">{t('sharing.form.teamTab')}</TabsTrigger>
            </TabsList>

            <TabsContent value="coach" className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="grant-coach-search" className="text-sm font-medium">
                  {t('sharing.form.coachSearchLabel')}
                </label>
                <Input
                  id="grant-coach-search"
                  value={coachQuery}
                  onChange={(event) => setCoachQuery(event.target.value)}
                  placeholder={t('sharing.form.coachSearchPlaceholder')}
                />
              </div>
              {form.formState.errors.coachId ? (
                <p role="alert" className="text-sm text-destructive">
                  {form.formState.errors.coachId.message}
                </p>
              ) : null}
              {coachesQuery.isPending ? (
                <div className="space-y-2" aria-busy>
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ) : coachesQuery.data && coachesQuery.data.results.length > 0 ? (
                <ul
                  role="listbox"
                  aria-label={t('sharing.form.coachSearchLabel')}
                  className="max-h-56 space-y-1 overflow-y-auto"
                >
                  {coachesQuery.data.results.map((coach) => {
                    const selected = coachId === coach.id
                    return (
                      <li key={coach.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() =>
                            form.setValue('coachId', coach.id, { shouldValidate: true })
                          }
                          className={cn(
                            'w-full rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-(--duration-fast)',
                            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                            selected
                              ? 'border-primary bg-accent text-accent-foreground'
                              : 'border-border hover:bg-muted',
                          )}
                        >
                          {coach.organization_name?.trim() || `#${coach.id.slice(0, 8)}`}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t('sharing.form.coachNotFound')}</p>
              )}
            </TabsContent>

            <TabsContent value="team">
              {teamsQuery.isPending ? (
                <Skeleton className="h-10 w-full" aria-busy />
              ) : teams.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('sharing.form.noTeams')}</p>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="grant-team-select" className="text-sm font-medium">
                    {t('sharing.form.recipientLabel')}
                  </label>
                  <Select
                    value={teamId}
                    onValueChange={(value) =>
                      form.setValue('teamId', value, { shouldValidate: true })
                    }
                  >
                    <SelectTrigger id="grant-team-select">
                      <SelectValue placeholder={t('sharing.form.recipientLabel')} />
                    </SelectTrigger>
                    <SelectContent>
                      {teams.map((team: Team) => (
                        <SelectItem key={team.id} value={team.id}>
                          {team.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {form.formState.errors.teamId ? (
                <p role="alert" className="text-sm text-destructive">
                  {form.formState.errors.teamId.message}
                </p>
              ) : null}
            </TabsContent>
          </Tabs>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('sharing.form.scopesLabel')}</legend>
            <p className="text-xs text-muted-foreground">{t('sharing.form.scopesHint')}</p>
            {form.formState.errors.scopes ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.scopes.message}
              </p>
            ) : null}
            <div className="grid gap-2 sm:grid-cols-2">
              {ACCESS_SCOPES.map((scope) => {
                const key = scopeLabelKey(scope)
                return (
                  <label
                    key={scope}
                    htmlFor={`grant-scope-${scope}`}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/60"
                  >
                    <Checkbox
                      id={`grant-scope-${scope}`}
                      checked={scopes.includes(scope)}
                      onCheckedChange={(checked) => {
                        const next =
                          checked === true ? [...scopes, scope] : scopes.filter((s) => s !== scope)
                        form.setValue('scopes', next, { shouldValidate: true })
                      }}
                    />
                    <span>{key ? t(key) : scope}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <label htmlFor="grant-expires-at" className="text-sm font-medium">
              {t('sharing.form.expiresAtLabel')}
            </label>
            <Input
              id="grant-expires-at"
              type="date"
              min={todayIso()}
              value={expiresAt}
              onChange={(event) =>
                form.setValue('expiresAt', event.target.value, { shouldValidate: true })
              }
            />
            <p className="text-xs text-muted-foreground">{t('sharing.form.expiresAtHint')}</p>
            {form.formState.errors.expiresAt ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.expiresAt.message}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
              disabled={submitting}
            >
              {t('common.close')}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t('sharing.submitting') : t('sharing.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
