/**
 * Puces de scopes d'accès (F07/F16) : niveaux du partage d'un sportif en
 * langage clair (i18n `settings.account.sharing.scopes.*`). Affichage seul —
 * le backend reste l'autorité (403 gérés dans les vues).
 *
 * Miroir du `GrantScopeChips` frontend.
 */

import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { scopeLabelKey } from '@/features/sharing/sharingApi';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

export function ScopeChips({ scopes }: { scopes: readonly string[] }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={styles.chips}>
      {scopes.map((scope) => {
        const key = scopeLabelKey(scope);
        return (
          <View key={scope} style={[styles.chip, { borderColor: colors.border }]}>
            <Text style={[styles.chipText, { color: colors.mutedForeground }]}>
              {key ? t(key) : scope}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  chipText: {
    ...typography.caption,
  },
});