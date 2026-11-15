import type { ReactNode } from 'react'

import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'

interface AuthCardProps {
  title: string
  description?: string
  children: ReactNode
}

/** Carte sobre des pages d'authentification (titre + description + contenu). */
export function AuthCard({ title, description, children }: AuthCardProps) {
  return (
    <div className="w-full max-w-md">
      <Card className="border-border/60 shadow-soft">
        <CardHeader>
          {/* Un seul h1 par page d'auth (même hiérarchie que PageHeader). */}
          <h1 className="text-subheading font-semibold tracking-tight">{title}</h1>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  )
}
