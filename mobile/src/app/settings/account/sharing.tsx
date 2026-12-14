import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  listGrants,
  createGrant,
  acceptGrant,
  denyGrant,
  revokeGrant,
  ACCESS_SCOPES,
  scopeLabelKey,
  type Grant,
} from '@/features/sharing/sharingApi';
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
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];
type CoachProfile = Schemas['CoachProfile'];
type Team = Schemas['Team'];

/** Ton du badge selon le statut d'un partage. */
function statusTone(status: Grant['status']): 'neutral' | 'info' | 'success' | 'warning' | 'destructive' {
  if (status === 'active') return 'success';
  if (status === 'pending') return 'info';
  if (status === 'expired') return 'warning';
  if (status === 'revoked' || status === 'denied') return 'destructive';
  return 'neutral';
}

/**
 * Écran « Partage de données » (F07) : deux onglets — les partages que
 * J'accorde (coach/équipe, création + révocation) et les invitations reçues
 * (acceptation/refus). La création exige un e-mail vérifié.
 */
export default function SharingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const user = useSessionStore((s) => s.user);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'granted' | 'received'>('granted');
  const [createOpen, setCreateOpen] = useState(false);

  const grantsQuery = useQuery({
    queryKey: queryKeys.accessGrants(),
    queryFn: listGrants,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['access-grants'] });
  };

  const accept = useMutation({
    mutationFn: acceptGrant,
    onSuccess: invalidate,
  });
  const deny = useMutation({
    mutationFn: denyGrant,
    onSuccess: invalidate,
  });

  const grants = grantsQuery.data ?? [];
  const granted = grants.filter((g) => g.granted_by_id === user?.id);
  const received = grants.filter(
    (g) => g.status === 'pending' && g.grantee_type === 'coach' && g.granted_by_id !== user?.id,
  );

  const emailVerified = user?.email_verified_at != null;

  const onRevoke = (grant: Grant) => {
    Alert.alert(t('settings.account.sharing.revokeTitle'), t('settings.account.sharing.revokeMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.account.sharing.revoke'),
        style: 'destructive',
        onPress: () => revoke.mutate(grant.id),
      },
    ]);
  };

  const revoke = useMutation({ mutationFn: revokeGrant, onSuccess: invalidate });

  const onAccept = (grant: Grant) => {
    accept.mutate(grant.id);
  };

  const onDeny = (grant: Grant) => {
    Alert.alert(t('settings.account.sharing.denyTitle'), t('settings.account.sharing.denyMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.account.sharing.deny'), style: 'destructive', onPress: () => deny.mutate(grant.id) },
    ]);
  };

  if (grantsQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountSharing')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (grantsQuery.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountSharing')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(grantsQuery.error)}`)}
          onRetry={() => void grantsQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.accountSharing')}
        subtitle={t('settings.account.sharing.subtitle')}
      />
      <View style={styles.tabs}>
        <SegmentedControl<'granted' | 'received'>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'granted', label: t('settings.account.sharing.tabGranted') },
            { value: 'received', label: t('settings.account.sharing.tabReceived') },
          ]}
        />
      </View>

      {tab === 'granted' ? (
        <View style={styles.body}>
          {!emailVerified ? (
            <Card>
              <Text style={[styles.notice, { color: colors.mutedForeground }]}>
                {t('settings.account.sharing.emailNotVerified')}
              </Text>
            </Card>
          ) : null}
          <Button
            title={createOpen ? t('common.cancel') : t('settings.account.sharing.create')}
            variant={createOpen ? 'secondary' : 'primary'}
            onPress={() => setCreateOpen((v) => !v)}
            disabled={!emailVerified}
            fullWidth
          />
          {createOpen ? (
            <GrantCreateForm
              onCreated={() => {
                setCreateOpen(false);
                invalidate();
              }}
            />
          ) : null}
          <FlatList
            data={granted}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              <EmptyState
                title={t('settings.account.sharing.emptyGranted')}
                description={t('settings.account.sharing.emptyGrantedMessage')}
                icon={<Ionicons name="share-social-outline" size={40} color={colors.mutedForeground} />}
              />
            }
            renderItem={({ item }) => (
              <GrantCard
                grant={item}
                mode="granted"
                busy={revoke.isPending}
                onPrimary={() => onRevoke(item)}
                primaryLabel={t('settings.account.sharing.revoke')}
              />
            )}
          />
        </View>
      ) : (
        <FlatList
          data={received}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <EmptyState
              title={t('settings.account.sharing.emptyReceived')}
              description={t('settings.account.sharing.emptyReceivedMessage')}
              icon={<Ionicons name="mail-open-outline" size={40} color={colors.mutedForeground} />}
            />
          }
          renderItem={({ item }) => (
            <GrantCard
              grant={item}
              mode="received"
              busy={accept.isPending || deny.isPending}
              onPrimary={() => onAccept(item)}
              primaryLabel={t('settings.account.sharing.accept')}
              onSecondary={() => onDeny(item)}
              secondaryLabel={t('settings.account.sharing.deny')}
            />
          )}
        />
      )}
    </Screen>
  );
}

/** Carte de partage : athlète, destinataire, scopes, statut, expiration. */
function GrantCard({
  grant,
  mode,
  busy,
  onPrimary,
  primaryLabel,
  onSecondary,
  secondaryLabel,
}: {
  grant: Grant;
  mode: 'granted' | 'received';
  busy: boolean;
  onPrimary: () => void;
  primaryLabel: string;
  onSecondary?: () => void;
  secondaryLabel?: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const scopes = Array.isArray(grant.scopes) ? (grant.scopes as string[]) : [];

  return (
    <Card>
      <View style={styles.cardHeader}>
        <Text style={[styles.athlete, { color: colors.foreground }]}>
          {mode === 'granted'
            ? grant.athlete_display_name ?? t('settings.account.sharing.unknownAthlete')
            : t('settings.account.sharing.from', {
                name: grant.athlete_display_name ?? t('settings.account.sharing.unknownAthlete'),
              })}
        </Text>
        <Badge label={t(`settings.account.sharing.status.${grant.status}`)} tone={statusTone(grant.status)} />
      </View>
      <GrantRecipient grant={grant} />
      <View style={styles.scopes}>
        {scopes.map((scope) => {
          const key = scopeLabelKey(scope);
          return (
            <View key={scope} style={[styles.scopeChip, { borderColor: colors.border }]}>
              <Text style={[styles.scopeText, { color: colors.mutedForeground }]}>
                {key ? t(key) : scope}
              </Text>
            </View>
          );
        })}
      </View>
      {grant.expires_at ? (
        <Text style={[styles.expiry, { color: colors.mutedForeground }]}>
          {t('settings.account.sharing.expiresAt', {
            date: new Date(grant.expires_at).toLocaleDateString(undefined, { dateStyle: 'medium' }),
          })}
        </Text>
      ) : (
        <Text style={[styles.expiry, { color: colors.mutedForeground }]}>
          {t('settings.account.sharing.noExpiry')}
        </Text>
      )}
      <View style={styles.actions}>
        <Button title={primaryLabel} size="sm" variant="secondary" loading={busy} onPress={onPrimary} />
        {onSecondary && secondaryLabel ? (
          <Button title={secondaryLabel} size="sm" variant="ghost" loading={busy} onPress={onSecondary} />
        ) : null}
      </View>
    </Card>
  );
}

/** Résout le nom du destinataire (coach ou équipe) via les détails. */
function GrantRecipient({ grant }: { grant: Grant }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const coachQuery = useQuery({
    queryKey: ['coaches', grant.grantee_coach_id],
    enabled: grant.grantee_type === 'coach' && grant.grantee_coach_id !== '',
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/coaches/{id}/', {
        params: { path: { id: grant.grantee_coach_id } },
      });
      if (error) throw toApiError(response.status, error);
      return data as CoachProfile;
    },
  });

  const teamQuery = useQuery({
    queryKey: queryKeys.team(grant.grantee_team_id),
    enabled: grant.grantee_type === 'team' && grant.grantee_team_id !== '',
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/teams/{id}/', {
        params: { path: { id: grant.grantee_team_id } },
      });
      if (error) throw toApiError(response.status, error);
      return data as Team;
    },
  });

  const fallback =
    grant.grantee_type === 'team'
      ? `#${grant.grantee_team_id.slice(0, 8)}`
      : `#${grant.grantee_coach_id.slice(0, 8)}`;
  const name =
    grant.grantee_type === 'team'
      ? teamQuery.data?.name || fallback
      : coachQuery.data?.organization_name?.trim() || fallback;

  return (
    <Text style={[styles.recipient, { color: colors.mutedForeground }]}>
      {grant.grantee_type === 'team' ? t('settings.account.sharing.team') : t('settings.account.sharing.coach')}
      {' · '}
      {name}
    </Text>
  );
}

