import { useTranslation } from 'react-i18next'

import { Section } from '@/components/Section'
import { env } from '@/lib/env'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'

const ITEMS = [
  { itemKey: 'q1', questionKey: 'marketing.faq.q1', answerKey: 'marketing.faq.a1' },
  { itemKey: 'q2', questionKey: 'marketing.faq.q2', answerKey: 'marketing.faq.a2' },
  { itemKey: 'q3', questionKey: 'marketing.faq.q3', answerKey: 'marketing.faq.a3' },
  { itemKey: 'q4', questionKey: 'marketing.faq.q4', answerKey: 'marketing.faq.a4' },
  { itemKey: 'q5', questionKey: 'marketing.faq.q5', answerKey: 'marketing.faq.a5' },
  { itemKey: 'q6', questionKey: 'marketing.faq.q6', answerKey: 'marketing.faq.a6' },
] as const

/** FAQ (F04) : accordéon des questions fréquentes. */
export function FaqSection() {
  const { t } = useTranslation()

  return (
    <Section
      id="faq"
      tabIndex={-1}
      title={t('marketing.faq.title')}
      className="mx-auto w-full max-w-(--container-marketing) scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24"
    >
      <Accordion type="single" collapsible className="max-w-3xl">
        {ITEMS.map((item) => (
          <AccordionItem key={item.itemKey} value={item.itemKey}>
            <AccordionTrigger>{t(item.questionKey)}</AccordionTrigger>
            <AccordionContent>{t(item.answerKey, { app: env.appName })}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </Section>
  )
}
