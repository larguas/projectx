import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'
import { Separator } from '@/components/ui/separator'
import { useTheme, type ThemePreference } from '@/components/theme/ThemeProvider'
import i18n, { type AppLanguage } from '@/i18n'

/**
 * Préférences d'interface (F06), sur cet appareil uniquement : thème via le
 * `ThemeProvider` (stockage `theme`) et langue de l'interface via i18next
 * (stockage `lang`). Aucune copie de ces préférences ailleurs. La langue du
 * profil (page Profil) reste indépendante : elle sert aux e-mails et rapports.
 */
export function PreferencesPanel() {
  const { t } = useTranslation()
  const { theme, setTheme } = useTheme()

  const themeOptions = useMemo<ReadonlyArray<SegmentedOption<ThemePreference>>>(
    () => [
      { value: 'system', label: t('settings.preferences.themeSystem') },
      { value: 'light', label: t('settings.preferences.themeLight') },
      { value: 'dark', label: t('settings.preferences.themeDark') },
    ],
    [t],
  )

  const languageOptions = useMemo<ReadonlyArray<SegmentedOption<AppLanguage>>>(
    () => [
      { value: 'fr', label: t('settings.preferences.languageFr') },
      { value: 'en', label: t('settings.preferences.languageEn') },
    ],
    [t],
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.preferences.title')}</CardTitle>
        <CardDescription>{t('settings.preferences.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">{t('settings.preferences.themeTitle')}</p>
            <p className="text-sm text-muted-foreground">
              {t('settings.preferences.themeDescription')}
            </p>
          </div>
          <SegmentedControl
            options={themeOptions}
            value={theme}
            onValueChange={setTheme}
            name="ui-theme"
          />
        </div>

        <Separator />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">{t('settings.preferences.languageTitle')}</p>
            <p className="text-sm text-muted-foreground">
              {t('settings.preferences.languageDescription')}
            </p>
          </div>
          <SegmentedControl
            options={languageOptions}
            value={(i18n.language as AppLanguage) || 'fr'}
            onValueChange={(language) => void i18n.changeLanguage(language)}
            name="ui-language"
          />
        </div>
      </CardContent>
    </Card>
  )
}
