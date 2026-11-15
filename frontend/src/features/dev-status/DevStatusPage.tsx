import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import type { ProbeStatus } from './probes'
import { ENDPOINT_PROBES, type EndpointProbeKey } from './probes'
import { useDevStatus } from './useDevStatus'

/** Jeton de dev collé manuellement : sert uniquement aux sondages de cette page. */
const DEV_TOKEN_STORAGE_KEY = 'emg.dev.token'

function readDevToken(): string | null {
  try {
    return window.localStorage.getItem(DEV_TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

function StatusBadge({ status, label }: { status: ProbeStatus; label: string }) {
  const classes = {
    present: 'bg-primary text-primary-foreground',
    protected: 'bg-secondary text-secondary-foreground',
    absent: 'bg-muted text-muted-foreground',
    error: 'bg-destructive/15 text-destructive',
  }[status]

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${classes}`}
    >
      {label}
    </span>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-6">
      <h2 className="mb-4 text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

/** Page d'état de la pile de dev (`/_dev/status`), montée uniquement en `DEV`. */
export function DevStatusPage() {
  const { t } = useTranslation()
  const [token, setToken] = useState<string | null>(readDevToken)
  const [draft, setDraft] = useState('')
  const { data, isPending, isError, refetch } = useDevStatus(token)

  if (!import.meta.env.DEV) return null

  function saveToken() {
    const value = draft.trim()
    try {
      if (value) window.localStorage.setItem(DEV_TOKEN_STORAGE_KEY, value)
      else window.localStorage.removeItem(DEV_TOKEN_STORAGE_KEY)
    } catch {
      // Stockage indisponible : le jeton reste valable pour la session courante.
    }
    setToken(value || null)
    setDraft('')
  }

  function clearToken() {
    try {
      window.localStorage.removeItem(DEV_TOKEN_STORAGE_KEY)
    } catch {
      // Idem : rien à effacer si le stockage est indisponible.
    }
    setToken(null)
    setDraft('')
  }

  const statusLabel = (status: ProbeStatus) => t(`devStatus.statuses.${status}`)

  return (
    <main className="min-h-screen">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-6 sm:p-10">
        <header className="flex flex-col gap-3">
          <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
            {t('devStatus.eyebrow')}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {t('devStatus.title')}
          </h1>
          <p className="max-w-prose text-base text-muted-foreground">
            {t('devStatus.description')}
          </p>
        </header>

        {isPending && (
          <div className="flex flex-col gap-6" role="status">
            <span className="sr-only">{t('devStatus.loading')}</span>
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-64 animate-pulse rounded-xl bg-muted" />
          </div>
        )}

        {isError && (
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6">
            <p className="font-medium text-destructive">{t('devStatus.errorTitle')}</p>
            <button
              type="button"
              onClick={() => refetch()}
              className="self-start rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t('devStatus.retry')}
            </button>
          </div>
        )}

        {data && (
          <>
            <Section title={t('devStatus.apiSection')}>
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-3">
                  <StatusBadge status={data.api.status} label={statusLabel(data.api.status)} />
                  {data.api.httpStatus !== undefined && (
                    <span className="text-sm text-muted-foreground">
                      HTTP {data.api.httpStatus}
                    </span>
                  )}
                </div>
                {data.api.healthChecks && (
                  <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {(['app', 'database', 'redis'] as const).map((check) => (
                      <div key={check} className="rounded-lg bg-muted px-4 py-3">
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          {t(`devStatus.checks.${check}`)}
                        </dt>
                        <dd className="mt-1 text-sm font-medium">
                          {data.api.healthChecks?.[check]}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </Section>

            <Section title={t('devStatus.versionsSection')}>
              <dl className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-sm text-muted-foreground">{t('devStatus.schemaVersion')}</dt>
                  <dd className="text-sm font-medium">
                    {data.schemaVersion ? (
                      <code className="rounded bg-muted px-1.5 py-0.5">{data.schemaVersion}</code>
                    ) : (
                      t('devStatus.unknownVersion')
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-sm text-muted-foreground">
                    {t('devStatus.protocolVersion')}
                  </dt>
                  <dd className="flex items-center gap-2 text-sm font-medium">
                    {data.protocol.body !== undefined ? (
                      <code className="max-w-[16rem] truncate rounded bg-muted px-1.5 py-0.5 sm:max-w-none">
                        {JSON.stringify(data.protocol.body)}
                      </code>
                    ) : null}
                    <StatusBadge
                      status={data.protocol.status}
                      label={statusLabel(data.protocol.status)}
                    />
                  </dd>
                </div>
              </dl>
            </Section>

            <Section title={t('devStatus.userSection')}>
              <div className="flex flex-col gap-4">
                {data.user ? (
                  <p className="text-sm">
                    <span className="font-medium">
                      {[data.user.first_name, data.user.last_name].filter(Boolean).join(' ')}
                    </span>{' '}
                    <span className="text-muted-foreground">{data.user.email}</span>
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('devStatus.notConnected')}</p>
                )}
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault()
                    saveToken()
                  }}
                >
                  <label htmlFor="dev-token" className="text-sm font-medium">
                    {t('devStatus.tokenLabel')}
                  </label>
                  <input
                    id="dev-token"
                    type="password"
                    autoComplete="off"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                  />
                  <p className="text-xs text-muted-foreground">{t('devStatus.tokenHint')}</p>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      {t('devStatus.tokenSave')}
                    </button>
                    <button
                      type="button"
                      onClick={clearToken}
                      disabled={!token}
                      className="rounded-full bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t('devStatus.tokenClear')}
                    </button>
                  </div>
                </form>
              </div>
            </Section>

            <Section title={t('devStatus.endpointsSection')}>
              <p className="mb-4 text-sm text-muted-foreground">{t('devStatus.endpointsHint')}</p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('devStatus.columns.endpoint')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('devStatus.columns.path')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('devStatus.columns.feature')}
                      </th>
                      <th scope="col" className="py-2 font-medium">
                        {t('devStatus.columns.status')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ENDPOINT_PROBES.map((probe) => {
                      const result = data.endpoints[probe.key as EndpointProbeKey]
                      return (
                        <tr key={probe.key} className="border-b border-border last:border-0">
                          <th scope="row" className="py-2.5 pr-4 font-medium">
                            {t(`devStatus.endpoints.${probe.key}`)}
                          </th>
                          <td className="py-2.5 pr-4">
                            <code className="text-xs text-muted-foreground">{probe.path}</code>
                          </td>
                          <td className="py-2.5 pr-4 text-muted-foreground">{probe.feature}</td>
                          <td className="py-2.5">
                            <StatusBadge
                              status={result.status}
                              label={statusLabel(result.status)}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Section>
          </>
        )}

        <footer className="flex justify-end pb-4">
          <LanguageSwitcher />
        </footer>
      </div>
    </main>
  )
}
