import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2 } from 'lucide-react'

import { Section } from '@/components/Section'
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'

type Audience = 'athletes' | 'coaches'

const POINTS: Record<Audience, readonly string[]> = {
  athletes: [
    'marketing.audiences.athletesPoint1',
    'marketing.audiences.athletesPoint2',
    'marketing.audiences.athletesPoint3',
  ],
  coaches: [
    'marketing.audiences.coachesPoint1',
    'marketing.audiences.coachesPoint2',
    'marketing.audiences.coachesPoint3',
  ],
} as const

/** Sportifs / Coachs (F04) : contrôle segmenté qui alterne les deux discours. */
export function AudiencesSection() {
  const { t } = useTranslation()
  const [audience, setAudience] = useState<Audience>('athletes')

  const options: readonly SegmentedOption<Audience>[] = [
    { value: 'athletes', label: t('marketing.audiences.athletesLabel') },
    { value: 'coaches', label: t('marketing.audiences.coachesLabel') },
  ]

  const titleKey =
    audience === 'athletes'
      ? 'marketing.audiences.athletesTitle'
      : 'marketing.audiences.coachesTitle'

  return (
    <Section
      id="coachs"
      tabIndex={-1}
      title={t('marketing.audiences.title')}
      description={t('marketing.audiences.intro')}
      className="mx-auto w-full max-w-(--container-marketing) scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24"
    >
      <div className="flex flex-col gap-8">
        <SegmentedControl
          options={options}
          value={audience}
          onValueChange={setAudience}
          name="marketing-audiences"
          aria-label={t('marketing.audiences.title')}
          className="self-start"
        />

        {/* La clé `key` force le remontage : la transition reste simple et fiable. */}
        <div key={audience} className="page-transition flex max-w-2xl flex-col gap-4">
          <h3 className="text-title font-semibold tracking-tight">{t(titleKey)}</h3>
          <ul className="flex flex-col gap-3">
            {POINTS[audience].map((pointKey) => (
              <li key={pointKey} className="flex items-start gap-3">
                <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
                <span className="text-base leading-relaxed">{t(pointKey)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  )
}
