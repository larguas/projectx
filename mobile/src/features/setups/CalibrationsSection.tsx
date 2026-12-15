/**
 * F09 (mobile) — section « Calibrations » d'un sportif.
 *
 * Portage mobile de `CalibrationsSection` du frontend : liste paginée des
 * calibrations (filtres SERVEUR : version, type, état), état fourni par le
 * backend (`applicable`, `invalidated_at`), invalidation manuelle avec motif
 * (action irréversible). Les calibrations sont créées par le module PC —
 * l'application ne fait que les consulter et les invalider.
 *
 * Adaptation mobile : filtres en puces défilantes (au lieu des `<Select>`),
 * pas de gate `hasWrite` (le backend reste l'autorité : 403 → message dédié).
 */

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Badge, Button, Card, ChoiceChips, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { CalibrationInvalidateSheet } from './CalibrationInvalidateSheet';
import { listCalibrations, type Calibration, type CalibrationType } from './calibrationApi';
import type { SensorSetup } from './setupApi';

const ALL = '__all__';

interface CalibrationsSectionProps {
  /** Sportif consulté (athlète actif F07 ou propre profil). */
  athleteId: string;
  /** Versions courantes du sportif (options du filtre « version »). */
  setups: SensorSetup[];
}

/** Libellé d'un côté backend (`left`/`right`/`na`). */
function sideLabel(t: ReturnType<typeof useTranslation>['t'], side: string): string {
  if (side === 'left') return t('settings.setups.sideLeft');
  if (side === 'right') return t('settings.setups.sideRight');
  return t('settings.setups.sideNa');
}

export function CalibrationsSection({ athleteId, setups }: CalibrationsSectionProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();

  const [page, setPage] = useState(1);
  const [setupFilter, setSetupFilter] = useState(ALL);
  const [typeFilter, setTypeFilter] = useState(ALL);
  const [applicableFilter, setApplicableFilter] = useState(ALL);
  const [invalidationTarget, setInvalidationTarget] = useState<Calibration | null>(null);

  // Clés absentes = pas de filtre (ordre stable : la clé de cache en dépend).
  const filters: { setup?: string; type?: CalibrationType; applicable?: boolean } = {
    ...(setupFilter !== ALL ? { setup: setupFilter } : {}),
    ...(typeFilter !== ALL ? { type: typeFilter as CalibrationType } : {}),
    ...(applicableFilter !== ALL ? { applicable: applicableFilter === 'true' } : {}),
  };

  const query = useQuery({
    queryKey: queryKeys.calibrationList(athleteId, page, filters),
    queryFn: () => listCalibrations(athleteId, page, filters),
  });

  const resetPage = () => setPage(1);
  const calibrations = query.data?.results ?? [];

  const formatDate = (value: string | null) => {
    if (value === null) return '—';
    try {
      return new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(value));
    } catch {
      return value;
    }
  };

  return (
    <View>
      <Card style={styles.explainerCard}>
        <Text style={[styles.explainer, { color: colors.mutedForeground }]}>
          {t('settings.setups.calibrations.explainer')}
        </Text>
      </Card>

      <View style={styles.filters}>
        <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>
          {t('settings.setups.calibrations.filterSetup')}
        </Text>
        <ChoiceChips
          options={[
            { value: ALL, label: t('settings.setups.calibrations.filterAll') },
            ...setups.map((setup) => ({
              value: setup.id,
              label: `${setup.name} — ${t('settings.setups.detail.version', { version: setup.version })}`,
            })),
          ]}
          value={setupFilter}
          onChange={(value) => {
            setSetupFilter(value);
            resetPage();
          }}
          ariaLabel={t('settings.setups.calibrations.filterSetup')}
        />

        <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>
          {t('settings.setups.calibrations.filterType')}
        </Text>
        <ChoiceChips
          options={[
            { value: ALL, label: t('settings.setups.calibrations.filterAll') },
            { value: 'mvc', label: t('settings.setups.calibrationTypes.mvc') },
            {
              value: 'rest_baseline',
              label: t('settings.setups.calibrationTypes.rest_baseline'),
            },
          ]}
          value={typeFilter}
          onChange={(value) => {
            setTypeFilter(value);
            resetPage();
          }}
          ariaLabel={t('settings.setups.calibrations.filterType')}
        />

        <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>
          {t('settings.setups.calibrations.filterApplicable')}
        </Text>
        <ChoiceChips
          options={[
            { value: ALL, label: t('settings.setups.calibrations.filterAll') },
            { value: 'true', label: t('settings.setups.calibrations.applicable') },
            { value: 'false', label: t('settings.setups.calibrations.notApplicable') },
          ]}
          value={applicableFilter}
          onChange={(value) => {
            setApplicableFilter(value);
            resetPage();
          }}
          ariaLabel={t('settings.setups.calibrations.filterApplicable')}
        />
      </View>

      {query.isPending ? (
        <LoadingState message={t('common.loading')} />
      ) : query.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : calibrations.length === 0 ? (
        <EmptyState
          title={t('settings.setups.calibrations.emptyTitle')}
          description={t('settings.setups.calibrations.emptyMessage')}
          icon={<Ionicons name="flask-outline" size={40} color={colors.mutedForeground} />}
        />
      ) : (
        <View style={styles.list}>
          {calibrations.map((calibration) => (
            <CalibrationCard
              key={calibration.id}
              calibration={calibration}
              formatDate={formatDate}
              onInvalidate={() => setInvalidationTarget(calibration)}
            />
          ))}
          {/* Pagination « suivante » seule (miroir du frontend : `data.next`). */}
          {query.data?.next ? (
            <Button
              title={t('common.next')}
              variant="secondary"
              size="sm"
              onPress={() => setPage(page + 1)}
            />
          ) : null}
        </View>
      )}

      <CalibrationInvalidateSheet
        visible={invalidationTarget !== null}
        calibration={invalidationTarget}
        onClose={() => setInvalidationTarget(null)}
      />
    </View>
  );
}

