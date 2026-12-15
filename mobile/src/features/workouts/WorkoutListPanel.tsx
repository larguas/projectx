/**
 * Panneau « Programmes » (F08) : liste des plans d'entraînement visibles
 * (propres + sportifs partagés), création, pagination Précédent/Suivant.
 *
 * Extrait de `app/settings/workouts.tsx` pour être réutilisé tel quel dans
 * le hub « Séances » (segment Programmes) — écran fin, logique dans le
 * dossier feature. Tap sur une carte → détail (`/workout/{id}`) ; maintien
 * du doigt → feuille d'édition nom/notes (si le plan est éditable) ;
 * balayage de la ligne (convention iOS) → actions Modifier (constructeur)
 * et Supprimer (si le plan est éditable).
 */

import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useState, type RefObject } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Button,
  Card,
  TextField,
  LoadingState,
  ErrorState,
  EmptyState,
  SwipeableRow,
  type SwipeAction,
} from '@/components/ui';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { WorkoutEditSheet } from '@/features/workouts/WorkoutEditSheet';
import {
  createWorkout,
  deleteWorkout,
  listWorkouts,
  type PaginatedWorkoutList,
} from '@/features/workouts/workoutApi';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

export type WorkoutListItem = PaginatedWorkoutList['results'][number];

export interface WorkoutListPanelProps {
  /**
   * Ref optionnelle de la liste défilante — branchée par le hub sur
   * `useScrollToTopOnTabPress` (re-tap sur l'onglet = retour en haut).
   */
  listRef?: RefObject<FlatList<WorkoutListItem> | null>;
}

export function WorkoutListPanel({ listRef }: WorkoutListPanelProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { athlete } = useMyAthlete();
  const [createVisible, setCreateVisible] = useState(false);
  const [page, setPage] = useState(1);
  // Plan en cours d'édition (maintien du doigt sur la ligne) — `null` =
  // feuille fermée. Le panneau de liste porte les mêmes types que le détail
  // (`results: Workout[]`), la feuille est donc réutilisable telle quelle.
  const [editingWorkout, setEditingWorkout] = useState<WorkoutListItem | null>(null);

  const query = useQuery({
    queryKey: queryKeys.workoutsList(page),
    queryFn: () => listWorkouts(page),
  });

  // Suppression depuis la liste (balayage) — même mutation/invalidation que
  // le détail ; le backend reste l'autorité (403/404 gérés par le client).
  const deleteMutation = useMutation({
    mutationFn: (workoutId: string) => deleteWorkout(workoutId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['workouts'] });
    },
  });

  const confirmDelete = (workout: WorkoutListItem) => {
    Alert.alert(
      t('settings.workouts.deleteConfirm.title'),
      t('settings.workouts.deleteConfirm.message', { name: workout.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => deleteMutation.mutate(workout.id),
        },
      ],
    );
  };

  if (query.isPending) {
    return (
      <View style={styles.root}>
        <LoadingState message={t('common.loading')} />
      </View>
    );
  }

  if (query.isError) {
    return (
      <View style={styles.root}>
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </View>
    );
  }

  const data = query.data;
  const workouts = data?.results ?? [];

  return (
    <View style={styles.root}>
      {/* Compteur + création (miroir de l'en-tête frontend « Nouvel
          entraînement » ; compteur « plans visibles », propres + partagés). */}
      <View style={styles.toolbar}>
        <Text style={[styles.countLabel, { color: colors.mutedForeground }]}>
          {t('settings.workouts.visibleCount', { count: workouts.length, n: workouts.length })}
        </Text>
        <Button
          title={t('settings.workouts.create')}
          size="sm"
          disabled={!athlete}
          onPress={() => setCreateVisible(true)}
        />
      </View>

      <FlatList
        ref={listRef}
        contentContainerStyle={styles.list}
        data={workouts}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            tintColor={colors.volt}
            onRefresh={() => void query.refetch()}
          />
        }
        ListEmptyComponent={
          <EmptyState
            title={t('settings.workouts.empty')}
            description={t('settings.workouts.emptyMessage')}
            icon={<Ionicons name="list-outline" size={40} color={colors.mutedForeground} />}
          />
        }
        ListFooterComponent={
          workouts.length === 0 ? undefined : (
            <View style={styles.pager}>
              <Button
                title={t('sessions.previous')}
                variant="secondary"
                size="sm"
                disabled={!data?.previous}
                onPress={() => setPage((current) => Math.max(1, current - 1))}
              />
              <Text style={[styles.pageLabel, { color: colors.foreground }]}>
                {t('sessions.pageInfo', { page })}
              </Text>
              <Button
                title={t('common.next')}
                variant="secondary"
                size="sm"
                disabled={!data?.next}
                onPress={() => setPage((current) => current + 1)}
              />
            </View>
          )
        }
        renderItem={({ item }) => {
          // Actions de la ligne (convention iOS — balayage vers la gauche) :
          // « Modifier » mène au constructeur (miroir de la liste frontend),
          // « Supprimer » seulement si le plan est éditable (confort ; le
          // backend reste l'autorité).
          const actions: SwipeAction[] = [
            {
              key: 'edit',
              label: t('common.edit'),
              icon: <Ionicons name="pencil-outline" size={20} color={colors.foreground} />,
              onPress: () => router.push(`/workout/${item.id}/builder`),
            },
          ];
          if (item.editable) {
            actions.push({
              key: 'delete',
              label: t('common.delete'),
              icon: (
                <Ionicons
                  name="trash-outline"
                  size={20}
                  color={colors.destructiveForeground}
                />
              ),
              tone: 'destructive',
              onPress: () => confirmDelete(item),
            });
          }
          return (
            // L'espacement entre lignes vit sur le conteneur (et non sur la
            // carte) : la rangée d'actions révélée fait alors exactement la
            // hauteur de la carte, sans déborder dans le vide entre deux
            // programmes.
            <SwipeableRow
              closeLabel={t('common.close')}
              actions={actions}
              containerStyle={styles.listItem}
            >
              <Card
                onPress={() => router.push(`/workout/${item.id}`)}
                // Maintien du doigt → édition nom/notes (gating confort
                // `editable` — le backend reste l'autorité, 403 géré par la
                // feuille). Un plan partagé non éditable : aucun effet.
                onLongPress={item.editable ? () => setEditingWorkout(item) : undefined}
                style={{ marginBottom: 0 }}
              >
                <View style={styles.row}>
                  <View style={styles.info}>
                    <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                      {t('settings.workouts.exerciseCount', {
                        count: item.exercises.length,
                        n: item.exercises.length,
                      })}
                      {item.athlete !== null ? ` · ${item.athlete.sport || '—'}` : ''}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                </View>
              </Card>
            </SwipeableRow>
          );
        }}
      />

      <CreateWorkoutModal
        visible={createVisible}
        athleteId={athlete?.id ?? null}
        onClose={() => setCreateVisible(false)}
        onCreated={() => setCreateVisible(false)}
      />

      {/* Édition nom/notes (maintien du doigt) — même feuille que le détail ;
          l'invalidation `workouts` est portée par la feuille elle-même. */}
      <WorkoutEditSheet
        visible={editingWorkout !== null}
        workout={editingWorkout}
        onClose={() => setEditingWorkout(null)}
      />
    </View>
  );
}

