import { LegalBlock, LegalPage } from './LegalPage'

/** Mentions légales (F04). */
export function MentionsLegalesPage() {
  return (
    <LegalPage titleKey="marketing.legal.mentions.title" seoScope="mentions">
      <LegalBlock
        titleKey="marketing.legal.mentions.publisherTitle"
        textKey="marketing.legal.mentions.publisherText"
      />
      <LegalBlock
        titleKey="marketing.legal.mentions.hostingTitle"
        textKey="marketing.legal.mentions.hostingText"
      />
      <LegalBlock
        titleKey="marketing.legal.mentions.ipTitle"
        textKey="marketing.legal.mentions.ipText"
      />
      <LegalBlock
        titleKey="marketing.legal.mentions.todoTitle"
        textKey="marketing.legal.mentions.todoText"
      />
    </LegalPage>
  )
}
