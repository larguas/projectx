import { ReportsListPanel } from '@/features/reports/ReportsListPanel'

/**
 * Rapports (F17) : liste des rapports de l'athlète consulté. La génération se
 * fait depuis une séance (détail de séance ou espace coach) ; ici on retrouve,
 * suit et télécharge les rapports existants.
 */
export function ReportsPanel({ athleteId }: { athleteId: string }) {
  return <ReportsListPanel athleteId={athleteId} />
}
