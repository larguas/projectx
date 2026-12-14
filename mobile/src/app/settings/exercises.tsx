import { useState } from 'react';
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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Badge,
  Button,
  TextField,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type Exercise = components['schemas']['Exercise'];
type MovementType = components['schemas']['MovementTypeEnum'];

const MOVEMENT_TYPES: MovementType[] = ['compound', 'isolation', 'isometric'];

/**
 * Écran « Exercices » : bibliothèque (globale + personnelle), recherche,
 * création et archivage. Les exercices globaux alimentés par le staff ne
 * sont pas modifiables côté client.
 */
export default function ExercisesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const query = useQuery({
    queryKey: queryKeys.exercises({ search }),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/exercises/', {
        params: { query: { search: search || undefined, page_size: 100 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Exercise[];
    },
  });

  const archiveMutation = useMutation({
    mutationFn: async (exerciseId: string) => {
      const { error, response } = await api.PATCH('/api/v1/exercises/{id}/', {
        params: { path: { id: exerciseId } },
        body: { is_archived: true },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['exercises'] }),
  });

  const confirmArchive = (exercise: Exercise) => {
    Alert.alert(
      t('settings.exercises.archiveConfirm.title'),
      t('settings.exercises.archiveConfirm.message', { name: exercise.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => archiveMutation.mutate(exercise.id),
        },
      ],
    );
  };

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.exercises')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.exercises')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const exercises = (query.data ?? []).filter((e) => !e.is_archived);

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.exercises')}
        subtitle={t('settings.exercises.subtitle')}
        right={
          <Button
            title={t('settings.exercises.create')}
            size="sm"
            onPress={() => setCreateOpen(true)}
          />
        }
      />
      <View style={styles.searchWrap}>
        <TextField
          value={search}
          onChangeText={setSearch}
          placeholder={t('common.search')}
          autoCapitalize="none"
          returnKeyType="search"
        />
      </View>
      <FlatList
        contentContainerStyle={styles.list}
        data={exercises}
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
            title={t('settings.exercises.empty')}
            description={t('settings.exercises.emptyMessage')}
            icon={<Ionicons name="barbell-outline" size={40} color={colors.mutedForeground} />}
          />
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={styles.info}>
                <Text style={[styles.name, { color: colors.foreground }]}>{item.name}</Text>
                {item.muscles.length > 0 ? (
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    {item.muscles.map((m) => m.muscle.name).join(' · ')}
                  </Text>
                ) : null}
              </View>
              {item.is_global ? <Badge label={t('settings.exercises.global')} tone="volt" /> : null}
            </View>
            {item.editable ? (
              <Button
                title={t('common.delete')}
                variant="ghost"
                size="sm"
                onPress={() => confirmArchive(item)}
                disabled={archiveMutation.isPending}
              />
            ) : null}
          </Card>
        )}
      />

      <CreateExerciseModal
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['exercises'] });
        }}
      />
    </Screen>
  );
}

/** Feuille de création d'exercice (nom + type de mouvement). */
function CreateExerciseModal({
  visible,
  onClose,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [movementType, setMovementType] = useState<MovementType>('compound');
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data, error: apiError, response } = await api.POST('/api/v1/exercises/', {
        body: {
          name: name.trim(),
          description: '',
          movement_type: movementType,
        },
      });
      if (apiError || !data) throw toApiError(response.status, apiError);
      return data;
    },
    onSuccess: onCreated,
    onError: (apiErr) => setError(t(`errors.${errorKeyFromApiError(apiErr)}`)),
  });

  const submit = () => {
    if (name.trim().length === 0) {
      setError(t('settings.exercises.nameRequired'));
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
          {t('settings.exercises.create')}
        </Text>
        <TextField
          label={t('settings.exercises.name')}
          value={name}
          onChangeText={setName}
          autoCapitalize="sentences"
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        <Text style={[styles.sheetLabel, { color: colors.mutedForeground }]}>
          {t('settings.exercises.movementType')}
        </Text>
        <View style={styles.typeRow}>
          {MOVEMENT_TYPES.map((type) => (
            <Button
              key={type}
              title={t(`settings.exercises.movementTypes.${type}`)}
              size="sm"
              variant={movementType === type ? 'primary' : 'secondary'}
              onPress={() => setMovementType(type)}
              style={{ flex: 1 }}
            />
          ))}
        </View>
        {error ? <Text style={[styles.sheetError, { color: colors.destructive }]}>{error}</Text> : null}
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
  searchWrap: {
    paddingHorizontal: spacing.lg,
  },
  list: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  info: {
    flex: 1,
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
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
  sheetLabel: {
    ...typography.footnote,
    fontWeight: '600',
  },
  sheetError: {
    ...typography.footnote,
  },
  typeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});