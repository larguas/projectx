import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MeasurementsPanel } from '@/features/body-measurements/MeasurementsPanel'
import { BodyWeightPanel } from '@/features/body-weight/BodyWeightPanel'

/** Onglets (F24) : Poids / Mensurations — synchronisés avec l'URL (`?tab=…`). */
const TABS = ['weight', 'measurements'] as const
type TabId = (typeof TABS)[number]

/**
 * Poids & mensurations (F24) — coque fine : en-tête de page + onglets
 * partageables (`?tab=weight|measurements`, défaut Poids → paramètre retiré,
 * même convention que F10/F14). La logique vit dans `features/body-weight` et
 * `features/body-measurements`.
 */
export function BodyWeightPage() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()

  // Onglet synchronisé avec l'URL : partageable (valeurs invalides → défaut).
  const rawTab = searchParams.get('tab')
  const activeTab: TabId = (TABS as readonly string[]).includes(rawTab ?? '')
    ? (rawTab as TabId)
    : 'weight'

  /** Écrit un paramètre de l'URL (vide → retiré, URL toujours minimale). */
  const setParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams)
    if (value === null || value === '') params.delete(key)
    else params.set(key, value)
    setSearchParams(params)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t('appShell.nav.bodyWeight')}
        title={t('bodyWeight.pageTitle')}
        description={t('bodyWeight.pageDescription')}
      />

      <Tabs
        value={activeTab}
        onValueChange={(value) => setParam('tab', value === 'weight' ? null : value)}
      >
        <TabsList aria-label={t('bodyWeight.tabs.ariaLabel')}>
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(`bodyWeight.tabs.${tab}`)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="weight">
          <BodyWeightPanel />
        </TabsContent>

        <TabsContent value="measurements">
          <MeasurementsPanel />
        </TabsContent>
      </Tabs>
    </div>
  )
}
