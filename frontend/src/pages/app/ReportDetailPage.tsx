import { useParams } from 'react-router'

import { ReportDetailPanel } from '@/features/reports/ReportDetailPanel'

/** Détail d'un rapport (F17) : la logique vit dans `features/reports`. */
export function ReportDetailPage() {
  const { reportId } = useParams<{ reportId: string }>()
  return <ReportDetailPanel reportId={reportId ?? null} />
}
