import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  TextField,
  SegmentedControl,
  LoadingState,
  ErrorState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Bornes de validation (identiques au frontend). */
const HEIGHT_MIN = 30;
const HEIGHT_MAX = 250;
const WEIGHT_MIN = 10;
const WEIGHT_MAX = 400;

type SexValue = '' | 'male' | 'female' | 'non_binary';
type SideValue = '' | 'left' | 'right';

/**
 * Écran « Profil sportif » (F07) : édition du profil de l'athlète « à soi »
 * (date de naissance, sexe, taille, poids, côté dominant, sport, notes).
 */
export default function AthleteProfileScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { athlete, isLoading, isError, error, refetch } = useMyAthlete();

  const [dateOfBirth, setDateOfBirth] = useState('');
  const [sex, setSex] = useState<SexValue>('');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [dominantSide, setDominantSide] = useState<SideValue>('');
  const [sport, setSport] = useState('');
  const [notes, setNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Pré-remplit le formulaire quand le profil arrive.
  useEffect(() => {
    if (!athlete) return;
    setDateOfBirth(athlete.date_of_birth ?? '');
    setSex((athlete.sex ?? '') as SexValue);
    setHeightCm(athlete.height_cm == null ? '' : String(athlete.height_cm));
    setWeightKg(athlete.weight_kg == null ? '' : String(athlete.weight_kg));
    setDominantSide((athlete.dominant_side ?? '') as SideValue);
    setSport(athlete.sport ?? '');
    setNotes(athlete.notes ?? '');
  }, [athlete]);

  const save = useMutation({
    mutationFn: async () => {
      if (!athlete) return;
      const body = {
        date_of_birth: dateOfBirth || undefined,
        sex: sex || ('' as const),
        height_cm: heightCm === '' ? null : Number(heightCm),
        weight_kg: weightKg === '' ? null : Number(weightKg),
        dominant_side: dominantSide || ('' as const),
        sport,
        notes,
      };
      const { error: apiError, response } = await api.PATCH('/api/v1/athletes/{id}/', {
        params: { path: { id: athlete.id } },
        body,
      });
      if (apiError) throw toApiError(response.status, apiError);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.athletes });
      setFieldErrors({});
    },
  });

  const submit = () => {
    const errors: Record<string, string> = {};
    if (dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      errors.dob = t('settings.account.profile.errors.date');
    }
    if (heightCm !== '') {
      const h = Number(heightCm);
      if (!Number.isFinite(h) || h < HEIGHT_MIN || h > HEIGHT_MAX) {
        errors.height = t('settings.account.profile.errors.heightRange', {
          min: HEIGHT_MIN,
          max: HEIGHT_MAX,
        });
      }
    }
    if (weightKg !== '') {
      const w = Number(weightKg);
      if (!Number.isFinite(w) || w < WEIGHT_MIN || w > WEIGHT_MAX) {
        errors.weight = t('settings.account.profile.errors.weightRange', {
          min: WEIGHT_MIN,
          max: WEIGHT_MAX,
        });
      }
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    save.mutate();
  };

  if (isLoading) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountSport')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (isError || !athlete) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountSport')} />
        <ErrorState
          message={error ? t(`errors.${errorKeyFromApiError(error)}`) : t('errors.generic')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const generalError = save.isError
    ? t(`errors.${errorKeyFromApiError(save.error)}`)
    : null;

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.accountSport')}
        subtitle={athlete.display_name ?? undefined}
      />
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Card>
          <TextField
            label={t('settings.account.profile.dateOfBirth')}
            value={dateOfBirth}
            onChangeText={setDateOfBirth}
            placeholder="YYYY-MM-DD"
            autoCapitalize="none"
            error={fieldErrors.dob}
          />
          <Text style={[styles.label, { color: colors.mutedForeground }]}>
            {t('settings.account.profile.sex')}
          </Text>
          <SegmentedControl<SexValue>
            value={sex}
            onChange={setSex}
            options={[
              { value: '', label: t('settings.account.profile.notSet') },
              { value: 'female', label: t('settings.account.profile.female') },
              { value: 'male', label: t('settings.account.profile.male') },
              { value: 'non_binary', label: t('settings.account.profile.nonBinary') },
            ]}
          />
          <View style={styles.row}>
            <View style={styles.half}>
              <TextField
                label={t('settings.account.profile.height')}
                value={heightCm}
                onChangeText={setHeightCm}
                keyboardType="numeric"
                error={fieldErrors.height}
              />
            </View>
            <View style={styles.half}>
              <TextField
                label={t('settings.account.profile.weight')}
                value={weightKg}
                onChangeText={setWeightKg}
                keyboardType="numeric"
                error={fieldErrors.weight}
              />
            </View>
          </View>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>
            {t('settings.account.profile.dominantSide')}
          </Text>
          <SegmentedControl<SideValue>
            value={dominantSide}
            onChange={setDominantSide}
            options={[
              { value: '', label: t('settings.account.profile.notSet') },
              { value: 'left', label: t('settings.account.profile.left') },
              { value: 'right', label: t('settings.account.profile.right') },
            ]}
          />
          <TextField
            label={t('settings.account.profile.sport')}
            value={sport}
            onChangeText={setSport}
          />
          <TextField
            label={t('settings.account.profile.notes')}
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            style={styles.notes}
          />
          {generalError ? (
            <Text style={[styles.error, { color: colors.destructive }]}>{generalError}</Text>
          ) : null}
          <Button
            title={t('settings.account.profile.save')}
            onPress={() => submit()}
            loading={save.isPending}
            fullWidth
            size="lg"
          />
          {save.isSuccess ? (
            <Text style={[styles.success, { color: colors.success }]}>
              {t('settings.account.profile.saved')}
            </Text>
          ) : null}
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  half: {
    flex: 1,
  },
  label: {
    ...typography.footnote,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  notes: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  error: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
  success: {
    ...typography.footnote,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
});