import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, shadows, spacing } from '@/theme/tokens';

/**
 * Carte — surface arrondie avec ombre douce (miroir des cartes du frontend).
 * Base de la plupart des écrans : regroupement d'informations.
 *
 * Avec `onPress`, la carte devient pressable (retour visuel au tap, rôle
 * « button ») — les cartes du tableau de bord l'utilisent pour ouvrir
 * l'écran lié, comme les cartes web réagissent au survol. `onLongPress`
 * ajoute le maintien du doigt (ex. édition rapide d'une ligne de liste).
 */

export interface CardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Retire le padding interne (pour des listes imbriquées). */
  flush?: boolean;
  /** Rend la carte pressable ; absent = surface inerte. */
  onPress?: () => void;
  /**
   * Appui long (maintien du doigt) — ex. édition rapide d'une ligne de liste.
   * Rend la carte interactive même sans `onPress`.
   */
  onLongPress?: () => void;
}

export function Card({ children, style, flush = false, onPress, onLongPress }: CardProps) {
  const { colors } = useTheme();
  const cardStyle = [
    styles.card,
    {
      backgroundColor: colors.card,
      borderColor: colors.border,
      padding: flush ? 0 : spacing.lg,
    },
    shadows.card,
    style,
  ];

  if (onPress || onLongPress) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }) => [...cardStyle, { opacity: pressed ? 0.8 : 1 }]}
      >
        {children}
      </Pressable>
    );
  }

  return <View style={cardStyle}>{children}</View>;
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