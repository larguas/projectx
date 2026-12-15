import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Badge } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { getPlacementGuide } from './placementGuideApi';
import { mediaUrl } from './setupApi';

/**
 * Guide de placement d'un muscle (F09) : titre, texte, référence et image
 * fournis par le backend (`GET /muscles/{id}/placement-guide/`). Un muscle sans
 * guide est un état vide attendu (404 — géré en service), jamais une erreur.
 *
 * Portage mobile compact de `frontend/src/features/setups/PlacementGuideCard.tsx`
 * (pas de mode « compact » : le mobile n'a qu'un seul usage, la fiche détail).
 */
export function PlacementGuideCard({
  muscleId,
  muscleName,
}: {
  muscleId: string;
  /** Nom du muscle (affiché dans l'en-tête). */
  muscleName?: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const query = useQuery({
    queryKey: queryKeys.placementGuide(muscleId),
    queryFn: () => getPlacementGuide(muscleId),
    // Pas de rejeu automatique : le 404 (aucun guide) est géré en service.
    retry: false,
  });

  if (query.isPending) {
    return (
      <View style={[styles.card, { borderColor: colors.border }]}>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t('common.loading')}
        </Text>
      </View>
    );
  }

  if (query.isError) {
    return (
      <View style={[styles.card, { borderColor: colors.border }]}>
        <Text style={[styles.errorText, { color: colors.destructive }]}>
          {t(`errors.${errorKeyFromApiError(query.error)}`)}
        </Text>
        <Pressable onPress={() => void query.refetch()} accessibilityRole="button">
          <Text style={[styles.retry, { color: colors.volt }]}>{t('common.retry')}</Text>
        </Pressable>
      </View>
    );
  }

  // 404 → `null` : état vide attendu (muscle sans guide), pas une erreur.
  const guide = query.data;

  return (
    <View style={[styles.card, { borderColor: colors.border }]}>
      <View style={styles.header}>
        <Ionicons name="book-outline" size={16} color={colors.mutedForeground} />
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t('settings.setups.detail.guide.title')}
        </Text>
        {muscleName ? <Badge label={muscleName} tone="neutral" /> : null}
      </View>

      {guide === null ? (
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t('settings.setups.detail.guide.none')}
        </Text>
      ) : (
        <>
          <Text style={[styles.guideTitle, { color: colors.foreground }]}>{guide.title}</Text>
          <Text style={[styles.instructions, { color: colors.mutedForeground }]}>
            {guide.instructions}
          </Text>
          <Text style={[styles.reference, { color: colors.mutedForeground }]}>
            {t('settings.setups.detail.guide.reference', { reference: guide.reference })}
          </Text>
          {mediaUrl(guide.image) ? (
            <Image
              source={{ uri: mediaUrl(guide.image) ?? undefined }}
              style={styles.image}
              resizeMode="contain"
              accessibilityLabel={t('settings.setups.detail.guide.imageLabel', {
                muscle: muscleName ?? '',
              })}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    ...typography.footnote,
    fontWeight: '600',
    flex: 1,
  },
  guideTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  instructions: {
    ...typography.footnote,
  },
  reference: {
    ...typography.caption,
    fontStyle: 'italic',
  },
  hint: {
    ...typography.footnote,
  },
  errorText: {
    ...typography.footnote,
  },
  retry: {
    ...typography.footnote,
    fontWeight: '600',
  },
  image: {
    width: '100%',
    height: 200,
    marginTop: spacing.sm,
  },
});