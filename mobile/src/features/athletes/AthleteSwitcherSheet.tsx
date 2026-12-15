/**
 * F07 — sélecteur d'athlète actif (miroir du `AthleteSelector` frontend).
 *
 * Adaptation mobile : feuille modale (le frontend utilise un menu déroulant
 * de la barre supérieure). Ne liste que les sportifs autorisés (propre profil
 * + partages actifs) ; chaque athlète partagé porte un badge de niveau
 * d'accès (lecture, lecture/écriture — affichage ; le backend reste l'autorité).
 * La sélection est persistée dans `activeAthleteStore` et validée au
 * chargement contre la liste (athlète plus autorisé → retour sur soi).
 */

import { useEffect, useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import { useActiveAthleteStore, validateActiveAthlete } from '@/stores/activeAthleteStore';
import { hasWriteAccess, listGrants, asScopes } from '@/features/sharing/sharingApi';
import { Badge, Button, LoadingState, ErrorState } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { athleteDisplayName } from './athleteDisplay';
import { findOwnProfile, useAuthorizedAthletes } from './useAuthorizedAthletes';

interface AthleteSwitcherSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function AthleteSwitcherSheet({ visible, onClose }: AthleteSwitcherSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const user = useSessionStore((s) => s.user);
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId);
  const setActiveAthlete = useActiveAthleteStore((s) => s.setActiveAthlete);

  const athletesQuery = useAuthorizedAthletes();

  // Athlète persisté plus autorisé : retour sur soi (miroir du frontend).
  useEffect(() => {
    if (athletesQuery.data) {
      validateActiveAthlete(athletesQuery.data.map((athlete) => athlete.id));
    }
  }, [athletesQuery.data]);

  // Partages : niveaux d'accès par athlète (requête partagée avec l'écran
  // Partages). Le backend refuse la liste sans e-mail vérifié (403) : un tel
  // utilisateur ne peut détenir aucun grant, on ne demande donc rien.
  const emailVerified = user?.email_verified_at != null;
  const grantsQuery = useQuery({
    queryKey: queryKeys.accessGrants(),
    queryFn: listGrants,
    enabled: visible && emailVerified,
  });

  const ownProfile = findOwnProfile(athletesQuery.data ?? [], user?.email);
  const sharedAthletes = (athletesQuery.data ?? []).filter(
    (athlete) => athlete.id !== ownProfile?.id,
  );

  // Scopes actifs par athlète (un partage actif suffit). `scopes` est `unknown`
  // au schéma : garde runtime `asScopes` (liste de chaînes backend).
  const scopesByAthlete = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const grant of grantsQuery.data ?? []) {
      if (grant.status === 'active') map.set(grant.athlete_id, asScopes(grant.scopes));
    }
    return map;
  }, [grantsQuery.data]);

  const select = (athleteId: string | null) => {
    setActiveAthlete(athleteId);
    onClose();
  };

  const retry = () => void athletesQuery.refetch();

  const isEmpty = athletesQuery.data !== undefined && athletesQuery.data.length === 0;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('athletes.selector.label')}
        </Text>

        {athletesQuery.isPending ? (
          <LoadingState message={t('common.loading')} />
        ) : athletesQuery.isError ? (
          <ErrorState message={t('errors.generic')} onRetry={retry} retryLabel={t('common.retry')} />
        ) : isEmpty ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>
            {t('athletes.selector.empty')}
          </Text>
        ) : (
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {ownProfile ? (
              <AthleteRow
                label={t('athletes.selector.self')}
                sublabel={athleteDisplayName(ownProfile)}
                selected={activeAthleteId === null || activeAthleteId === ownProfile.id}
                onPress={() => select(null)}
              />
            ) : null}
            {ownProfile && sharedAthletes.length > 0 ? (
              <View style={[styles.separator, { backgroundColor: colors.border }]} />
            ) : null}
            {sharedAthletes.map((athlete) => {
              const scopes = scopesByAthlete.get(athlete.id);
              // Badge de niveau d'accès (affichage ; le backend reste l'autorité).
              const accessBadge = scopes
                ? hasWriteAccess(scopes)
                  ? { label: t('athletes.selector.readWrite'), tone: 'volt' as const }
                  : { label: t('athletes.selector.read'), tone: 'neutral' as const }
                : null;
              return (
                <AthleteRow
                  key={athlete.id}
                  label={athleteDisplayName(athlete)}
                  badge={accessBadge}
                  selected={activeAthleteId === athlete.id}
                  onPress={() => select(athlete.id)}
                />
              );
            })}
          </ScrollView>
        )}

        <Button title={t('common.close')} variant="ghost" onPress={onClose} fullWidth />
      </View>
    </Modal>
  );
}

/** Ligne du sélecteur : nom (+ sous-libellé), badge d'accès, coche de sélection. */
function AthleteRow({
  label,
  sublabel,
  badge,
  selected,
  onPress,
}: {
  label: string;
  sublabel?: string;
  badge?: { label: string; tone: 'volt' | 'neutral' } | null;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.rowInfo}>
        <Text style={[styles.rowLabel, { color: colors.foreground }]}>{label}</Text>
        {sublabel ? (
          <Text style={[styles.rowSublabel, { color: colors.mutedForeground }]}>{sublabel}</Text>
        ) : null}
      </View>
      {badge ? <Badge label={badge.label} tone={badge.tone} /> : null}
      <Ionicons
        name={selected ? 'checkmark-circle' : 'ellipse-outline'}
        size={20}
        color={selected ? colors.volt : colors.mutedForeground}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Miroir des autres feuilles : le backdrop remplit l'espace au-dessus.
  backdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    maxHeight: '70%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  sheetTitle: {
    ...typography.heading,
    fontWeight: '700',
  },
  list: {
    maxHeight: 360,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowInfo: {
    flex: 1,
  },
  rowLabel: {
    ...typography.callout,
    fontWeight: '600',
  },
  rowSublabel: {
    ...typography.footnote,
    marginTop: 2,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  empty: {
    ...typography.footnote,
    paddingVertical: spacing.md,
    textAlign: 'center',
  },
});