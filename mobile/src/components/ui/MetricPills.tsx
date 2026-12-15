import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Pills de sélection d'indicateur (retour à la ligne — pas de défilement
 * masqué). Utilisé par les cartes de tendance (dashboard) et de progression.
 */

export interface MetricPillOption<T extends string> {
  value: T;
  label: string;
}

export interface MetricPillsProps<T extends string> {
  options: readonly MetricPillOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

export function MetricPills<T extends string>({ options, value, onChange }: MetricPillsProps<T>) {
  const { colors } = useTheme();
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[
              styles.pill,
              {
                backgroundColor: selected ? colors.volt : colors.muted,
                borderRadius: radius.full,
              },
            ]}
          >
            <Text
              style={[
                styles.pillLabel,
                { color: selected ? colors.voltForeground : colors.mutedForeground },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  pillLabel: {
    ...typography.caption,
    fontSize: 11,
    fontWeight: '600',
  },
});
