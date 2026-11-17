import { useParams } from 'react-router'

import { SessionDetailPanel } from '@/features/sessions/SessionDetailPanel'

/** Détail d'une séance (F10) : la logique vit dans `features/sessions`. */
export function SessionsDetailPage() {
  const { id } = useParams<{ id: string }>()
  return <SessionDetailPanel sessionId={id ?? ''} />
}
