import type { LucideIcon } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'

/**
 * Emplacement d'une feature à venir (F11/F12, intégrité) : message clair,
 * aucune donnée inventée. La structure de l'onglet est prête ; le contenu sera
 * ajouté par la feature concernée.
 */
export function FeaturePlaceholder({
  icon: Icon,
  title,
  message,
}: {
  icon: LucideIcon
  title: string
  message: string
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"
        >
          <Icon className="size-6" />
        </span>
        <p className="text-base font-medium">{title}</p>
        <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      </CardContent>
    </Card>
  )
}