/** Formulaire de création d'un partage : destinataire, scopes, expiration. */
function GrantCreateForm({ onCreated }: { onCreated: () => void }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [granteeType, setGranteeType] = useState<'coach' | 'team'>('coach');
  const [coachId, setCoachId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [scopes, setScopes] = useState<string[]>([]);
  const [expiresAt, setExpiresAt] = useState('');

  const coachesQuery = useQuery({
    queryKey: queryKeys.coaches,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/coaches/', {
        params: { query: { page_size: 50 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data as Schemas['PaginatedCoachProfileList']).results;
    },
  });

  const teamsQuery = useQuery({
    queryKey: queryKeys.teams,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/teams/', {
        params: { query: { page_size: 50 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data as Schemas['PaginatedTeamList']).results;
    },
  });

  const create = useMutation({
    mutationFn: (athleteId: string) =>
      createGrant({
        athlete: athleteId,
        grantee_type: granteeType,
        grantee_id: granteeType === 'coach' ? coachId : teamId,
        scopes,
        expires_at: expiresAt === '' ? null : expiresAt,
      }),
    onSuccess: onCreated,
  });

  // Le partage porte sur « mon » athlète : on le résout ici.
  const myAthleteQuery = useQuery({
    queryKey: queryKeys.athletes,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/');
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Schemas['AthleteProfile'][];
    },
  });
  const user = useSessionStore((s) => s.user);
  const myAthlete = myAthleteQuery.data?.find((a) => a.email === user?.email);

  const toggleScope = (scope: string) => {
    setScopes((current) =>
      current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope],
    );
  };

  const canSubmit =
    scopes.length > 0 &&
    (granteeType === 'coach' ? coachId !== '' : teamId !== '') &&
    myAthlete != null;

  return (
    <Card>
      <Text style={[styles.label, { color: colors.mutedForeground }]}>
        {t('settings.account.sharing.granteeType')}
      </Text>
      <SegmentedControl<'coach' | 'team'>
        value={granteeType}
        onChange={setGranteeType}
        options={[
          { value: 'coach', label: t('settings.account.sharing.coach') },
          { value: 'team', label: t('settings.account.sharing.team') },
        ]}
      />
      <Text style={[styles.label, { color: colors.mutedForeground }]}>
        {granteeType === 'coach'
          ? t('settings.account.sharing.selectCoach')
          : t('settings.account.sharing.selectTeam')}
      </Text>
      <SelectableList
        items={
          granteeType === 'coach'
            ? (coachesQuery.data ?? []).map((c) => ({
                id: c.id,
                label: c.organization_name?.trim() || c.id.slice(0, 8),
              }))
            : (teamsQuery.data ?? []).map((team) => ({ id: team.id, label: team.name }))
        }
        selectedId={granteeType === 'coach' ? coachId : teamId}
        onSelect={(id) => (granteeType === 'coach' ? setCoachId(id) : setTeamId(id))}
      />
      <Text style={[styles.label, { color: colors.mutedForeground }]}>
        {t('settings.account.sharing.scopesLabel')}
      </Text>
      <View style={styles.scopes}>
        {ACCESS_SCOPES.map((scope) => {
          const selected = scopes.includes(scope);
          const key = scopeLabelKey(scope);
          return (
            <Pressable
              key={scope}
              onPress={() => toggleScope(scope)}
              style={[
                styles.scopeChip,
                {
                  borderColor: selected ? colors.volt : colors.border,
                  backgroundColor: selected ? colors.muted : 'transparent',
                },
              ]}
            >
              <Text
                style={[
                  styles.scopeText,
                  { color: selected ? colors.voltForeground : colors.mutedForeground },
                ]}
              >
                {key ? t(key) : scope}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <TextField
        label={t('settings.account.sharing.expiresAtLabel')}
        value={expiresAt}
        onChangeText={setExpiresAt}
        placeholder="YYYY-MM-DD"
        autoCapitalize="none"
      />
      {create.isError ? (
        <Text style={[styles.error, { color: colors.destructive }]}>
          {t(`errors.${errorKeyFromApiError(create.error)}`)}
        </Text>
      ) : null}
      <Button
        title={t('settings.account.sharing.createGrant')}
        loading={create.isPending}
        disabled={!canSubmit}
        fullWidth
        onPress={() => {
          if (!myAthlete) return;
          create.mutate(myAthlete.id);
        }}
      />
    </Card>
  );
}

/** Liste compacte sélectionnable (coach ou équipe). */
function SelectableList({
  items,
  selectedId,
  onSelect,
}: {
  items: { id: string; label: string }[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const { colors } = useTheme();
  if (items.length === 0) {
    return (
      <Text style={[styles.emptyPick, { color: colors.mutedForeground }]}>—</Text>
    );
  }
  return (
    <View style={styles.pickList}>
      {items.map((item) => {
        const selected = item.id === selectedId;
        return (
          <Pressable
            key={item.id}
            onPress={() => onSelect(item.id)}
            style={[
              styles.pickItem,
              {
                borderColor: selected ? colors.volt : colors.border,
                backgroundColor: selected ? colors.muted : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                styles.pickLabel,
                { color: selected ? colors.voltForeground : colors.foreground },
              ]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  body: {
    paddingHorizontal: spacing.lg,
  },
  list: {
    paddingBottom: spacing.xxxl,
  },
  notice: {
    ...typography.footnote,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  athlete: {
    ...typography.callout,
    fontWeight: '600',
    flex: 1,
  },
  recipient: {
    ...typography.footnote,
    marginTop: 2,
  },
  scopes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  scopeChip: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  scopeText: {
    ...typography.caption,
  },
  expiry: {
    ...typography.caption,
    marginTop: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  label: {
    ...typography.footnote,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  pickList: {
    gap: spacing.xs,
  },
  pickItem: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  pickLabel: {
    ...typography.callout,
  },
  emptyPick: {
    ...typography.footnote,
    paddingVertical: spacing.sm,
  },
  error: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
});