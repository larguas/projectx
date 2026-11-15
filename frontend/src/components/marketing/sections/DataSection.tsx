import { useTranslation } from 'react-i18next'
import { Lock, Share2, Undo2 } from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Section } from '@/components/Section'

const ITEMS = [
  { icon: Share2, titleKey: 'marketing.data.sharingTitle', textKey: 'marketing.data.sharingText' },
  {
    icon: Undo2,
    titleKey: 'marketing.data.revocableTitle',
    textKey: 'marketing.data.revocableText',
  },
  { icon: Lock, titleKey: 'marketing.data.privateTitle', textKey: 'marketing.data.privateText' },
] as const

/** « Vos données vous appartiennent » (F04) : partage explicite, révocable, privé. */
export function DataSection() {
  const { t } = useTranslation()

  return (
    <Section
      title={t('marketing.data.title')}
      description={t('marketing.data.intro')}
      className="mx-auto w-full max-w-(--container-marketing) px-4 py-16 sm:px-6 sm:py-24"
    >
      <ul className="grid gap-4 md:grid-cols-3">
        {ITEMS.map((item, index) => (
          <li key={item.titleKey} className="h-full">
            <Reveal delay={index * 100}>
              <div className="flex h-full flex-col gap-3 rounded-(--radius-lg) border border-border/60 bg-card p-6">
                <span className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <item.icon aria-hidden="true" />
                </span>
                <h3 className="text-lg font-semibold">{t(item.titleKey)}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{t(item.textKey)}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  )
}
