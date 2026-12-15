import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useExerciseFacets, useExerciseList } from '@/features/exercises/useExercises';
import type { Exercise, ExerciseListFilters, MovementType } from '@/features/exercises/exerciseApi';
import { ExerciseCard } from '@/features/exercises/ExerciseCard';
import {
  Screen,
  ScreenHeader,
  TextField,
  SegmentedControl,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/** Filtre de type de mouvement présenté dans la barre segmentée. */
type MovementFilter = MovementType | 'all';

/** Filtres actifs de facettes (valeurs exactes du backend — voir `exerciseApi`). */
interface FacetFilters {
  bodyPart?: string;
  equipment?: string;
  category?: string;
}

/**
 * Écran « Exercices » : bibliothèque explorlable façon openGym — recherche,
 * filtres (type de mouvement + facettes zone / équipement / catégorie), cartes
 * avec démo animée. Le détail (consignes, muscles, body map) vit dans
 * `exercise/[id]`.
 *
 * Route de pile (depuis l'onglet Séances devenu hub d'activité) : le retour
 * natif remplace l'onglet — l'accès rapide vit dans le tableau de bord.
 */
export default function ExercisesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [movement, setMovement] = useState<MovementFilter>('all');
  const [facets, setFacets] = useState<FacetFilters>({});
  const debouncedSearch = useDebouncedValue(search);

  const filters = useMemo<ExerciseListFilters>(() => {
    const next: ExerciseListFilters = { ...facets };
    if (debouncedSearch.trim()) next.search = debouncedSearch.trim();
    if (movement !== 'all') next.movementType = movement;
    return next;
  }, [facets, debouncedSearch, movement]);

  const listQuery = useExerciseList(filters);
  const facetsQuery = useExerciseFacets();

  const exercises = listQuery.data?.results ?? [];
  const hasActiveFilters =
    search.trim().length > 0 || movement !== 'all' || Object.values(facets).some(Boolean);

  const openExercise = (exercise: Exercise) => {
    router.push(`/exercise/${exercise.id}`);
  };

  const toggleFacet = (key: keyof FacetFilters, value: string) => {
    setFacets((prev) => ({ ...prev, [key]: prev[key] === value ? undefined : value }));
  };

  const resetFilters = () => {
    setSearch('');
    setMovement('all');
    setFacets({});
  };

  const movementOptions = useMemo(
    () => [
      { value: 'all' as const, label: t('common.all') },
      { value: 'compound' as const, label: t('exercises.movementTypes.compound') },
      { value: 'isolation' as const, label: t('exercises.movementTypes.isolation') },
      { value: 'isometric' as const, label: t('exercises.movementTypes.isometric') },
    ],
    [t],
  );

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('exercises.title')}
        subtitle={t('exercises.subtitle')}
        onBack={() => router.back()}
        backLabel={t('common.back')}
      />

      <View style={styles.searchWrap}>
        <TextField
          value={search}
          onChangeText={setSearch}
          placeholder={t('exercises.searchPlaceholder')}
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
      </View>

      <View style={styles.segmentWrap}>
        <SegmentedControl<MovementFilter>
          options={movementOptions}
          value={movement}
          onChange={setMovement}
        />
      </View>

      {/* Facettes (valeurs du backend) : une rangée par taxonomie. */}
      {facetsQuery.data ? (
        <View style={styles.facetsWrap}>
          <FacetRow
            label={t('exercises.filter.bodyPart')}
            values={facetsQuery.data.body_parts}
            selected={facets.bodyPart}
            onSelect={(value) => toggleFacet('bodyPart', value)}
          />
          <FacetRow
            label={t('exercises.filter.equipment')}
            values={facetsQuery.data.equipment}
            selected={facets.equipment}
            onSelect={(value) => toggleFacet('equipment', value)}
          />
          <FacetRow
            label={t('exercises.filter.category')}
            values={facetsQuery.data.categories}
            selected={facets.category}
            onSelect={(value) => toggleFacet('category', value)}
          />
        </View>
      ) : null}

      {/* Compte de résultats + réinitialisation. */}
      <View style={styles.resultRow}>
        <Text style={[styles.resultText, { color: colors.mutedForeground }]}>
          {listQuery.isPending
            ? t('common.loading')
            : t('exercises.results', {
                count: exercises.length,
                n: exercises.length,
              })}
        </Text>
        {hasActiveFilters ? (
          <Pressable
            onPress={resetFilters}
            accessibilityRole="button"
            accessibilityLabel={t('exercises.filter.clear')}
            hitSlop={8}
          >
            <Text style={[styles.resetText, { color: colors.volt }]}>
              {t('exercises.filter.clear')}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {listQuery.isPending ? (
        <LoadingState message={t('common.loading')} />
      ) : listQuery.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(listQuery.error)}`)}
          onRetry={() => void listQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : (
        <FlatList
          contentContainerStyle={styles.list}
          data={exercises}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={listQuery.isRefetching}
              tintColor={colors.volt}
              onRefresh={() => void listQuery.refetch()}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title={t('exercises.emptyTitle')}
              description={t('exercises.emptyMessage')}
              icon={<Ionicons name="barbell-outline" size={40} color={colors.mutedForeground} />}
            />
          }
          renderItem={({ item }) => (
            <ExerciseCard exercise={item} onPress={openExercise} />
          )}
        />
      )}
    </Screen>
  );
}

/** Rangée de chips d'une facette (zone / équipement / catégorie). */
function FacetRow({
  label,
  values,
  selected,
  onSelect,
}: {
  label: string;
  values: readonly string[];
  selected: string | undefined;
  onSelect: (value: string) => void;
}) {
  const { colors } = useTheme();
  if (values.length === 0) return null;
  return (
    <View style={styles.facetRow}>
      <Text style={[styles.facetLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.facetScroll}
      >
        {values.map((value) => {
          const active = selected === value;
          return (
            <Pressable
              key={value}
              onPress={() => onSelect(value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.volt : colors.muted,
                  borderColor: active ? colors.volt : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  { color: active ? colors.voltForeground : colors.foreground },
                ]}
                numberOfLines={1}
              >
                {value}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  searchWrap: {
    paddingHorizontal: spacing.lg,
  },
  segmentWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  facetsWrap: {
    paddingTop: spacing.sm,
  },
  facetRow: {
    paddingLeft: spacing.lg,
  },
  facetLabel: {
    ...typography.caption,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: spacing.xs,
  },
  facetScroll: {
    gap: spacing.xs,
    paddingRight: spacing.lg,
    paddingBottom: spacing.sm,
  },
  chip: {
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    maxWidth: 180,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  resultText: {
    ...typography.footnote,
  },
  resetText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
});