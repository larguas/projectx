import { useTranslation } from 'react-i18next'
import {
  ArrowLeftRight,
  BellRing,
  CheckCircle2,
  FileSpreadsheet,
  LayoutDashboard,
  Lightbulb,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  Users,
  Weight,
} from 'lucide-react'

import { Reveal } from '@/components/motion/Reveal'
import { Section } from '@/components/Section'
import { cn } from '@/lib/utils'

/**
 * Les capacités de l'application au-delà de la mesure (F04, extension).
 * Chaque carte porte la teinte de sa puce d'icône (tokens `--bento-*`, réutilisés
 * comme dans « Comment ça marche ») : sur fond clair le glyphe reste en
 * `text-foreground` (lisible en clair ET en sombre), l'identité couleur étant
 * portée par le fond teinté et la bordure au survol. Chaînes de classes
 * littérales complètes — jamais de construction dynamique de noms Tailwind.
 */
const CAPABILITIES = [
  {
    icon: NotebookPen,
    titleKey: 'marketing.platform.sessionsTitle',
    textKey: 'marketing.platform.sessionsText',
    chipClass: 'bg-bento-emg/15',
    borderHoverClass: 'hover:border-bento-emg/40',
  },
  {
    icon: LayoutDashboard,
    titleKey: 'marketing.platform.dashboardTitle',
    textKey: 'marketing.platform.dashboardText',
    chipClass: 'bg-bento-imu/15',
    borderHoverClass: 'hover:border-bento-imu/40',
  },
  {
    icon: ArrowLeftRight,
    titleKey: 'marketing.platform.comparisonTitle',
    textKey: 'marketing.platform.comparisonText',
    chipClass: 'bg-bento-charts/15',
    borderHoverClass: 'hover:border-bento-charts/40',
  },
  {
    icon: Lightbulb,
    titleKey: 'marketing.platform.insightsTitle',
    textKey: 'marketing.platform.insightsText',
    chipClass: 'bg-bento-progress/15',
    borderHoverClass: 'hover:border-bento-progress/40',
  },
  {
    icon: Weight,
    titleKey: 'marketing.platform.bodyWeightTitle',
    textKey: 'marketing.platform.bodyWeightText',
    chipClass: 'bg-bento-sharing/15',
    borderHoverClass: 'hover:border-bento-sharing/40',
  },
  {
    icon: Users,
    titleKey: 'marketing.platform.coachSpaceTitle',
    textKey: 'marketing.platform.coachSpaceText',
    chipClass: 'bg-bento-emg/15',
    borderHoverClass: 'hover:border-bento-emg/40',
  },
  {
    icon: FileSpreadsheet,
    titleKey: 'marketing.platform.importsTitle',
    textKey: 'marketing.platform.importsText',
    chipClass: 'bg-bento-imu/15',
    borderHoverClass: 'hover:border-bento-imu/40',
  },
  {
    icon: BellRing,
    titleKey: 'marketing.platform.realtimeTitle',
    textKey: 'marketing.platform.realtimeText',
    chipClass: 'bg-bento-charts/15',
    borderHoverClass: 'hover:border-bento-charts/40',
  },
  {
    icon: ShieldCheck,
    titleKey: 'marketing.platform.privacyTitle',
    textKey: 'marketing.platform.privacyText',
    chipClass: 'bg-bento-progress/15',
    borderHoverClass: 'hover:border-bento-progress/40',
  },
] as const

/** Points concrets du Coach IA (F23) : faits produit, aucune promesse. */
const AI_POINTS = [
  'marketing.platform.aiPoint1',
  'marketing.platform.aiPoint2',
  'marketing.platform.aiPoint3',
] as const

/**
 * Maquette de discussion (décorative) : deux bulles + une puce « proposition à
 * valider ». Purement illustrative — le sens est porté par les textes de la
 * carte ; `aria-hidden`, les libellés passent quand même par i18n.
 */
