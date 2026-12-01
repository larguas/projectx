import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ArrowRight, Sparkles } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

interface CoachAccessUpgradeProps {
  /** Cible de la CTA ; défaut : /app/account/billing. */
  ctaHref?: string
}

/**
 * État « Offre Coach requise » (F16) : affiché quand l'utilisateur n'a pas un
 * abonnement Coach actif — ou quand son profil coach n'est pas encore activé.
 * L'espace coach et le profil coach n'appartiennent qu'aux abonnés Coach :
 * la page indique ce qui est fermé et pointe vers la facturation.
 */
export function CoachAccessUpgrade({ ctaHref }: CoachAccessUpgradeProps) {
  const { t } = useTranslation()
  const href = ctaHref ?? '/app/account/billing'

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-4 rounded-xl border border-dashed border-primary/50 bg-card/50 px-6 py-12 text-center sm:px-10">
      <span className="flex size-14 items-center justify-center rounded-full bg-primary/10">
        <Sparkles aria-hidden="true" className="size-7 text-primary" />
      </span>
      <Badge variant="primary">{t('coachSpace.upgrade.badge')}</Badge>
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          {t('coachSpace.upgrade.title')}
        </h2>
        <p className="mx-auto max-w-prose text-sm text-muted-foreground">
          {t('coachSpace.upgrade.message')}
        </p>
      </div>
      <Button asChild className="w-full sm:w-auto">
        <Link to={href}>
          {t('coachSpace.upgrade.cta')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </div>
  )
}
