import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

/**
 * Conteneur d'écran : SafeArea +StatusBar + fond du thème. Toutes les pages
 * s'enveloppent dans `<Screen>` pour un margage et une couleur cohérents.
 */

export interface ScreenProps {
  children: React.ReactNode;
  /** Ajoute le padding horizontal standard. */
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Screen({ children, padded = true, style }: ScreenProps) {
  const { colors, scheme } = useTheme();
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safe, { backgroundColor: colors.background }]}
    >
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View style={[styles.content, padded && styles.padded, style]}>{children}</View>
    </SafeAreaView>
  );
}

/** En-tête de page : titre + sous-titre optionnel + action à droite. */
export function ScreenHeader({
  title,
  subtitle,
  right,
  onBack,
  backLabel,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  /** Affiche un bouton retour (chevron) à gauche — écrans de pile. */
  onBack?: () => void;
  /** Libellé d'accessibilité du bouton retour. */
  backLabel?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          style={styles.backButton}
        >
          <Ionicons name="chevron-back" size={24} color={colors.volt} />
        </Pressable>
      ) : null}
      <View style={styles.headerText}>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>{subtitle}</Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  padded: {
    paddingHorizontal: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
  },
  backButton: {
    marginRight: spacing.sm,
    marginLeft: -spacing.xs,
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  headerSubtitle: {
    fontSize: 15,
    marginTop: 2,
  },
});