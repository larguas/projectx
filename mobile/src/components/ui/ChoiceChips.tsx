import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/** Option d'un sélecteur à puces. */
export interface ChoiceChipOption<T extends string> {
  value: T;
  label: string;
}

export interface ChoiceChipsProps<T extends string> {
  options: readonly ChoiceChipOption<T>[];
  /** Valeur sélectionnée ; `null` = aucune (les puces restent pressables). */
  value: T | null;
  onChange: (value: T) => void;
  /** Libellé d'accessibilité du groupe. */
  ariaLabel?: string;
}

/**
 * Sélecteur mono-choix en puces défilantes horizontalement — adaptation
 * mobile des `<Select>` du frontend pour les listes courtes/moyennes
 * (placements, exercices, canaux…).
 */
export function ChoiceChips<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: ChoiceChipsProps<T>) {
  const { colors } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      accessibilityRole="tablist"
      accessibilityLabel={ariaLabel}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.chip, { backgroundColor: selected ? colors.volt : colors.muted }]}
          >
            <Text
              style={[
                styles.label,
                {
                  color: selected ? colors.voltForeground : colors.mutedForeground,
                  fontWeight: selected ? '600' : '500',
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: spacing.sm,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  label: {
    ...typography.footnote,
  },
});