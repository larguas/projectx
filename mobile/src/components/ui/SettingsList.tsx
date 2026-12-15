import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { SectionTitle } from './Card';

/**
 * SettingsGroup — section de lignes groupées (style Réglages iOS) : icône
 * volt + libellé + chevron. Partagée par l'onglet Profil (hub) et le hub
 * Réglages pour garantir un rendu identique.
 *
 * Composant présentationnel : la navigation est déléguée au parent via
 * `onNavigate` (pas d'import `expo-router` ici — garde le composant testable
 * et léger).
 */

type IconName = ComponentProps<typeof Ionicons>['name'];

/** Entrée d'un groupe : destination + icône + libellé déjà traduit. */
export interface SettingsItem {
  href: string;
  icon: IconName;
  label: string;
}

export interface SettingsGroupProps {
  /** Titre de section (déjà traduit, en majuscules via le style). */
  title: string;
  items: readonly SettingsItem[];
  /** Navigation déclenchée au tap d'une ligne (gérée par l'écran parent). */
  onNavigate: (href: string) => void;
}

export function SettingsGroup({ title, items, onNavigate }: SettingsGroupProps) {
  const { colors } = useTheme();

  if (items.length === 0) return null;

  return (
    <View>
      <SectionTitle>{title}</SectionTitle>
      <View style={[styles.group, { backgroundColor: colors.card }]}>
        {items.map((item, index) => (
          <Pressable
            key={item.href}
            accessibilityRole="button"
            onPress={() => onNavigate(item.href)}
            style={({ pressed }) => [
              styles.row,
              index > 0 && {
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
              },
              pressed && { opacity: 0.7 },
            ]}
          >
            <View style={[styles.iconBox, { backgroundColor: colors.muted }]}>
              <Ionicons name={item.icon} size={18} color={colors.volt} />
            </View>
            <Text style={[styles.rowLabel, { color: colors.foreground }]} numberOfLines={2}>
              {item.label}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 52,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    ...typography.callout,
    flex: 1,
  },
});
