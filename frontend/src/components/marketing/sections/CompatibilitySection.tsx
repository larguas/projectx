import { useTranslation } from 'react-i18next'
import { Laptop, Monitor, Smartphone } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Section } from '@/components/Section'
import { cn } from '@/lib/utils'

const PLATFORMS = [
  { icon: Laptop, labelKey: 'marketing.compatibility.macLabel', available: true },
  { icon: Monitor, labelKey: 'marketing.compatibility.windowsLabel', available: false },
  { icon: Smartphone, labelKey: 'marketing.compatibility.mobileLabel', available: false },
] as const

/** Compatibilité (F04) : Mac aujourd'hui, Windows et mobile « bientôt ». */
export function CompatibilitySection() {
  const { t } = useTranslation()

  return (
    <Section
      title={t('marketing.compatibility.title')}
      description={t('marketing.compatibility.intro')}
      className="mx-auto w-full max-w-(--container-marketing) px-4 py-16 sm:px-6 sm:py-24"
    >
      <ul className="flex flex-col gap-3">
        {PLATFORMS.map((platform) => (
          <li
            key={platform.labelKey}
            className={cn(
              'flex items-center justify-between gap-4 rounded-(--radius-lg) border p-5',
              platform.available
                ? 'border-border/60 bg-card'
                : 'border-dashed border-border/60 opacity-70',
            )}
          >
            <span className="flex items-center gap-3">
              <platform.icon aria-hidden="true" className="size-5 text-muted-foreground" />
              <span className="text-base font-medium">{t(platform.labelKey)}</span>
            </span>
            <Badge variant={platform.available ? 'default' : 'secondary'}>
              {t(
                platform.available
                  ? 'marketing.compatibility.today'
                  : 'marketing.compatibility.soon',
              )}
            </Badge>
          </li>
        ))}
      </ul>
    </Section>
  )
}
