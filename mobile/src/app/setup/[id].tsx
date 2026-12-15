import { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Button, Screen, ScreenHeader, Badge, ErrorState, LoadingState } from '@/components/ui';
import { PlacementGuideCard } from '@/features/setups/PlacementGuideCard';
import { SetupChannelsSheet } from '@/features/setups/SetupChannelsSheet';
import { SetupDeleteSheet } from '@/features/setups/SetupDeleteSheet';
import { SetupEditSheet } from '@/features/setups/SetupEditSheet';
import { SetupNewVersionSheet } from '@/features/setups/SetupNewVersionSheet';
import {
  getSetup,
  getSetupLineage,
  mediaUrl,
  type SetupChannel,
} from '@/features/setups/setupApi';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Détail d'un placement de capteurs (F09) : identité + badges (version, niveau,
 * figé), notes, bandeau « figé » quand le placement est utilisé par une séance,
 * canaux numérotés (muscle, côté, capteur, détails, photo), historique des
 * versions (chaîne `parent` remontée côté client) et guides de placement par
 * muscle distinct.
 *
 * Actions d'écriture : édition / canaux uniquement si `setup.editable` (gel
 * backend cohérent) ; « nouvelle version » toujours proposée (fonctionne aussi
 * sur un setup figé) ; suppression si version courante éditable. Le mobile
 * n'a pas de notion `hasWrite` : les 403/409 restent gérés proprement par
 * les feuilles (`setupErrorMessage`) — le backend reste l'autorité.
 *
 * Le niveau de détail et l'état « figé » viennent du backend ; rien n'est
 * recalculé côté mobile.
 */
