import { useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  listTeams,
  createTeam,
  listTeamMembers,
  searchUsers,
  inviteMember,
  acceptMembership,
  removeMember,
  deleteTeam,
  type Team,
  type TeamMembership,
  type UserSearchResult,
} from '@/features/teams/teamApi';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  TextField,
  Badge,
  SegmentedControl,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Ton du badge selon le statut d'adhésion. */
function statusTone(status: TeamMembership['status']): 'success' | 'warning' | 'destructive' {
  if (status === 'active') return 'success';
  if (status === 'pending') return 'warning';
  return 'destructive';
}

/**
 * Écran « Équipes » : liste des équipes, création, et détail (membres,
 * invitation par recherche, acceptation d'adhésion, retrait/suppression
 * pour le propriétaire). Vue maître-détail dans le même écran.
 */
export default function TeamsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const user = useSessionStore((s) => s.user);
  const queryClient = useQueryClient();
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');

  const teamsQuery = useQuery({
    queryKey: queryKeys.teams,
    queryFn: listTeams,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['teams'] });
  };

  const create = useMutation({
    mutationFn: () => createTeam(newName.trim()),
    onSuccess: () => {
      setNewName('');
      setCreateOpen(false);
      invalidate();
    },
  });

  const remove = useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) =>
      removeMember(teamId, userId),
    onSuccess: invalidate,
  });

  const destroy = useMutation({
    mutationFn: (teamId: string) => deleteTeam(teamId),
    onSuccess: () => {
      setSelectedTeam(null);
      invalidate();
    },
  });

  const onRemoveMember = (team: Team, member: TeamMembership) => {
    Alert.alert(
      t('settings.account.teams.removeTitle'),
      t('settings.account.teams.removeMessage', { email: member.email }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.account.teams.remove'),
          style: 'destructive',
          onPress: () => remove.mutate({ teamId: team.id, userId: member.user_id }),
        },
      ],
    );
  };

  const onDeleteTeam = (team: Team) => {
    Alert.alert(
      t('settings.account.teams.deleteTitle'),
      t('settings.account.teams.deleteMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.account.teams.delete'),
          style: 'destructive',
          onPress: () => destroy.mutate(team.id),
        },
      ],
    );
  };

  if (teamsQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountTeams')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (teamsQuery.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountTeams')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(teamsQuery.error)}`)}
          onRetry={() => void teamsQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  // --- Vue détail d'une équipe -------------------------------------------------
  if (selectedTeam) {
    return (
      <TeamDetail
        team={selectedTeam}
        onBack={() => setSelectedTeam(null)}
        isOwner={user != null && selectedTeam.owner_id === user.id}
        currentUserId={user?.id ?? ''}
        onRemoveMember={onRemoveMember}
        onDeleteTeam={onDeleteTeam}
        removeBusy={remove.isPending || destroy.isPending}
      />
    );
  }

  // --- Vue liste ----------------------------------------------------------------
  const teams = teamsQuery.data ?? [];

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.accountTeams')}
        subtitle={t('settings.account.teams.subtitle')}
        right={
          <Button
            title={createOpen ? t('common.cancel') : t('settings.account.teams.create')}
            size="sm"
            variant={createOpen ? 'secondary' : 'primary'}
            onPress={() => setCreateOpen((v) => !v)}
          />
        }
      />
      {createOpen ? (
        <View style={styles.createBox}>
          <TextField
            label={t('settings.account.teams.nameLabel')}
            value={newName}
            onChangeText={setNewName}
            placeholder={t('settings.account.teams.namePlaceholder')}
            autoCapitalize="words"
          />
          {create.isError ? (
            <Text style={[styles.error, { color: colors.destructive }]}>
              {t(`errors.${errorKeyFromApiError(create.error)}`)}
            </Text>
          ) : null}
          <Button
            title={t('settings.account.teams.create')}
            loading={create.isPending}
            disabled={newName.trim().length === 0}
            fullWidth
            onPress={() => create.mutate()}
          />
        </View>
      ) : null}
      <FlatList
        contentContainerStyle={styles.list}
        data={teams}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={teamsQuery.isRefetching}
            tintColor={colors.volt}
            onRefresh={() => void teamsQuery.refetch()}
          />
        }
        ListEmptyComponent={
          <EmptyState
            title={t('settings.account.teams.empty')}
            description={t('settings.account.teams.emptyMessage')}
            icon={<Ionicons name="people-outline" size={40} color={colors.mutedForeground} />}
          />
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => setSelectedTeam(item)}>
            <Card>
              <View style={styles.row}>
                <View style={styles.info}>
                  <Text style={[styles.name, { color: colors.foreground }]}>{item.name}</Text>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    {item.owner_id === user?.id
                      ? t('settings.account.teams.youAreOwner')
                      : item.owner_email}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
              </View>
            </Card>
          </Pressable>
        )}
      />
    </Screen>
  );
}

/** Vue détail : membres, invitation, actions propriétaire. */
function TeamDetail({
  team,
  onBack,
  isOwner,
  currentUserId,
  onRemoveMember,
  onDeleteTeam,
  removeBusy,
}: {
  team: Team;
  onBack: () => void;
  isOwner: boolean;
  currentUserId: string;
  onRemoveMember: (team: Team, member: TeamMembership) => void;
  onDeleteTeam: (team: Team) => void;
  removeBusy: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [inviteRole, setInviteRole] = useState<'coach' | 'athlete'>('coach');
  const [searchResults, setSearchResults] = useState<UserSearchResult[] | null>(null);

  const membersQuery = useQuery({
    queryKey: queryKeys.teamMembers(team.id),
    queryFn: () => listTeamMembers(team.id),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['teams'] });
  };

  const accept = useMutation({
    mutationFn: () => acceptMembership(team.id),
    onSuccess: invalidate,
  });

  const invite = useMutation({
    mutationFn: (userId: string) => inviteMember(team.id, userId, inviteRole),
    onSuccess: () => {
      setSearchResults(null);
      setSearch('');
      invalidate();
    },
  });

  const members = membersQuery.data ?? [];
  const myMembership = members.find((m) => m.user_id === currentUserId);

  const onSearch = () => {
    const q = search.trim();
    if (q.length < 2) {
      setSearchResults([]);
      return;
    }
    void searchUsers(q).then(setSearchResults).catch(() => setSearchResults([]));
  };

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={team.name}
        subtitle={t('settings.account.teams.memberCount', { count: members.length, n: members.length })}
        right={
          <Button title={t('common.back')} size="sm" variant="ghost" onPress={onBack} />
        }
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={members}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={membersQuery.isRefetching}
            tintColor={colors.volt}
            onRefresh={() => void membersQuery.refetch()}
          />
        }
        ListEmptyComponent={
          membersQuery.isPending ? (
            <LoadingState message={t('common.loading')} />
          ) : (
            <EmptyState
              title={t('settings.account.teams.emptyMembers')}
              icon={<Ionicons name="people-outline" size={40} color={colors.mutedForeground} />}
            />
          )
        }
        ListHeaderComponent={
          <View>
            {myMembership?.status === 'pending' ? (
              <Card>
                <View style={styles.acceptRow}>
                  <Text style={[styles.acceptText, { color: colors.foreground }]}>
                    {t('settings.account.teams.pendingJoin')}
                  </Text>
                  <Button
                    title={t('settings.account.teams.accept')}
                    size="sm"
                    loading={accept.isPending}
                    onPress={() => accept.mutate()}
                  />
                </View>
              </Card>
            ) : null}
            {isOwner ? (
              <Card>
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  {t('settings.account.teams.inviteLabel')}
                </Text>
                <View style={styles.searchRow}>
                  <View style={styles.searchInput}>
                    <TextField
                      value={search}
                      onChangeText={setSearch}
                      placeholder={t('settings.account.teams.searchPlaceholder')}
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="search"
                      onSubmitEditing={onSearch}
                    />
                  </View>
                  <Button
                    title={t('common.search')}
                    size="sm"
                    variant="secondary"
                    onPress={onSearch}
                  />
                </View>
                {searchResults !== null ? (
                  searchResults.length === 0 ? (
                    <Text style={[styles.noResults, { color: colors.mutedForeground }]}>
                      {t('settings.account.teams.noResults')}
                    </Text>
                  ) : (
                    <View style={styles.results}>
                      {searchResults.map((result) => (
                        <View key={result.id} style={styles.resultRow}>
                          <Text
                            style={[styles.resultName, { color: colors.foreground }]}
                            numberOfLines={1}
                          >
                            {result.display_name ?? result.id.slice(0, 8)}
                          </Text>
                          <Button
                            title={t('settings.account.teams.invite')}
                            size="sm"
                            variant="secondary"
                            loading={invite.isPending}
                            onPress={() => invite.mutate(result.id)}
                          />
                        </View>
                      ))}
                    </View>
                  )
                ) : null}
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  {t('settings.account.teams.inviteRole')}
                </Text>
                <SegmentedControl<'coach' | 'athlete'>
                  value={inviteRole}
                  onChange={setInviteRole}
                  options={[
                    { value: 'coach', label: t('settings.account.teams.roleCoach') },
                    { value: 'athlete', label: t('settings.account.teams.roleAthlete') },
                  ]}
                />
                {invite.isError ? (
                  <Text style={[styles.error, { color: colors.destructive }]}>
                    {t(`errors.${errorKeyFromApiError(invite.error)}`)}
                  </Text>
                ) : null}
              </Card>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={styles.info}>
                <Text style={[styles.name, { color: colors.foreground }]}>{item.email}</Text>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                  {t(`settings.account.teams.roles.${item.role}`)}
                </Text>
              </View>
              <View style={styles.end}>
                <Badge
                  label={t(`settings.account.teams.statuses.${item.status}`)}
                  tone={statusTone(item.status)}
                />
                {isOwner && item.user_id !== currentUserId && item.status === 'active' ? (
                  <Button
                    title={t('settings.account.teams.remove')}
                    size="sm"
                    variant="ghost"
                    loading={removeBusy}
                    onPress={() => onRemoveMember(team, item)}
                  />
                ) : null}
              </View>
            </View>
          </Card>
        )}
        ListFooterComponent={
          isOwner ? (
            <View style={styles.footer}>
              <Button
                title={t('settings.account.teams.delete')}
                variant="destructive"
                loading={removeBusy}
                fullWidth
                onPress={() => onDeleteTeam(team)}
              />
            </View>
          ) : undefined
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  createBox: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  info: {
    flex: 1,
  },
  end: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  name: {
    ...typography.callout,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
  acceptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  acceptText: {
    ...typography.footnote,
    flex: 1,
  },
  sectionLabel: {
    ...typography.footnote,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
  },
  noResults: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  results: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  resultName: {
    ...typography.callout,
    flex: 1,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  footer: {
    marginTop: spacing.lg,
  },
});