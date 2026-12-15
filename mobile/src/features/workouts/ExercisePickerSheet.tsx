/**
 * F08 (mobile) — picker d'exercices du constructeur de plans.
 *
 * Portage mobile de `ExercisePickerDialog` du frontend : recherche SERVEUR
 * (`?search=`, anti-rebond 300 ms), « Charger plus » accumule les pages,
 * média de l'exercice sur chaque résultat, exercices déjà dans le plan marqués
 * « déjà ajouté » (non sélectionnables). Adaptation mobile : filtres facettes
 * (zone/équipement/catégorie) reportés — la recherche nom suffit pour un plan.
 */

import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { queryKeys } from '@/api/queryKeys';
import { Badge, Button, TextField } from '@/components/ui';
import {
  Exercise,
  listExercises,
} from '@/features/exercises/exerciseApi';
import { ExerciseMedia } from '@/features/exercises/ExerciseMedia';
import { spacing, typography, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';

/** Anti-rebond de la recherche serveur (même convention que le frontend). */
const SEARCH_DEBOUNCE_MS = 300;

export interface ExercisePickerSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Sélection d'un exercice (ajout à la fin du plan). */
  onPick: (exercise: Exercise) => void;
  /** IDs déjà dans le plan (marqués « déjà ajouté », non sélectionnables). */
  addedIds: readonly string[];
}

export function ExercisePickerSheet({ visible, onClose, onPick, addedIds }: ExercisePickerSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  // Pages cumulées par « Charger plus » (réinitialisées à chaque recherche).
  const [extraPages, setExtraPages] = useState<Exercise[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const lastPage = useRef(1);
  const added = useMemo(() => new Set(addedIds), [addedIds]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(search.trim());
      setExtraPages([]);
      lastPage.current = 1;
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useQuery({
    queryKey: [...queryKeys.exercises({ search: debounced || undefined }), 'picker'],
    enabled: visible,
    queryFn: () => listExercises(1, { search: debounced || undefined }),
  });

  const items = useMemo(
    () => [...(query.data?.results ?? []), ...extraPages],
    [query.data, extraPages],
  );

  const loadMore = async () => {
    const next = lastPage.current + 1;
    setLoadingMore(true);
    try {
      const page = await listExercises(next, { search: debounced || undefined });
      lastPage.current = next;
      setExtraPages((current) => [...current, ...page.results]);
    } finally {
      setLoadingMore(false);
    }
  };

  const hasMore = Boolean(query.data?.next) && !loadingMore;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t('settings.workouts.picker.title')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.workouts.picker.description')}
        </Text>

        <View style={styles.searchWrap}>
          <TextField
            value={search}
            onChangeText={setSearch}
            placeholder={t('settings.workouts.picker.searchPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => setDebounced(search.trim())}
          />
        </View>

        {query.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.volt} />
          </View>
        ) : items.length === 0 ? (
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>
            {t('settings.workouts.picker.empty')}
          </Text>
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => {
              const alreadyAdded = added.has(item.id);
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: alreadyAdded }}
                  disabled={alreadyAdded}
                  onPress={() => onPick(item)}
                  style={[styles.row, { borderColor: colors.border, opacity: alreadyAdded ? 0.5 : 1 }]}
                >
                  <ExerciseMedia
                    animationUrl={item.animation_url}
                    imageUrl={item.image_url}
                    name={item.name}
                    style={styles.thumb}
                  />
                  <View style={styles.rowText}>
                    <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>
                      {item.name}
                    </Text>
                    {item.movement_type ? (
                      <Badge
                        label={t(`exercises.movementTypes.${item.movement_type}`)}
                        tone="neutral"
                      />
                    ) : null}
                  </View>
                  {alreadyAdded ? (
                    <Badge label={t('settings.workouts.builder.alreadyAdded')} tone="info" />
                  ) : null}
                </Pressable>
              );
            }}
            ListFooterComponent={
              hasMore ? (
                <Button
                  title={t('settings.workouts.picker.loadMore')}
                  variant="ghost"
                  onPress={() => void loadMore()}
                  fullWidth
                />
              ) : undefined
            }
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    maxHeight: '85%',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { ...typography.heading, fontSize: 18 },
  description: { ...typography.caption },
  searchWrap: { paddingVertical: spacing.xs },
  center: { paddingVertical: spacing.xl, alignItems: 'center' },
  empty: { ...typography.body, textAlign: 'center', paddingVertical: spacing.lg },
  listContent: { paddingBottom: spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  thumb: { width: 48, height: 48, borderRadius: radius.sm },
  rowText: { flex: 1, gap: spacing.xs },
  name: { ...typography.body },
});