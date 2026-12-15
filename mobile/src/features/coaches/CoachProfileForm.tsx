import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { Badge, Button, Card, TextField } from '@/components/ui';
import { queryKeys } from '@/api/queryKeys';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import {
  createCoachProfile,
  updateCoachProfile,
  type CoachProfile,
} from './coachApi';
import { buildCoachProfilePayload, coachProfileErrorKey, isProfileGone } from './coachProfileRules';

/**
 * Formulaire « Profil coach » (miroir du `CoachProfileForm` frontend) :
 * activation (`POST /coaches/`, corps optionnel) puis édition (PATCH
 * propriétaire). Les codes d'erreur stables du backend deviennent des messages
 * dédiés ; un 404 à l'édition ramène au mode activation via `onGone`.
 */
export function CoachProfileForm({
  profile,
  onSaved,
  onGone,
}: {
  /** `null` = mode activation (pas encore de profil). */
  profile: CoachProfile | null;
  /** Édition réussie : l'écran referme le formulaire. */
  onSaved?: () => void;
  /** 404 à l'édition : le profil a disparu → l'écran revient en mode activation. */
  onGone: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  // Valeurs contrôlées, initialisées depuis le profil (remontage via `key`
  // côté écran après activation — comme le frontend).
  const [organizationName, setOrganizationName] = useState(profile?.organization_name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = buildCoachProfilePayload({ organizationName, bio });
      return profile ? updateCoachProfile(profile.id, payload) : createCoachProfile(payload);
    },
    onSuccess: (updated) => {
      // POST/PATCH renvoient le profil complet : on alimente directement le
      // cache `me` (la requête en erreur 404 repasse au statut succès).
      queryClient.setQueryData(queryKeys.myCoachProfile, updated);
      onSaved?.();
    },
    onError: (error) => {
      if (isProfileGone(error)) onGone();
    },
  });

  const submitting = mutation.isPending;
  const gone = mutation.error != null && isProfileGone(mutation.error);
  const errorKey = mutation.error != null && !gone ? coachProfileErrorKey(mutation.error) : null;

  return (
    <Card>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t(
            profile
              ? 'settings.coach.profile.editTitle'
              : 'settings.coach.profile.activateTitle',
          )}
        </Text>
        {profile ? <Badge label={t('settings.coach.profile.activeBadge')} tone="success" /> : null}
      </View>
      <Text style={[styles.description, { color: colors.mutedForeground }]}>
        {t(
          profile
            ? 'settings.coach.profile.editDescription'
            : 'settings.coach.profile.activateMessage',
        )}
      </Text>

      {errorKey ? (
        <View style={[styles.errorBox, { borderColor: colors.destructive }]}>
          <Text style={[styles.errorText, { color: colors.destructive }]}>{t(errorKey)}</Text>
        </View>
      ) : null}

      <TextField
        label={t('settings.coach.profile.form.organizationLabel')}
        value={organizationName}
        onChangeText={setOrganizationName}
        placeholder={t('settings.coach.profile.form.organizationPlaceholder')}
        editable={!submitting}
      />
      <TextField
        label={t('settings.coach.profile.form.bioLabel')}
        value={bio}
        onChangeText={setBio}
        placeholder={t('settings.coach.profile.form.bioPlaceholder')}
        multiline
        style={styles.bioField}
        editable={!submitting}
      />

      <Button
        title={t(
          submitting
            ? 'settings.coach.profile.saving'
            : profile
              ? 'settings.coach.profile.save'
              : 'settings.coach.profile.activateButton',
        )}
        loading={submitting}
        onPress={() => mutation.mutate()}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    ...typography.subheading,
    fontWeight: '600',
    flexShrink: 1,
  },
  description: {
    ...typography.footnote,
    marginTop: spacing.xs,
    marginBottom: spacing.lg,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: radius.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.lg,
  },
  errorText: {
    ...typography.footnote,
  },
  bioField: {
    minHeight: 96,
  },
});