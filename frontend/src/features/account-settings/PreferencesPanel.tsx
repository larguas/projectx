import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { SegmentedControl, type SegmentedOption } from '@/components/ui/segmented-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { useTheme, type ThemePreference } from '@/components/theme/ThemeProvider'
import { LANGUAGES, resolveLanguage } from '@i18n/languages'

/**
 * Préférences d'interface (F06), sur cet appareil uniquement : thème via le
 * `ThemeProvider` (stockage `theme`) et langue de l'interface via i18next
 * (stockage `lang`). Aucune copie de ces préférences ailleurs. La langue du
 * profil (page Profil) reste indépendante : elle sert aux e-mails et rapports.
 */
export function PreferencesPanel() {
  const { t, i18n } = useTranslation()
  const { theme, setTheme } = useTheme()

  const themeOptions = useMemo<ReadonlyArray<SegmentedOption<ThemePreference>>>(
    () => [
      { value: 'system', label: t('account.preferences.themeSystem') },
      { value: 'light', label: t('account.preferences.themeLight') },
      { value: 'dark', label: t('account.preferences.themeDark') },
    ],
    [t],
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('account.preferences.title')}</CardTitle>
        <CardDescription>{t('account.preferences.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">{t('account.preferences.themeTitle')}</p>
            <p className="text-sm text-muted-foreground">
              {t('account.preferences.themeDescription')}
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
            <p className="text-sm font-medium">{t('account.preferences.languageTitle')}</p>
            <p className="text-sm text-muted-foreground">
              {t('account.preferences.languageDescription')}
            </p>
          </div>
          {/* Sélecteur de langue : menu déroulant itérant le registre (F25/D8). */}
          <Select
            value={resolveLanguage(i18n.language).code}
            onValueChange={(language) => void i18n.changeLanguage(language)}
          >
            <SelectTrigger className="w-44" aria-label={t('account.preferences.languageTitle')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LANGUAGES.map((language) => (
                <SelectItem key={language.code} value={language.code}>
                  {language.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  )
}
