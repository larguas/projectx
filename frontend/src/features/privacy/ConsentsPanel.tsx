import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { acceptConsent, getConsents, type PrivacyConsents } from './privacyApi'

/** Documents légaux rattachés à une page légale (F20). */
const LEGAL_PAGE_BY_DOCUMENT: Record<string, string> = {
  terms: '/legal/cgu',
  privacy: '/legal/confidentialite',
}

/** Clés i18n des libellés de document (repli sur le titre backend si inconnu). */
const DOCUMENT_TITLE_KEY: Record<string, string> = {
  terms: 'privacy.consents.documentTitles.terms',
  privacy: 'privacy.consents.documentTitles.privacy',
}

/**
 * Documents requis manquants (ceux qui ne sont pas encore acceptés).
 * « mine » ne contient que les documents déjà enregistrés — les absents sont
 * donc exactement les documents requis non acceptés.
 */
function missingDocuments(consents: PrivacyConsents | undefined) {
  if (!consents) return []
  const accepted = new Set(consents.mine.map((c) => c.document))
  return consents.required.filter((d) => !accepted.has(d.document))
}

/**
 * « Consentements » (F20) : documents légaux requis (version courante) et mes
 * réponses. La modale « nouveau document à accepter » est globale (montée dans
 * l'application) ; ce panneau n'en rend que la liste et l'historique.
 */
export function ConsentsPanel() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [isAccepting, setIsAccepting] = useState(false)

  const query = useQuery({
    queryKey: queryKeys.privacy.consents(),
    queryFn: getConsents,
  })

  const missing = useMemo(() => missingDocuments(query.data), [query.data])

  /** Acceptation d'un document unique (bouton dans la liste). */
  const acceptOneMutation = useMutation({
    mutationFn: (doc: { document: string; version: string }) =>
      acceptConsent(doc.document, doc.version),
    onMutate: () => setIsAccepting(true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.privacy.consents() })
      toast(t('privacy.consents.modalSuccess'))
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('privacy.consents.modalError'),
      )
    },
    onSettled: () => setIsAccepting(false),
  })

  const acceptedAtLabel = (value: string) => {
    try {
      return new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    } catch {
      return value
    }
  }

  const documentTitle = (doc: { document: string; title: string }) => {
    const key = DOCUMENT_TITLE_KEY[doc.document]
    return key ? t(key) : doc.title
  }

  const legalLink = (document: string) =>
    LEGAL_PAGE_BY_DOCUMENT[document] ?? '/legal/confidentialite'

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle>{t('privacy.consents.title')}</CardTitle>
        <CardDescription>{t('privacy.consents.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {query.error ? (
          <ErrorState
            title={t('privacy.consents.errorTitle')}
            message={t('privacy.consents.errorMessage')}
            onRetry={() => void query.refetch()}
          />
        ) : query.isPending ? (
          <div aria-busy data-testid="consents-loading" className="space-y-3">
            {[0, 1].map((row) => (
              <Skeleton key={row} className="h-14 w-full" />
            ))}
          </div>
        ) : (
          <>
            {/* Documents requis manquants */}
            <section aria-labelledby="privacy-consents-required" className="space-y-2">
              <h2 id="privacy-consents-required" className="text-sm font-semibold">
                {t('privacy.consents.requiredTitle')}
              </h2>
              {missing.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t('privacy.consents.requiredEmpty')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {missing.map((doc) => (
                    <li
                      key={doc.document}
                      className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium">{documentTitle(doc)}</span>
                        <Link
                          to={legalLink(doc.document)}
                          className="text-sm text-link underline-offset-4 hover:underline"
                        >
                          {t('privacy.consents.linkLabel')}
                        </Link>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => acceptOneMutation.mutate(doc)}
                        disabled={isAccepting}
                      >
                        {isAccepting ? <Loader2 aria-hidden className="animate-spin" /> : null}
                        {t('privacy.consents.acceptButton')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Mes consentements */}
            <section aria-labelledby="privacy-consents-mine" className="space-y-2">
              <h2 id="privacy-consents-mine" className="text-sm font-semibold">
                {t('privacy.consents.mineTitle')}
              </h2>
              {query.data && query.data.mine.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('privacy.consents.mineEmpty')}</p>
              ) : (
                <ul className="space-y-2">
                  {(query.data?.mine ?? []).map((consent) => (
                    <li
                      key={consent.document}
                      className="flex flex-col gap-1 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="text-sm font-medium">
                        {documentTitle({ document: consent.document, title: '' })}
                      </span>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Badge variant="secondary">
                          {t('privacy.consents.versionSuffix', { version: consent.version })}
                        </Badge>
                        <span>
                          {t('privacy.consents.acceptedAtLabel', {
                            date: acceptedAtLabel(consent.accepted_at),
                          })}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="text-xs leading-relaxed text-muted-foreground">
              {t('privacy.consents.reviewNote')}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
