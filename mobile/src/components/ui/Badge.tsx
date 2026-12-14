import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

/**
 * Badge / pill — étiquette de statut compacte (statut de séance, niveau de
 * comparabilité, compteur de blocs en attente…).
 */

export type BadgeTone = 'neutral' | 'volt' | 'success' | 'warning' | 'destructive' | 'info';

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  style?: ViewStyle;
}

export function Badge({ label, tone = 'neutral', style }: BadgeProps) {
  const { colors } = useTheme();

  const bg =
    tone === 'volt'
      ? colors.volt
      : tone === 'success'
        ? colors.success
        : tone === 'warning'
          ? colors.warning
          : tone === 'destructive'
            ? colors.destructive
            : tone === 'info'
              ? colors.link
              : colors.muted;

  const fg =
    tone === 'volt'
      ? colors.voltForeground
      : tone === 'success' || tone === 'destructive'
        ? '#ffffff'
        : tone === 'warning'
          ? '#101114'
          : colors.foreground;

  return (
    <View style={[styles.badge, { backgroundColor: bg }, style]}>
      <Text style={[styles.label, { color: fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
});