export default function SetupDetailScreen() {
  const { t, i18n } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();

  const [editVisible, setEditVisible] = useState(false);
  const [channelsVisible, setChannelsVisible] = useState(false);
  const [newVersionVisible, setNewVersionVisible] = useState(false);
  const [deleteVisible, setDeleteVisible] = useState(false);

  const query = useQuery({
    queryKey: queryKeys.setup(id),
    enabled: !!id,
    queryFn: () => getSetup(id),
  });

  // Lignée (de la plus ancienne à la plus récente) : chaîne `parent` remontée
  // côté client (plafond 50, miroir frontend). Pas de rejeu inutile tant que le
  // détail principal n'est pas chargé.
  const lineageQuery = useQuery({
    queryKey: queryKeys.setupLineage(id),
    enabled: !!id && query.isSuccess,
    queryFn: () => getSetupLineage(id),
  });

  // Muscles distincts des canaux (pour les guides de placement), dans l'ordre
  // de déclaration.
  const distinctMuscles = useMemo(() => {
    const seen = new Map<string, string>();
    for (const channel of query.data?.channels ?? []) {
      if (!seen.has(channel.muscle.id)) seen.set(channel.muscle.id, channel.muscle.name);
    }
    return [...seen.entries()];
  }, [query.data]);

  const formatDate = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(value));

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.setups')}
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
          title={t('navigation.screens.setups')}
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

  const setup = query.data;

  // Gating des actions : `editable` (gel backend cohérent) pour l'édition et
  // les canaux ; suppression réservée aux versions courantes editables (le
  // backend refuse aussi calibrations et versions enfants — 409 gérés).
  const editable = setup.editable;
  const canDelete = editable && setup.is_current;

  return (
    <Screen>
      <ScreenHeader
        title={setup.name}
        onBack={() => router.back()}
        backLabel={t('common.back')}
      />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Identité + badges (version, niveau, figé). */}
        <View style={styles.badges}>
          <Badge
            label={t('settings.setups.detail.version', { version: setup.version })}
            tone="neutral"
          />
          <Badge
            label={
              setup.detail_level === 'detailed'
                ? t('settings.setups.levelDetailed')
                : t('settings.setups.levelSimple')
            }
            tone={setup.detail_level === 'detailed' ? 'info' : 'neutral'}
          />
          {setup.is_used ? <Badge label={t('settings.setups.frozen')} tone="warning" /> : null}
          {setup.is_current ? <Badge label={t('settings.setups.current')} tone="volt" /> : null}
        </View>

        <Text style={[styles.created, { color: colors.mutedForeground }]}>
          {t('settings.setups.detail.createdOn', { date: formatDate(setup.created_at) })}
        </Text>

        {setup.notes !== '' ? (
          <View style={[styles.notes, { backgroundColor: colors.muted }]}>
            <Text style={[styles.notesText, { color: colors.mutedForeground }]}>{setup.notes}</Text>
          </View>
        ) : null}

        {/* Bandeau « figé » : le backend gèle tout placement utilisé (409). */}
        {setup.is_used ? (
          <View
            accessibilityRole="status"
            style={[styles.frozenBanner, { backgroundColor: colors.muted, borderColor: colors.border }]}
          >
            <Ionicons name="lock-closed" size={16} color={colors.mutedForeground} />
            <Text style={[styles.frozenText, { color: colors.mutedForeground }]}>
              {t('settings.setups.detail.frozenBanner')}
            </Text>
          </View>
        ) : null}

        {/* Actions d'écriture (gating ci-dessus ; le backend reste l'autorité). */}
        <View style={styles.actions}>
          {editable ? (
            <Button
              title={t('settings.setups.edit')}
              variant="secondary"
              size="sm"
              onPress={() => setEditVisible(true)}
            />
          ) : null}
          {editable ? (
            <Button
              title={t('settings.setups.channelsAction')}
              variant="secondary"
              size="sm"
              onPress={() => setChannelsVisible(true)}
            />
          ) : null}
          {/* Fonctionne aussi sur un setup figé : seule voie de modification. */}
          <Button
            title={t('settings.setups.newVersionAction')}
            size="sm"
            onPress={() => setNewVersionVisible(true)}
          />
          {canDelete ? (
            <Button
              title={t('settings.setups.deleteAction')}
              variant="destructive"
              size="sm"
              onPress={() => setDeleteVisible(true)}
            />
          ) : null}
        </View>

        {/* Canaux. */}
        <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
          {t('settings.setups.detail.channelsHeading')}
        </Text>
        {setup.channels.length === 0 ? (
          <Text style={[styles.emptyChannels, { color: colors.mutedForeground }]}>
            {t('settings.setups.noChannels')}
          </Text>
        ) : (
          setup.channels.map((channel, index) => (
            <ChannelCard key={channel.id} channel={channel} index={index} />
          ))
        )}

        {/* Historique des versions : tap → cette version devient le détail
            affiché (replace : pas d'empilement de doublons dans la stack). */}
        <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
          {t('settings.setups.detail.lineageTitle')}
        </Text>
        {lineageQuery.isPending ? (
          <Text style={[styles.emptyChannels, { color: colors.mutedForeground }]}>
            {t('common.loading')}
          </Text>
        ) : lineageQuery.data && lineageQuery.data.length > 0 ? (
          lineageQuery.data.map((version) => (
            <Pressable
              key={version.id}
              onPress={() => router.replace(`/setup/${version.id}`)}
              accessibilityRole="button"
              style={[
                styles.lineageRow,
                {
                  borderColor: colors.border,
                  backgroundColor: version.id === setup.id ? colors.muted : 'transparent',
                },
              ]}
            >
              <Text style={[styles.lineageVersion, { color: colors.foreground }]}>
                {t('settings.setups.detail.version', { version: version.version })}
              </Text>
              {version.is_current ? (
                <Badge label={t('settings.setups.detail.currentVersion')} tone="neutral" />
              ) : null}
              {version.is_used ? (
                <Ionicons name="lock-closed" size={13} color={colors.mutedForeground} />
              ) : null}
              <Text style={[styles.lineageDate, { color: colors.mutedForeground }]}>
                {formatDate(version.created_at)}
              </Text>
            </Pressable>
          ))
        ) : (
          <Text style={[styles.emptyChannels, { color: colors.mutedForeground }]}>
            {t('settings.setups.detail.noLineage')}
          </Text>
        )}

        {/* Guides de placement : un par muscle distinct des canaux. */}
        {distinctMuscles.length > 0 ? (
          <>
            <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
              {t('settings.setups.detail.guidesTitle')}
            </Text>
            {distinctMuscles.map(([muscleId, muscleName]) => (
              <PlacementGuideCard key={muscleId} muscleId={muscleId} muscleName={muscleName} />
            ))}
          </>
        ) : null}
      </ScrollView>

      {/* Feuilles d'écriture (invalidations gérées dans chaque feuille). */}
      <SetupEditSheet
        visible={editVisible}
        setup={setup}
        onClose={() => setEditVisible(false)}
      />
      <SetupChannelsSheet
        visible={channelsVisible}
        setup={setup}
        onClose={() => setChannelsVisible(false)}
      />
      <SetupNewVersionSheet
        visible={newVersionVisible}
        setup={setup}
        onClose={() => setNewVersionVisible(false)}
        onCreated={(newSetupId) => {
          setNewVersionVisible(false);
          // La nouvelle version remplace l'affichage (replace : pas de doublon
          // dans la stack, miroir de la navigation de lignée).
          router.replace(`/setup/${newSetupId}`);
        }}
      />
      <SetupDeleteSheet
        visible={deleteVisible}
        setup={setup}
        onClose={() => setDeleteVisible(false)}
        onDeleted={() => {
          setDeleteVisible(false);
          router.back();
        }}
      />
    </Screen>
  );
}