/** Feuille de création d'entraînement (nom + notes — miroir `WorkoutFormDialog` frontend). */
function CreateWorkoutModal({
  visible,
  athleteId,
  onClose,
  onCreated,
}: {
  visible: boolean;
  athleteId: string | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () =>
      createWorkout({ name: name.trim(), athlete: athleteId, notes: notes.trim() }),
    // Invalidation systématique (miroir du pattern 6c : rien de périmé côté client).
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['workouts'] });
    },
    onSuccess: () => {
      setName('');
      setNotes('');
      onCreated();
    },
    onError: (apiErr) => setError(t(`errors.${errorKeyFromApiError(apiErr)}`)),
  });

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError(t('settings.workouts.nameRequired'));
      return;
    }
    if (trimmed.length > 200) {
      setError(t('settings.workouts.nameInvalid'));
      return;
    }
    setError(null);
    createMutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.workouts.create')}
        </Text>
        <TextField
          label={t('settings.workouts.name')}
          value={name}
          onChangeText={setName}
          autoCapitalize="sentences"
          returnKeyType="done"
        />
        <TextField
          label={t('settings.workouts.notes')}
          value={notes}
          onChangeText={setNotes}
          multiline
          autoCapitalize="sentences"
        />
        {error ? (
          <Text style={[styles.sheetError, { color: colors.destructive }]}>{error}</Text>
        ) : null}
        <Button
          title={t('common.create')}
          onPress={submit}
          loading={createMutation.isPending}
          fullWidth
          size="lg"
        />
        <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  countLabel: {
    ...typography.footnote,
  },
  list: {
    padding: spacing.lg,
    paddingTop: 0,
    paddingBottom: spacing.xxxl,
  },
  // Espacement entre les lignes de la liste (vit sur le conteneur balayable,
  // PAS sur la carte : les actions révélées font la hauteur exacte de carte).
  listItem: {
    marginBottom: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  info: {
    flex: 1,
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
    flexShrink: 1,
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  pageLabel: {
    ...typography.footnote,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  sheetTitle: {
    ...typography.heading,
  },
  sheetError: {
    ...typography.footnote,
  },
});