interface CalibrationCardProps {
  calibration: Calibration;
  formatDate: (value: string | null) => string;
  onInvalidate: () => void;
}

/** Carte d'une calibration : muscle · côté · canal · version · type · validité · état. */
function CalibrationCard({ calibration, formatDate, onInvalidate }: CalibrationCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  return (
    <Card style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={[styles.muscle, { color: colors.foreground }]}>
          {calibration.setup_channel.muscle.name}
        </Text>
        <Badge label={sideLabel(t, calibration.setup_channel.side)} tone="neutral" />
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>
          {t('settings.setups.detail.channelNumber', {
            number: calibration.setup_channel.channel_id,
          })}
        </Text>
        <Badge
          label={t(`settings.setups.calibrationTypes.${calibration.type}`)}
          tone={calibration.type === 'mvc' ? 'volt' : 'info'}
        />
      </View>
      <Text style={[styles.meta, { color: colors.mutedForeground }]}>
        {`${calibration.setup.name} — `}
        {t('settings.setups.detail.version', { version: calibration.setup.version })}
      </Text>

      <Text style={[styles.meta, { color: colors.mutedForeground }]}>
        {t('settings.setups.calibrations.validFrom')} : {formatDate(calibration.valid_from)}
      </Text>
      <Text style={[styles.meta, { color: colors.mutedForeground }]}>
        {t('settings.setups.calibrations.validUntil')} : {formatDate(calibration.valid_until)}
      </Text>

      {/* État : le backend fait foi (`applicable` / `invalidated_at`). */}
      {calibration.applicable ? (
        <View style={styles.statusRow}>
          <Badge label={t('settings.setups.calibrations.applicable')} tone="success" />
          <Button
            title={t('settings.setups.calibrations.invalidate')}
            variant="ghost"
            size="sm"
            onPress={onInvalidate}
          />
        </View>
      ) : calibration.invalidated_at !== null ? (
        <View style={styles.statusRow}>
          <Badge label={t('settings.setups.calibrations.invalidationLabel')} tone="destructive" />
          {calibration.invalidation_reason !== '' ? (
            <Text style={[styles.meta, { color: colors.mutedForeground }]}>
              {t('settings.setups.calibrations.invalidationReason', {
                reason: calibration.invalidation_reason,
              })}
            </Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.statusRow}>
          <Badge label={t('settings.setups.calibrations.expired')} tone="neutral" />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  explainerCard: {
    marginBottom: spacing.md,
  },
  explainer: {
    ...typography.footnote,
  },
  filters: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  filterLabel: {
    ...typography.caption,
    marginTop: spacing.xs,
  },
  list: {
    gap: spacing.md,
  },
  card: {
    gap: spacing.xs,
    borderRadius: radius.lg,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  muscle: {
    ...typography.callout,
    fontWeight: '600',
  },
  meta: {
    ...typography.caption,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
    marginTop: spacing.xs,
  },
});