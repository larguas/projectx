/**
 * F09 (mobile) — comparaison de deux placements (versions courantes d'un
 * sportif).
 *
 * Portage mobile de `CompareView` du frontend : le niveau de comparabilité et
 * ses raisons viennent du backend (`GET /setups/compare/`) — affichés tels
 * quels, jamais recalculés (règle F14). Un setup absent ou illisible renvoie
 * `unknown` : affiché en l'état (l'existence n'est jamais révélée).
 *
 * Adaptation mobile : sélecteurs en puces défilantes (au lieu des `<Select>`
 * frontend) et sélection locale (pas de synchronisation d'URL — pas de
 * partage de lien côté mobile).
 */

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { queryKeys } from '@/api/queryKeys';
import { CaveatList } from '@/components/CaveatList';
import { Badge, Card, ChoiceChips, ErrorState } from '@/components/ui';
import { KNOWN_LEVELS, type ComparabilityLevel } from '@/features/comparison/comparability';
import { levelTone } from '@/features/progress/mapping';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

import { compareSetups, type SensorSetup } from './setupApi';

interface SetupsCompareViewProps {
  /** Versions courantes du sportif consulté (options des deux sélecteurs). */
  setups: SensorSetup[];
}

export function SetupsCompareView({ setups }: SetupsCompareViewProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const [idA, setIdA] = useState<string | null>(null);
  const [idB, setIdB] = useState<string | null>(null);

  const bothSelected = idA !== null && idB !== null && idA !== idB;

  const comparisonQuery = useQuery({
    queryKey: queryKeys.setupsCompare(idA ?? '', idB ?? ''),
    enabled: bothSelected,
    queryFn: () => compareSetups(idA as string, idB as string),
    retry: false,
  });

  const optionLabel = (setup: SensorSetup) =>
    `${setup.name} — ${t('settings.setups.detail.version', { version: setup.version })}`;

  // Niveau backend : toute valeur hors contrat retombe sur `unknown`
  // (défensif — aucune conclusion chiffrée n'est affichée de toute façon).
  const rawLevel = comparisonQuery.data?.level ?? 'unknown';
  const level: ComparabilityLevel = KNOWN_LEVELS.has(rawLevel)
    ? (rawLevel as ComparabilityLevel)
    : 'unknown';

  return (
    <Card>
      <Text style={[styles.hint, { color: colors.mutedForeground }]}>
        {t('settings.setups.compareHint')}
      </Text>

      <View style={styles.selectBlock}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
          {t('settings.setups.compareSetupA')}
        </Text>
        <ChoiceChips
          options={setups.map((setup) => ({ value: setup.id, label: optionLabel(setup) }))}
          value={idA}
          onChange={setIdA}
          ariaLabel={t('settings.setups.compareSetupA')}
        />
      </View>

      <View style={styles.selectBlock}>
        <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
          {t('settings.setups.compareSetupB')}
        </Text>
        <ChoiceChips
          options={setups.map((setup) => ({ value: setup.id, label: optionLabel(setup) }))}
          value={idB}
          onChange={setIdB}
          ariaLabel={t('settings.setups.compareSetupB')}
        />
      </View>

      {!bothSelected ? (
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t('settings.setups.compareSelectBoth')}
        </Text>
      ) : comparisonQuery.isError ? (
        <ErrorState
          message={t('errors.generic')}
          onRetry={() => void comparisonQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : comparisonQuery.isPending || !comparisonQuery.data ? (
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t('common.loading')}
        </Text>
      ) : (
        <View style={styles.result}>
          <View style={styles.resultRow}>
            <Badge
              label={t(`settings.comparisons.levels.${level}`)}
              tone={levelTone(level)}
            />
            <Text style={[styles.resultLabel, { color: colors.mutedForeground }]}>
              {t('settings.setups.compareResultLabel')}
            </Text>
          </View>
          {(comparisonQuery.data.reasons ?? []).length > 0 ? (
            <CaveatList items={comparisonQuery.data.reasons ?? []} />
          ) : null}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  hint: {
    ...typography.footnote,
    marginBottom: spacing.md,
  },
  selectBlock: {
    marginBottom: spacing.md,
  },
  fieldLabel: {
    ...typography.footnote,
    marginBottom: spacing.xs,
  },
  result: {
    gap: spacing.md,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  resultLabel: {
    ...typography.caption,
  },
});
