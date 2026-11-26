import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight, Sparkles } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useAuth } from '@/features/authentication/useAuth'

interface UpgradePromptProps {
  /** Titre de la carte (défaut i18n). */
  title?: string
  /** Message honnête sous le titre (défaut i18n). */
  message?: string
  /** Libellé de la CTA (défaut i18n). */
  ctaLabel?: string
  /** Cible de la CTA ; défaut : /app/settings/billing (authentifié) ou /pricing. */
  ctaHref?: string
  /** Action au clic de la CTA (remplace le lien). */
  onCta?: () => void
}

/**
 * Invitation à mettre à niveau (F19) : carte en pointillés, accent discret.
 * La cible par défaut dépend de l'état d'authentification — un visiteur anonyme
 * est envoyé vers les offres publiques, un utilisateur connecté vers ses réglages.
 */
export function UpgradePrompt({ title, message, ctaLabel, ctaHref, onCta }: UpgradePromptProps) {
  const { t } = useTranslation()
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const href = ctaHref ?? (authenticated ? '/app/settings/billing' : '/pricing')

  return (
    <div
      role="status"
      className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-primary/50 bg-card/50 px-6 py-8 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-primary/10">
        <Sparkles aria-hidden="true" className="size-6 text-primary" />
      </span>
      <Badge variant="primary">{t('billing.upgradePrompt.badge')}</Badge>
      <div className="flex flex-col gap-1.5">
        <p className="text-subheading font-semibold tracking-tight text-foreground">
          {title ?? t('billing.upgradePrompt.title')}
        </p>
        <p className="max-w-prose text-sm text-muted-foreground">
          {message ?? t('billing.upgradePrompt.message')}
        </p>
      </div>
      {onCta ? (
        <Button type="button" className="w-full sm:w-auto" onClick={onCta}>
          {ctaLabel ?? t('billing.upgradePrompt.cta')}
          <ArrowRight aria-hidden="true" />
        </Button>
      ) : (
        <Button asChild className="w-full sm:w-auto">
          <Link to={href}>
            {ctaLabel ?? t('billing.upgradePrompt.cta')}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      )}
    </div>
  )
}
