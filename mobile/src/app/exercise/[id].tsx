import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useExercise } from '@/features/exercises/useExercises';
import type { ExerciseMuscleRole } from '@/features/exercises/exerciseApi';
import { ExerciseMedia } from '@/features/exercises/ExerciseMedia';
import { ExerciseBodyMap } from '@/components/BodyMap';
import { Screen, ScreenHeader, Badge, LoadingState, ErrorState } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/** Ordre d'affichage des rôles musculaires (du plus sollicité au stabilisateur). */
const ROLE_ORDER: readonly ExerciseMuscleRole[] = ['primary', 'secondary', 'stabilizer'];

/**
 * Détail d'un exercice (façon openGym) : grande démo animée (ou photo),
 * consignes numérotées, body map des muscles sollicités + liste groupée par
 * rôle. Données 100 % backend — aucune interprétation ajoutée.
 */
export default function ExerciseDetailScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const query = useExercise(id);

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader
          title={t('exercises.title')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Screen>
        <ScreenHeader
          title={t('exercises.title')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const exercise = query.data;
  const groupCodes = exercise.muscles.map((entry) => entry.muscle.muscle_group.code);

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={exercise.name}
        onBack={() => router.back()}
        backLabel={t('common.back')}
      />
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Grande démo : boucle animée si disponible, photo sinon, placeholder sinon. */}
        <ExerciseMedia
          animationUrl={exercise.animation_url}
          imageUrl={exercise.image_url}
          name={exercise.name}
          style={styles.hero}
          contentFit="contain"
        />

        {/* Description + badges de taxonomie. */}
        {exercise.description ? (
          <Text style={[styles.description, { color: colors.mutedForeground }]}>
            {exercise.description}
          </Text>
        ) : null}
        <View style={styles.badgeRow}>
          {exercise.movement_type ? (
            <Badge
              label={t(`exercises.movementTypes.${exercise.movement_type}`)}
              tone="volt"
            />
          ) : null}
          <Badge
            label={exercise.is_global ? t('exercises.scope.global') : t('exercises.scope.personal')}
            tone={exercise.is_global ? 'neutral' : 'info'}
          />
          <Badge label={exercise.body_part} tone="neutral" />
          <Badge label={exercise.equipment} tone="neutral" />
          <Badge label={exercise.category} tone="neutral" />
        </View>

        {/* Consignes numérotées. */}
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {t('exercises.detail.howTo')}
        </Text>
        {exercise.instructions.length > 0 ? (
          <View style={styles.steps}>
            {exercise.instructions.map((step, index) => (
              <View key={`${index}-${step.slice(0, 24)}`} style={styles.step}>
                <View style={[styles.stepNumber, { backgroundColor: colors.volt }]}>
                  <Text style={[styles.stepNumberText, { color: colors.voltForeground }]}>
                    {index + 1}
                  </Text>
                </View>
                <Text style={[styles.stepText, { color: colors.foreground }]}>{step}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
            {t('exercises.detail.noInstructions')}
          </Text>
        )}

        {/* Muscles sollicités : body map + liste par rôle. */}
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {t('exercises.detail.muscles')}
        </Text>
        {exercise.muscles.length > 0 ? (
          <>
            <ExerciseBodyMap groupCodes={groupCodes} height={190} />
            <View style={styles.muscleList}>
              {ROLE_ORDER.map((role) => {
                const names = exercise.muscles
                  .filter((entry) => entry.role === role)
                  .map((entry) => entry.muscle.name);
                if (names.length === 0) return null;
                return (
                  <View key={role} style={styles.muscleRow}>
                    <Text
                      style={[styles.muscleRole, { color: colors.mutedForeground }]}
                    >
                      {t(`exercises.detail.roles.${role}`)}
                    </Text>
                    <Text style={[styles.muscleNames, { color: colors.foreground }]}>
                      {names.join(' · ')}
                    </Text>
                  </View>
                );
              })}
            </View>
          </>
        ) : (
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
            {t('exercises.detail.noMuscles')}
          </Text>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  hero: {
    width: '100%',
    height: 260,
    marginBottom: spacing.lg,
  },
  description: {
    ...typography.body,
    marginBottom: spacing.md,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    ...typography.heading,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  steps: {
    gap: spacing.sm,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNumberText: {
    fontSize: 12,
    fontWeight: '700',
  },
  stepText: {
    ...typography.body,
    flex: 1,
  },
  emptyText: {
    ...typography.footnote,
  },
  muscleList: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  muscleRow: {
    gap: 2,
  },
  muscleRole: {
    ...typography.caption,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  muscleNames: {
    ...typography.body,
  },
});