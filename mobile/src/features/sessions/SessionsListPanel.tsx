/**
 * Panneau « Séances » : liste paginée (Précédent/Suivant — miroir du frontend)
 * avec filtre par statut (puces défilantes : « échouées » inclus) et création
 * manuelle. Une séance mène à son détail (analyse, signaux, annotations).
 * Aucune action d'état depuis la liste (parité frontend) : annulation etc.
 * vivent dans le détail.
 *
 * Extrait de l'ancien écran de pile `app/sessions.tsx` pour le hub à onglets
 * « Séances » (segment Séances) — écran fin, logique dans le dossier feature.
 */

import { useMemo, useState, type RefObject } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { SessionCreateSheet } from '@/features/sessions/SessionCreateSheet';
import {
  Badge,
  Button,
  ChoiceChips,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionList = components['schemas']['SessionList'];
type PaginatedSessions = components['schemas']['PaginatedSessionListList'];

/** Filtre de statut présenté dans les puces (miroir du frontend : 5 statuts). */
type StatusFilter = 'all' | 'created' | 'recording' | 'completed' | 'cancelled' | 'failed';

const STATUS_VALUES: readonly Exclude<StatusFilter, 'all'>[] = [
  'created',
  'recording',
  'completed',
  'cancelled',
  'failed',
];

export interface SessionsListPanelProps {
  /**
   * Ref optionnelle de la liste défilante — branchée par le hub sur
   * `useScrollToTopOnTabPress` (re-tap sur l'onglet = retour en haut).
   */
  listRef?: RefObject<FlatList<SessionList> | null>;
}

export function SessionsListPanel({ listRef }: SessionsListPanelProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [page, setPage] = useState(1);
  const [createVisible, setCreateVisible] = useState(false);

  // Sportif « à soi » : figé pour la création manuelle (le sélecteur
  // multi-athlètes du frontend arrive avec l'espace coach).
  const { athlete } = useMyAthlete();

  const query = useQuery({
    queryKey: queryKeys.sessions({ status: filter, page }),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/sessions/', {
        params: {
          query: {
            page,
            sort_by: 'created_at',
            order: 'desc',
            ...(filter !== 'all' ? { status: filter } : {}),
          },
        },
      });
      if (error) throw toApiError(response.status, error);
      return data as PaginatedSessions;
    },
  });

  const changeFilter = (next: StatusFilter) => {
    setFilter(next);
    // Tout changement de filtre revient à la page 1 (miroir du frontend).
    setPage(1);
  };

  const refetch = () => void query.refetch();

  const filterOptions = useMemo(
    () => [
      { value: 'all' as const, label: t('sessions.filterAll') },
      ...STATUS_VALUES.map((value) => ({
        value,
        label: t(`common.sessionStatus.${value}`),
      })),
    ],
    [t],
  );

  const sessions = query.data?.results ?? [];
  const count = query.data?.count ?? 0;
  const language = i18n.language;

  return (
    <View style={styles.root}>
      {/* Filtre statut : puces défilantes (7 options — trop dense pour un
          SegmentedControl sur téléphone ; adaptation mobile documentée). */}
      <View style={styles.chipWrap}>
        <ChoiceChips
          options={filterOptions}
          value={filter}
          onChange={changeFilter}
          ariaLabel={t('sessions.filters.status')}
        />
      </View>

      {/* Création manuelle (miroir du dialog frontend : athlete figé,
          source 'mobile', canaux déclarés à la main sans placement). */}
      <View style={styles.createRow}>
        <Button
          title={t('sessions.create.button')}
          size="sm"
          disabled={athlete === undefined}
          onPress={() => setCreateVisible(true)}
        />
      </View>

      {query.isPending ? (
        <LoadingState message={t('common.loading')} />
      ) : query.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={refetch}
          retryLabel={t('common.retry')}
        />
      ) : (
        <>
          {/* Pagination Précédent/Suivant + compteur (miroir du frontend). */}
          <View style={styles.pagerRow}>
            <Button
              title={t('sessions.previous')}
              variant="ghost"
              size="sm"
              disabled={!query.data?.previous}
              onPress={() => setPage((current) => Math.max(1, current - 1))}
            />
            <View style={styles.pagerInfo}>
              <Text style={[styles.pageLabel, { color: colors.foreground }]}>
                {t('sessions.pageInfo', { page })}
              </Text>
              <Text style={[styles.countLabel, { color: colors.mutedForeground }]}>
                {t('sessions.count', { count, n: count })}
              </Text>
            </View>
            <Button
              title={t('sessions.next')}
              variant="ghost"
              size="sm"
              disabled={!query.data?.next}
              onPress={() => setPage((current) => current + 1)}
            />
          </View>

          <FlatList
            ref={listRef}
            data={sessions}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            refreshControl={
              <RefreshControl
                refreshing={query.isRefetching}
                tintColor={colors.volt}
                onRefresh={refetch}
              />
            }
            ListEmptyComponent={
              filter === 'all' ? (
                <EmptyState
                  title={t('sessions.emptyTitle')}
                  description={t('sessions.emptyMessage')}
                  icon={<Ionicons name="calendar-outline" size={40} color={colors.mutedForeground} />}
                />
              ) : (
                <EmptyState
                  title={t('sessions.emptyFilteredTitle')}
                  description={t('sessions.emptyFilteredMessage')}
                  icon={<Ionicons name="calendar-outline" size={40} color={colors.mutedForeground} />}
                  actionLabel={t('sessions.emptyFilteredAction')}
                  onAction={() => changeFilter('all')}
                />
              )
            }
            renderItem={({ item }) => (
              <SessionRow
                session={item}
                language={language}
                onPress={() => router.push(`/session/${item.id}`)}
              />
            )}
          />
        </>
      )}

      <SessionCreateSheet
        visible={createVisible}
        athleteId={athlete?.id ?? null}
        onClose={() => setCreateVisible(false)}
        onCreated={() => {
          setCreateVisible(false);
          // Rafraîchit la liste (et tout ce qui vit sous le préfixe 'sessions').
          void queryClient.invalidateQueries({ queryKey: ['sessions'] });
        }}
      />
    </View>
  );
}

