/**
 * F07 — contexte « athlète actif » côté UI (miroir frontend : le sélecteur de
 * la barre supérieure + la bannière « vous consultez les données de… »).
 *
 * Adaptation mobile : le frontend place ces deux éléments dans une barre
 * supérieure globale ; le mobile (onglets + piles) les rend dans l'écran
 * hôte via `<AthleteContextBar />`, qui regroupe :
 * - la bannière (visible uniquement quand on consulte un athlète partagé),
 * - le déclencheur du `<AthleteSwitcherSheet />`.
 */

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { useActiveAthleteStore } from '@/stores/activeAthleteStore';
import { Button } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { AthleteSwitcherSheet } from './AthleteSwitcherSheet';
import { athleteDisplayName } from './athleteDisplay';
import { useActiveAthlete } from './useActiveAthlete';
import { useAuthorizedAthletes } from './useAuthorizedAthletes';

/**
 * Barre de contexte : bannière « vous consultez… » + déclencheur du sélecteur.
 * À placer en haut de l'écran hôte (tableau de bord).
 */
export function AthleteContextBar() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [switcherVisible, setSwitcherVisible] = useState(false);

  const { viewingShared, sharedAthleteId, isLoading, isError } = useActiveAthlete();
  const { data: athletes } = useAuthorizedAthletes();

  // Nom de l'athlète partagé consulté (pour la bannière).
  const sharedAthlete = athletes?.find((a) => a.id === sharedAthleteId) ?? null;

  // Libellé du déclencheur (miroir frontend) : nom de l'athlète consulté,
  // sinon « Moi ». Le nom accessible inclut le contexte (« Athlète actif : … »).
  const triggerLabel =
    viewingShared && sharedAthlete
      ? athleteDisplayName(sharedAthlete)
      : t('athletes.selector.self');

  return (
    <View style={styles.container}>
      {/* Bannière « vous consultez les données de… » (miroir frontend). */}
      {viewingShared && sharedAthlete ? (
        <View
          accessibilityRole="status"
          style={[styles.banner, { backgroundColor: colors.muted, borderColor: colors.border }]}
        >
          <View style={styles.bannerTextRow}>
            <Ionicons name="person-circle" size={16} color={colors.mutedForeground} />
            <Text style={[styles.bannerText, { color: colors.foreground }]}>
              {t('athletes.banner.message', { name: athleteDisplayName(sharedAthlete) })}
            </Text>
          </View>
          <Button
            title={t('athletes.banner.backToSelf')}
            variant="ghost"
            size="sm"
            onPress={() => useActiveAthleteStore.getState().setActiveAthlete(null)}
          />
        </View>
      ) : null}

      {/* Déclencheur du sélecteur (miroir du bouton de la barre supérieure). */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('athletes.selector.label')} : ${triggerLabel}`}
        disabled={isLoading || isError}
        onPress={() => setSwitcherVisible(true)}
        style={({ pressed }) => [
          styles.trigger,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            opacity: pressed || isLoading || isError ? 0.7 : 1,
          },
        ]}
      >
        <Ionicons name="people" size={16} color={colors.mutedForeground} />
        <Text style={[styles.triggerLabel, { color: colors.foreground }]} numberOfLines={1}>
          {triggerLabel}
        </Text>
        <Ionicons name="chevron-down" size={14} color={colors.mutedForeground} />
      </Pressable>

      <AthleteSwitcherSheet visible={switcherVisible} onClose={() => setSwitcherVisible(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bannerTextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  bannerText: {
    ...typography.footnote,
    flexShrink: 1,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  triggerLabel: {
    ...typography.footnote,
    fontWeight: '600',
  },
});