function AiChatMock() {
  const { t } = useTranslation()

  return (
    <div aria-hidden="true" className="relative">
      {/* Halo volt discret derrière la maquette : signature fitness. */}
      <div className="absolute -inset-8 rounded-full bg-[image:var(--gradient-volt)] opacity-10 blur-3xl" />
      <div className="relative flex flex-col gap-3 rounded-(--radius-md) border border-inverse-border bg-inverse-tile/90 p-5 backdrop-blur-sm sm:p-6">
        {/* Bulle utilisateur, alignée à droite. */}
        <div className="max-w-[85%] self-end rounded-(--radius-sm) rounded-br-sm bg-inverse-surface px-4 py-2.5 text-sm leading-snug text-inverse-foreground">
          {t('marketing.platform.aiChatUser')}
        </div>
        {/* Bulle du coach IA, alignée à gauche. */}
        <div className="max-w-[85%] self-start rounded-(--radius-sm) rounded-bl-sm border border-inverse-border bg-inverse-surface/60 px-4 py-2.5 text-sm leading-snug text-inverse-muted">
          {t('marketing.platform.aiChatAssistant')}
        </div>
        {/* Puce : seule une proposition validée par l'utilisateur est applicable. */}
        <div className="inline-flex max-w-full items-center gap-2 self-start rounded-full border border-bento-emg/30 bg-bento-emg/10 px-3 py-1.5 text-xs font-medium text-bento-emg">
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
          {t('marketing.platform.aiChatChip')}
        </div>
      </div>
    </div>
  )
}

/**
 * Bandeau « Application » (F04, extension) : ce que l'application sait faire
 * au-delà de la mesure — Coach IA en vedette (carte sombre, maquette de
 * discussion) puis la grille des capacités (séances, tableau de bord,
 * comparaisons, insights, poids de corps, espace coach, imports, temps réel,
 * confidentialité). Style Apple : beaucoup d'espace, cartes sobres, une seule
 * teinte par carte, l'icône décorative et le sens porté par les textes.
 * `prefers-reduced-motion` : les apparitions <Reveal> sont neutralisées.
 */
export function PlatformSection() {
  const { t } = useTranslation()

  return (
    <Section
      id="application"
      tabIndex={-1}
      title={t('marketing.platform.title')}
      description={t('marketing.platform.intro')}
      className="mx-auto w-full max-w-(--container-marketing) scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24"
    >
      {/* Vedette : le Coach IA sur carte sombre inversée (rythme cinématique de
          la page, comme le hero et le bento). */}
      <Reveal>
        <div className="relative isolate overflow-hidden rounded-(--radius-lg) border border-inverse-border bg-inverse-surface p-6 sm:p-10">
          {/* Halo volt discret dans le coin : la signature fitness du site. */}
          <div
            aria-hidden="true"
            className="absolute -right-24 -top-24 -z-10 size-72 rounded-full bg-[image:var(--gradient-volt)] opacity-[0.14] blur-3xl"
          />
          <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
            <div className="flex flex-col gap-4">
              <span className="flex size-12 items-center justify-center rounded-full bg-bento-emg/15 text-bento-emg">
                <Sparkles aria-hidden="true" />
              </span>
              <h3 className="text-title font-semibold tracking-tight text-inverse-foreground">
                {t('marketing.platform.aiTitle')}
              </h3>
              <p className="max-w-prose text-base leading-relaxed text-inverse-muted">
                {t('marketing.platform.aiText')}
              </p>
              <ul className="mt-1 flex flex-col gap-2.5">
                {AI_POINTS.map((pointKey) => (
                  <li key={pointKey} className="flex items-start gap-2.5">
                    <CheckCircle2
                      aria-hidden="true"
                      className="mt-0.5 size-5 shrink-0 text-bento-emg"
                    />
                    <span className="text-sm leading-relaxed text-inverse-foreground">
                      {t(pointKey)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <AiChatMock />
          </div>
        </div>
      </Reveal>

      {/* Grille des capacités : trois colonnes sur grand écran, une teinte par
          carte (tokens bento réutilisés), hover sobre (lift + bordure teintée). */}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CAPABILITIES.map((capability, index) => (
          <li key={capability.titleKey} className="h-full">
            <Reveal delay={(index % 3) * 80} className="h-full">
              <div
                className={cn(
                  'flex h-full flex-col gap-3 rounded-(--radius-lg) border border-border/60 bg-card p-6 shadow-soft transition-[transform,border-color] duration-(--duration-base) ease-(--ease-soft) hover:-translate-y-1',
                  capability.borderHoverClass,
                )}
              >
                <span
                  className={cn(
                    'flex size-11 items-center justify-center rounded-full',
                    capability.chipClass,
                  )}
                >
                  <capability.icon aria-hidden="true" className="text-foreground" />
                </span>
                <h3 className="text-lg font-semibold">{t(capability.titleKey)}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {t(capability.textKey)}
                </p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  )
}
