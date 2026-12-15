/**
 * Carte « Programme » du détail de séance : quand la séance est rattachée à
 * un plan d'entraînement (`SessionDetail.workout`), on voit D'UN COUP D'ŒIL
 * les exercices du programme — nom, ordre, prescription (repli openGym via
 * `workoutDisplay`) — avec drill-down :
 * - tap sur un exercice → fiche exercice (`/exercise/{id}`) ;
 * - « Voir le programme » → détail du plan (`/workout/{id}`).
 *
 * Le plan est rechargé par `GET /workouts/{id}/` (même clé de cache que le
 * détail du plan). Si le backend refuse la lecture (plan supprimé / plus
 * partagé : 403/404), la carte disparaît — le backend reste l'autorité.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { Button, Card } from '@/components/ui';
import { getWorkout } from '@/features/workouts/workoutApi';
import { prescriptionLines } from '@/features/workouts/workoutDisplay';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionDetail = components['schemas']['SessionDetail'];

export function SessionWorkoutCard({ session }: { session: SessionDetail }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();

  const workoutRef = session.workout;
  const workoutQuery = useQuery({
    queryKey: queryKeys.workout(workoutRef?.id ?? ''),
    enabled: workoutRef !== null,
    queryFn: () => getWorkout(workoutRef?.id as string),
    // 403/404 : plan devenu illisible — pas de retry, la carte se tait.
    retry: false,
  });

  if (workoutRef === null) return null;
  if (workoutQuery.isError) return null;
  if (workoutQuery.isPending || workoutQuery.data === undefined) {
    return (
      <Card>
        <Text style={[styles.loading, { color: colors.mutedForeground }]}>
          {workoutRef.name}
        </Text>
      </Card>
    );
  }

  const workout = workoutQuery.data;
  const locale = i18n.language;

  return (
    <Card>
      <View style={styles.header}>
        <View style={styles.headerInfo}>
          <Text style={[styles.headerLabel, { color: colors.mutedForeground }]}>
            {t('sessions.detail.workout')}
          </Text>
          <Text style={[styles.workoutName, { color: colors.foreground }]}>
            {workout.name}
          </Text>
        </View>
        <Button
          title={t('sessions.detail.viewWorkout')}
          variant="ghost"
          size="sm"
          onPress={() => router.push(`/workout/${workout.id}`)}
        />
      </View>

      {workout.exercises.length === 0 ? (
        <Text style={[styles.empty, { color: colors.mutedForeground }]}>
          {t('settings.workouts.detail.empty')}
        </Text>
      ) : (
        <View style={styles.exerciseList}>
          {workout.exercises.map((line) => {
            const prescriptions = prescriptionLines(line, t, locale);
            return (
              <Pressable
                key={line.id}
                accessibilityRole="button"
                onPress={() => router.push(`/exercise/${line.exercise.id}`)}
                style={({ pressed }) => [
                  styles.exerciseRow,
                  { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <View style={[styles.order, { backgroundColor: colors.muted }]}>
                  <Text style={[styles.orderText, { color: colors.mutedForeground }]}>
                    {line.order}
                  </Text>
                </View>
                <View style={styles.exerciseInfo}>
                  <Text style={[styles.exerciseName, { color: colors.foreground }]} numberOfLines={1}>
                    {line.exercise.name}
                  </Text>
                  {prescriptions.length > 0 ? (
                    <Text
                      style={[styles.prescription, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {prescriptions.join(' · ')}
                    </Text>
                  ) : null}
                </View>
                <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
              </Pressable>
            );
          })}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  loading: {
    ...typography.footnote,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  headerInfo: {
    flex: 1,
  },
  headerLabel: {
    ...typography.caption,
    textTransform: 'uppercase',
  },
  workoutName: {
    ...typography.callout,
    fontWeight: '700',
    marginTop: 2,
  },
  empty: {
    ...typography.footnote,
    textAlign: 'center',
    paddingVertical: spacing.md,
  },
  exerciseList: {
    gap: spacing.sm,
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  order: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderText: {
    ...typography.caption,
    fontWeight: '700',
  },
  exerciseInfo: {
    flex: 1,
  },
  exerciseName: {
    ...typography.callout,
    fontWeight: '600',
  },
  prescription: {
    ...typography.caption,
    marginTop: 2,
  },
});