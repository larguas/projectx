import { Activity, ArrowLeftRight, ArrowUpRight, LayoutDashboard, Stethoscope } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

/** Raccourcis des rapports (F16) : les vues existantes à consulter avant un retour au sportif. */
const CARDS = [
  {
    icon: LayoutDashboard,
    to: '/app',
    titleKey: 'coachSpace.reports.dashboardCard.title',
    descriptionKey: 'coachSpace.reports.dashboardCard.description',
  },
  {
    icon: Activity,
    to: '/app/sessions',
    titleKey: 'coachSpace.reports.sessionsCard.title',
    descriptionKey: 'coachSpace.reports.sessionsCard.description',
  },
  {
    icon: ArrowLeftRight,
    to: '/app/comparisons',
    titleKey: 'coachSpace.reports.comparisonsCard.title',
    descriptionKey: 'coachSpace.reports.comparisonsCard.description',
  },
  {
    icon: Stethoscope,
    to: '/app/coach',
    titleKey: 'coachSpace.reports.coachCard.title',
    descriptionKey: 'coachSpace.reports.coachCard.description',
  },
] as const

/**
 * Rapports (F16) : raccourcis vers les vues de synthèse existantes. La
 * génération automatique des rapports arrive avec la F17 — cette vue ne fait
 * que lier, elle ne produit rien.
 */
export function ReportsPanel() {
  const { t } = useTranslation()

  // L'en-tête (h1) est porté par la page (`ReportsPage`), comme pour les autres
  // routes de premier niveau.
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {CARDS.map((card) => (
          <Link
            key={card.to}
            to={card.to}
            className="group flex h-full flex-col gap-3 rounded-lg border border-border bg-card p-5 transition hover:border-ring/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <div className="flex items-center justify-between">
              <card.icon aria-hidden className="size-5 text-muted-foreground" />
              <ArrowUpRight
                aria-hidden
                className="size-4 text-muted-foreground transition group-hover:text-foreground"
              />
            </div>
            {/* h2 : la page porte le h1 (PageHeader), pas de saut de niveau. */}
            <h2 className="text-sm font-semibold">{t(card.titleKey)}</h2>
            <p className="text-sm text-muted-foreground">{t(card.descriptionKey)}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}
