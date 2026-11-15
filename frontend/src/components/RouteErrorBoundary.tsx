import { Component, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

interface BoundaryProps {
  children: ReactNode
}

interface BoundaryState {
  hasError: boolean
}

/** Repli sobre affiché quand une page de la route lève une erreur (F05). */
function ErrorFallback() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-title font-semibold tracking-tight">{t('errors.boundaryTitle')}</h1>
      <p className="max-w-prose text-base text-muted-foreground">{t('errors.boundaryMessage')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => window.location.reload()}>{t('errors.reload')}</Button>
        <Button variant="secondary" onClick={() => navigate('/app')}>
          {t('errors.backToDashboard')}
        </Button>
      </div>
    </div>
  )
}

class RouteErrorBoundaryClass extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false }

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: unknown): void {
    // On ne journalise jamais l'objet d'erreur lui-même (il peut porter des
    // détails de requête) : uniquement son nom, sans jeton ni URL (F05).
    console.error('RouteErrorBoundary:', error instanceof Error ? error.name : 'error')
  }

  render() {
    return this.state.hasError ? <ErrorFallback /> : this.props.children
  }
}

/**
 * Limite d'erreur par route (F05) : chaque navigation vers une nouvelle page
 * remonte la limite (clé sur le chemin), donc l'état « en erreur » ne persiste
 * pas d'une page à l'autre.
 */
export function RouteErrorBoundary({ children }: BoundaryProps) {
  const location = useLocation()
  return <RouteErrorBoundaryClass key={location.pathname}>{children}</RouteErrorBoundaryClass>
}
