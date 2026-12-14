import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Liste de réserves (« caveats ») renvoyées par le backend : affichées telles
 * quelles, jamais recalculées (règle de contenu scientifique). Rendu `null`
 * si la liste est vide.
 */
export function CaveatList({ items }: { items: string[] }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  if (items.length === 0) return null;

  return (
    <View
      style={[styles.box, { backgroundColor: colors.muted, borderRadius: radius.sm }]}
      accessibilityRole="note"
      accessibilityLabel={t('caveats.title')}
    >
      <View style={styles.header}>
        <Ionicons name="information-circle-outline" size={16} color={colors.mutedForeground} />
        <Text style={[styles.title, { color: colors.mutedForeground }]}>{t('caveats.title')}</Text>
      </View>
      {items.map((item, index) => (
        <View key={index} style={styles.row}>
          <Text style={[styles.bullet, { color: colors.mutedForeground }]}>•</Text>
          <Text style={[styles.item, { color: colors.foreground }]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: 2,
  },
  title: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  bullet: {
    ...typography.footnote,
  },
  item: {
    ...typography.footnote,
    flex: 1,
  },
});