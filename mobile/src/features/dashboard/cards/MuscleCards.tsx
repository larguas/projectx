/**
 * Cartes musculaires du tableau de bord (portage mobile de
 * `MuscleActivityCard.tsx` et `BalanceCard.tsx` du frontend).
 *
 * Données : bloc `muscles` de la synthèse (fenêtre FIXE 30 jours, rms —
 * indépendant de la période/indicateur de la tendance). Tri par valeur
 * décroissant fourni par le backend ; `asymmetry_pct` calculé côté backend,
 * jamais recalculé ici — les seuils d'affichage (`balanceBands`) ne choisissent
 * que la teinte du badge.
 */

import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { Card, SectionTitle, Badge, EmptyState } from '@/components/ui';
import { HBars, MirrorBars, Sparkline, type HBarRow } from '@/components/charts';
import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, spacing, typography } from '@/theme/tokens';
import { BALANCE_BANDS, bandFor } from '@/lib/balanceBands';
import type { components } from '@/api/schema';

type AthleteSummaryMuscle = components['schemas']['AthleteSummaryMuscle'];
type AthleteSummaryMuscleGroup = components['schemas']['AthleteSummaryMuscleGroup'];

/**
 * Top N muscles pour la carte d'équilibre (portage de `topBalanceMuscles` du
 * frontend) : d'abord ceux avec asymétrie calculée, tri par asymétrie
 * décroissante ; à défaut, tri par valeur. Ordre conservé tel quel.
 */
export function topBalanceMuscles(
  muscles: readonly AthleteSummaryMuscle[],
  limit = 3,
): AthleteSummaryMuscle[] {
  const withAsymmetry = muscles.filter((muscle) => muscle.asymmetry_pct !== null);
  const pool = withAsymmetry.length > 0 ? withAsymmetry : muscles;
  return [...pool]
    .sort((a, b) => {
      if (a.asymmetry_pct !== null && b.asymmetry_pct !== null) {
        return b.asymmetry_pct - a.asymmetry_pct;
      }
      return b.value - a.value;
    })
    .slice(0, limit);
}

/** Carte « Groupes actifs » : barres horizontales + sparklines de tendance.
 *  Pressable (chevron en titre) : ouvre la Progression, courbes par séance. */
export function MuscleActivityCard({
  groups,
}: {
  groups: readonly AthleteSummaryMuscleGroup[];
}) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const palette = scheme === 'dark' ? chartPalette.dark : chartPalette.light;

  if (groups.length === 0) {
    return (
      <Card>
        <SectionTitle>{t('dashboard.muscleActivity.title')}</SectionTitle>
        <EmptyState
          title={t('dashboard.muscleActivity.emptyTitle')}
          description={t('dashboard.muscleActivity.emptyMessage')}
          icon={<Ionicons name="barbell-outline" size={36} color={colors.mutedForeground} />}
        />
      </Card>
    );
  }

  const rows: HBarRow[] = groups.slice(0, 5).map((group, index) => ({
    key: group.code,
    label: group.name,
    value: group.value,
    color: palette[index % (palette.length ?? 1)] ?? colors.volt,
  }));

  return (
    <Card onPress={() => router.push('/progress')}>
      <View style={styles.titleRow}>
        <SectionTitle style={styles.titleInline}>{t('dashboard.muscleActivity.title')}</SectionTitle>
        <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
      </View>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        {t('dashboard.muscleActivity.subtitle')}
      </Text>
      <HBars rows={rows} unit="µV" />
      {/* Tendance par groupe (sparkline) sous les barres. */}
      <View style={styles.trendList}>
        {groups.slice(0, 3).map((group) => {
          const values = group.trend.map((point) => point.value);
          if (values.length < 2) return null;
          return (
            <View key={group.code} style={styles.trendRow}>
              <Text
                style={[styles.trendName, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {group.name}
              </Text>
              <View style={styles.trendSpark}>
                <Sparkline values={values} height={22} />
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

/** Carte « Équilibre gauche / droite » : barres miroir + badge d'écart.
 *  Pressable (chevron en titre) : ouvre la Progression. */
export function BalanceCard({
  muscles,
}: {
  muscles: readonly AthleteSummaryMuscle[];
}) {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();
  const router = useRouter();
  const palette = scheme === 'dark' ? chartPalette.dark : chartPalette.light;

  if (muscles.length === 0) {
    return (
      <Card>
        <SectionTitle>{t('dashboard.balance.title')}</SectionTitle>
        <EmptyState
          title={t('dashboard.balance.emptyTitle')}
          description={t('dashboard.balance.emptyMessage')}
          icon={<Ionicons name="scale-outline" size={36} color={colors.mutedForeground} />}
        />
      </Card>
    );
  }

  return (
    <Card onPress={() => router.push('/progress')}>
      <View style={styles.titleRow}>
        <SectionTitle style={styles.titleInline}>{t('dashboard.balance.title')}</SectionTitle>
        <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
      </View>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        {t('dashboard.balance.description')}
      </Text>
      <MirrorBars
        rows={muscles.map((muscle) => ({
          key: muscle.code,
          name: muscle.name,
          groupName: muscle.group_name,
          left: muscle.sides.left,
          right: muscle.sides.right,
          asymmetryPct: muscle.asymmetry_pct,
        }))}
        renderAsymmetry={(row) => {
          if (row.asymmetryPct === null) {
            return (
              <Text style={[styles.asymmetryNone, { color: colors.mutedForeground }]}>—</Text>
            );
          }
          const band = bandFor(row.asymmetryPct);
          const label = t('dashboard.balance.asymmetry', {
            pct: row.asymmetryPct.toLocaleString(undefined, { maximumFractionDigits: 1 }),
          });
          return <Badge label={label} tone={BALANCE_BANDS[band].tone} />;
        }}
      />
      {/* Légende G/D (mêmes teintes que les barres de MirrorBars). */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: palette[0] ?? colors.volt }]} />
          <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>
            {t('dashboard.balance.left')}
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: palette[1] ?? colors.volt }]} />
          <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>
            {t('dashboard.balance.right')}
          </Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  /** Titre de carte dans une ligne (chevron d'affordance à droite). */
  titleInline: {
    marginBottom: 0,
  },
  subtitle: {
    ...typography.footnote,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  trendList: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  trendName: {
    ...typography.caption,
    fontSize: 11,
    width: 90,
  },
  trendSpark: {
    flex: 1,
  },
  asymmetryNone: {
    ...typography.caption,
    marginLeft: 'auto',
  },
  legendRow: {
    flexDirection: 'row',
    gap: spacing.lg,
    marginTop: spacing.lg,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendLabel: {
    ...typography.caption,
    fontSize: 11,
  },
});