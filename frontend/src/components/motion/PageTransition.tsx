import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import { cn } from '@/lib/utils'

interface PageTransitionProps {
  children: ReactNode
  className?: string
}

/** Anime l'apparition d'une page (fondu + léger déplacement, 300 ms).
 *  La clé de location relance l'animation à chaque navigation. */
export function PageTransition({ children, className }: PageTransitionProps) {
  const location = useLocation()
  return (
    <div key={location.pathname} className={cn('page-transition', className)}>
      {children}
    </div>
  )
}