/** Carte d'un canal : numéro, muscle, côté, capteur, détails, photo. */
function ChannelCard({ channel, index }: { channel: SetupChannel; index: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const sideLabel =
    channel.side === 'left'
      ? t('settings.setups.sideLeft')
      : channel.side === 'right'
        ? t('settings.setups.sideRight')
        : t('settings.setups.sideNa');

  const photoUrl = mediaUrl(channel.photo);

  return (
    <View style={[styles.channelCard, { borderColor: colors.border }]}>
      <View style={styles.channelHeader}>
        <View style={[styles.channelNumber, { backgroundColor: colors.muted }]}>
          <Text style={[styles.channelNumberText, { color: colors.foreground }]}>{index + 1}</Text>
        </View>
        <Text style={[styles.muscleName, { color: colors.foreground }]} numberOfLines={1}>
          {channel.muscle.name}
        </Text>
        <Badge label={sideLabel} tone="neutral" />
      </View>

      <Text style={[styles.channelMeta, { color: colors.mutedForeground }]}>
        {t('settings.setups.detail.channelNumber', { number: channel.channel_id })}
        {' · '}
        {channel.device ? channel.device.name : t('settings.setups.detail.noDevice')}
      </Text>

      {(channel.position_note !== '' ||
        channel.inter_electrode_distance_mm !== null ||
        channel.skin_prep_done !== null) ? (
        <View style={styles.channelDetails}>
          {channel.position_note !== '' ? (
            <Text style={[styles.detail, { color: colors.mutedForeground }]}>
              {t('settings.setups.detail.positionNote')} : {channel.position_note}
            </Text>
          ) : null}
          {channel.inter_electrode_distance_mm !== null ? (
            <Text style={[styles.detail, { color: colors.mutedForeground }]}>
              {t('settings.setups.detail.distance')} :{' '}
              {t('settings.setups.detail.distanceValue', {
                value: channel.inter_electrode_distance_mm,
              })}
            </Text>
          ) : null}
          {channel.skin_prep_done !== null ? (
            <Text style={[styles.detail, { color: colors.mutedForeground }]}>
              {t('settings.setups.detail.skinPrep')} :{' '}
              {channel.skin_prep_done ? t('common.yes') : t('common.no')}
            </Text>
          ) : null}
        </View>
      ) : null}

      {photoUrl ? (
        <Image
          source={{ uri: photoUrl }}
          style={styles.photo}
          resizeMode="contain"
          accessibilityLabel={t('settings.setups.detail.photoLabel', {
            muscle: channel.muscle.name,
          })}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  created: {
    ...typography.caption,
  },
  notes: {
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  notesText: {
    ...typography.footnote,
  },
  frozenBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  frozenText: {
    ...typography.footnote,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.footnote,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: spacing.sm,
  },
  emptyChannels: {
    ...typography.footnote,
  },
  channelCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  channelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  channelNumber: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  channelNumberText: {
    ...typography.caption,
    fontWeight: '700',
  },
  muscleName: {
    ...typography.callout,
    fontWeight: '600',
    flex: 1,
  },
  channelMeta: {
    ...typography.caption,
  },
  channelDetails: {
    gap: 2,
  },
  detail: {
    ...typography.caption,
  },
  photo: {
    width: '100%',
    height: 160,
    marginTop: spacing.sm,
  },
  lineageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  lineageVersion: {
    ...typography.footnote,
    fontWeight: '600',
  },
  lineageDate: {
    ...typography.caption,
    marginLeft: 'auto',
  },
});