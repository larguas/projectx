import { ScrollView, StyleSheet, Pressable, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * SegmentedControl — sélecteur segmenté (style iOS) pour basculer entre des
 * vues exclusives (période, type de séance, unité…).
 *
 * Défilement horizontal : quand les options tiennent, elles s'étirent pour
 * remplir la largeur (comportement historique) ; quand le contenu déborde
 * (beaucoup d'onglets ou libellés longs), la piste défile au lieu de compresser.
 */

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Marge/espacement externe éventuel. */
  style?: StyleProp<ViewStyle>;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: SegmentedControlProps<T>) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.track, { backgroundColor: colors.muted, borderRadius: radius.sm }, style]}
      accessibilityRole="tablist"
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.content}
        style={styles.scroll}
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[
                styles.segment,
                {
                  borderRadius: radius.xs,
                  backgroundColor: selected ? colors.card : 'transparent',
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  {
                    color: selected ? colors.foreground : colors.mutedForeground,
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
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    padding: spacing.xs,
  },
  scroll: {
    flexGrow: 0,
  },
  content: {
    flexDirection: 'row',
    gap: spacing.xs,
    minWidth: '100%',
  },
  segment: {
    flexGrow: 1,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  label: {
    ...typography.footnote,
  },
});