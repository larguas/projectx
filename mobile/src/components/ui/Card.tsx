import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, shadows, spacing } from '@/theme/tokens';

/**
 * Carte — surface arrondie avec ombre douce (miroir des cartes du frontend).
 * Base de la plupart des écrans : regroupement d'informations.
 */

export interface CardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Retire le padding interne (pour des listes imbriquées). */
  flush?: boolean;
}

export function Card({ children, style, flush = false }: CardProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
          padding: flush ? 0 : spacing.lg,
        },
        shadows.card,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: spacing.lg,
    overflow: 'hidden',
  },
});

/** Titre de section (au-dessus d'une carte ou d'une liste). */
export function SectionTitle({
  children,
  style,
}: {
  children: React.ReactNode;
  /** Marges/espacement supplémentaires (ex. titre dans une ligne d'en-tête). */
  style?: StyleProp<TextStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Text
      style={[
        {
          color: colors.mutedForeground,
          fontSize: 13,
          fontWeight: '600',
          letterSpacing: 0.4,
          textTransform: 'uppercase',
          marginBottom: spacing.sm,
          marginTop: spacing.lg,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}