/** Ligne de séance : type, statut, dates, source (libellé i18n). */
function SessionRow({
  session,
  language,
  onPress,
}: {
  session: SessionList;
  language: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();

  const statusLabel = t(`common.sessionStatus.${session.status}`);
  const statusTone =
    session.status === 'completed'
      ? 'success'
      : session.status === 'recording'
        ? 'volt'
        : session.status === 'failed' || session.status === 'cancelled'
          ? 'destructive'
          : 'neutral';

  // Date en fuseau local (Intl selon la langue active — pas de toLocale UTC).
  const date = session.started_at ?? session.created_at;
  const dateLabel = date
    ? new Intl.DateTimeFormat(language, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date(date))
    : '—';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <View style={[styles.iconWrap, { backgroundColor: colors.muted }]}>
        <Ionicons name="pulse" size={18} color={colors.volt} />
      </View>
      <View style={styles.info}>
        <Text style={[styles.type, { color: colors.foreground }]}>
          {session.exercise?.name ??
            session.workout?.name ??
            t(`sessions.types.${session.session_type}`)}
        </Text>
        <Text style={[styles.date, { color: colors.mutedForeground }]}>
          {dateLabel} · {t(`sessions.summary.sources.${session.source}`)}
        </Text>
      </View>
      <Badge label={statusLabel} tone={statusTone as never} />
      <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  chipWrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  createRow: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  pagerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  pagerInfo: {
    alignItems: 'center',
  },
  pageLabel: {
    ...typography.callout,
    fontWeight: '600',
  },
  countLabel: {
    ...typography.footnote,
    marginTop: 2,
  },
  list: {
    padding: spacing.lg,
    paddingTop: 0,
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
  },
  type: {
    ...typography.callout,
    fontWeight: '600',
  },
  date: {
    ...typography.footnote,
    marginTop: 2,
  },
});