/**
 * Carte « Schéma anatomique » du tableau de bord (portage mobile de la carte
 * corps du frontend) : BodyMap plein écran, sélection de zone par la légende,
 * réserves du bloc `muscles` affichées sous le schéma.
 */

import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Card, SectionTitle } from '@/components/ui';
import { BodyMap } from '@/components/BodyMap';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type AthleteSummaryMuscle = components['schemas']['AthleteSummaryMuscle'];
type AthleteSummaryMuscleGroup = components['schemas']['AthleteSummaryMuscleGroup'];

interface BodyMapCardProps {
  groups: readonly AthleteSummaryMuscleGroup[];
  muscles: readonly AthleteSummaryMuscle[];
  /** Code du groupe ciblé (synchronisé avec la carte Tendance). */
  zone: string | null;
  onZoneSelect: (code: string | null) => void;
  /** Réserves du bloc `muscles` (codes backend déjà traduits). */
  caveats: readonly string[];
}

export function BodyMapCard({ groups, muscles, zone, onZoneSelect, caveats }: BodyMapCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  return (
    <Card>
      <SectionTitle>{t('dashboard.bodyMap.title')}</SectionTitle>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        {t('dashboard.bodyMap.subtitle')}
      </Text>

      <BodyMap
        groups={groups}
        muscles={muscles}
        activeGroupCode={zone}
        onZoneSelect={onZoneSelect}
        height={320}
      />

      {caveats.length > 0 ? (
        <View style={styles.caveats}>
          {caveats.map((caveat, index) => (
            <Text key={index} style={[styles.caveatText, { color: colors.mutedForeground }]}>
              {caveat}
            </Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  subtitle: {
    ...typography.footnote,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  caveats: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  caveatText: {
    ...typography.caption,
    fontSize: 11,
  },
});