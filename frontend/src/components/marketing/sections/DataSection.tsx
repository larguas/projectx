import { useTranslation } from 'react-i18next'
import { Lock, Share2, Undo2 } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'

const ITEMS = [
  { icon: Share2, titleKey: 'marketing.data.sharingTitle', textKey: 'marketing.data.sharingText' },
  {
    icon: Undo2,
    titleKey: 'marketing.data.revocableTitle',
    textKey: 'marketing.data.revocableText',
  },
  { icon: Lock, titleKey: 'marketing.data.privateTitle', textKey: 'marketing.data.privateText' },
] as const

/**
 * « Vos données vous appartiennent » (F04) : bande sombre inversée entre les
 * sections claires — le contraste renforce la promesse de confidentialité.
 */
export function DataSection() {
  const { t } = useTranslation()

  return (
    <section className="w-full bg-inverse-surface">
      <div className="mx-auto flex w-full max-w-(--container-marketing) flex-col gap-6 px-4 py-16 sm:px-6 sm:py-24">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2 className="text-heading font-semibold tracking-tight text-inverse-foreground">
              {t('marketing.data.title')}
            </h2>
            <p className="max-w-prose text-sm text-inverse-muted">{t('marketing.data.intro')}</p>
          </div>
        </header>

        <ul className="grid gap-4 md:grid-cols-3">
          {ITEMS.map((item, index) => (
            <li key={item.titleKey} className="h-full">
              <Reveal delay={index * 100}>
                <div className="flex h-full flex-col gap-3 rounded-(--radius-lg) border border-inverse-border bg-inverse-tile p-6 transition-transform duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-1">
                  <span className="flex size-11 items-center justify-center rounded-full bg-inverse-accent/15 text-inverse-accent">
                    <item.icon aria-hidden="true" />
                  </span>
                  <h3 className="text-lg font-semibold text-inverse-foreground">
                    {t(item.titleKey)}
                  </h3>
                  <p className="text-sm leading-relaxed text-inverse-muted">{t(item.textKey)}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
