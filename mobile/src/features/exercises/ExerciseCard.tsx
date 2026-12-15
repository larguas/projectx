import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { Card } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { ExerciseMedia } from './ExerciseMedia';
import type { Exercise } from './exerciseApi';

/**
 * Carte d'un exercice dans la bibliothèque (miroir des lignes du frontend,
 * format liste mobile) : miniature à gauche (démo animée si disponible),
 * nom + muscles ciblés, badges portée / type de mouvement.
 */

export interface ExerciseCardProps {
  exercise: Exercise;
  onPress: (exercise: Exercise) => void;
}

/** Noms des muscles d'un exercice (rôles confondus — la liste reste courte). */
export function muscleNames(exercise: Exercise): string {
  return exercise.muscles.map((entry) => entry.muscle.name).join(' · ');
}

export function ExerciseCard({ exercise, onPress }: ExerciseCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const muscles = muscleNames(exercise);

  return (
    <Card flush style={styles.card}>
      <Pressable
        onPress={() => onPress(exercise)}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={exercise.name}
      >
        <ExerciseMedia
          animationUrl={exercise.animation_url}
          imageUrl={exercise.image_url}
          name={exercise.name}
          style={styles.thumbnail}
          contentFit="cover"
        />
        <View style={styles.info}>
          <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
            {exercise.name}
          </Text>
          {muscles.length > 0 ? (
            <Text
              style={[styles.muscles, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {muscles}
            </Text>
          ) : null}
          <View style={styles.badges}>
            <View
              style={[styles.badge, { backgroundColor: colors.muted }]}
            >
              <Text style={[styles.badgeText, { color: colors.mutedForeground }]}>
                {t(`exercises.movementTypes.${exercise.movement_type ?? 'compound'}`)}
              </Text>
            </View>
            {exercise.is_global ? (
              <View style={[styles.badge, { backgroundColor: colors.volt }]}>
                <Text style={[styles.badgeText, { color: colors.voltForeground }]}>
                  {t('exercises.scope.global')}
                </Text>
              </View>
            ) : (
              <View style={[styles.badge, { backgroundColor: colors.muted }]}>
                <Text style={[styles.badgeText, { color: colors.mutedForeground }]}>
                  {t('exercises.scope.personal')}
                </Text>
              </View>
            )}
          </View>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  thumbnail: {
    width: 64,
    height: 64,
    borderRadius: radius.sm,
  },
  info: {
    flex: 1,
    gap: spacing.xs,
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
  },
  muscles: {
    ...typography.footnote,
  },
  badges: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: 2,
  },
  badge: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
});