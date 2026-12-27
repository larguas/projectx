import { useParams } from 'react-router'

import { SessionRunPanel } from '@/features/sessions/run/SessionRunPanel'

/** Lecteur guidé d'une séance : la logique vit dans `features/sessions/run`. */
export function SessionRunPage() {
  const { id } = useParams<{ id: string }>()
  return <SessionRunPanel sessionId={id ?? ''} />
}
