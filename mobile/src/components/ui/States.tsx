import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

import { Button } from './Button';

/**
 * États standard d'écran (règle frontend : chaque écran a des états
 * loading / empty / error). Utilisés partout pour la cohérence.
 */

/** Chargement : spinner centré + message optionnel. */
export function LoadingState({ message }: { message?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.volt} />
      {message ? (
        <Text style={[styles.message, { color: colors.mutedForeground }]}>{message}</Text>
      ) : null}
    </View>
  );
}

/** Vide : icône + titre + description + action optionnelle. */
export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.center}>
      {icon ? <View style={styles.iconWrap}>{icon}</View> : null}
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{title}</Text>
      {description ? (
        <Text style={[styles.message, { color: colors.mutedForeground }]}>{description}</Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button title={actionLabel} variant="secondary" size="sm" onPress={onAction} />
      ) : null}
    </View>
  );
}

/** Erreur : message + bouton réessayer. */
export function ErrorState({
  message,
  onRetry,
  retryLabel = 'Réessayer',
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.center}>
      <View style={[styles.errorIcon, { borderColor: colors.destructive }]}>
        <Text style={[styles.errorGlyph, { color: colors.destructive }]}>!</Text>
      </View>
      <Text style={[styles.message, { color: colors.mutedForeground }]}>{message}</Text>
      {onRetry ? (
        <Button title={retryLabel} variant="secondary" size="sm" onPress={onRetry} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.lg,
  },
  iconWrap: {
    marginBottom: spacing.sm,
  },
  message: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 21,
  },
  emptyTitle: {
    fontSize: 19,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorGlyph: {
    fontSize: 26,
    fontWeight: '700',
  },
});