/**
 * F24 — Carte « Dernières mensurations » (portage mobile du `LatestBodyCard`
 * frontend) : le corps avec la DERNIÈRE valeur par point ET par côté, en
 * LECTURE SEULE — l'état actuel des mesures, d'un coup d'œil.
 *
 * Les valeurs viennent de la synthèse de progression
 * (`GET …/body-measurements/progress/`, `latest_cm` calculé CÔTÉ SERVEUR) :
 * le mobile affiche, il ne recalcule rien.
 *
 * Écarts assumés par rapport au frontend :
 * - silhouette FIGÉE sur le sexe du profil (pas de sélecteur) ; seul le choix
 *   Face/Dos reste disponible (les points sont répartis entre les deux vues) ;
 * - les marqueurs sont des pastilles adaptatives (valeur > 2 caractères :
 *   la pastille s'élargit, jamais de troncature) et appellent un appui →
 *   alerte avec la valeur exacte ; le SVG (corps) reste décoratif
 *   (`accessibilityElementsHidden`), la liste sous le corps énonce tout.
 */

import { Fragment, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';
import { useTranslation } from 'react-i18next';

import type { components } from '@/api/schema';
import {
  BODY_MUSCLES,
  BODY_OUTLINES,
  BODY_VIEW_BOXES,
} from '@/components/BodyMap/bodyGeometry';
import { Card, SegmentedControl } from '@/components/ui';
import { withAlpha } from '@/lib/chart';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import {
  asSide,
  markerPosition,
  pointsForView,
  valueKey,
  type MeasurementGender,
  type MeasurementSide,
  type MeasurementView,
} from './measurementPoints';

type MeasurementSite = components['schemas']['MeasurementSite'];
type MeasurementProgress = components['schemas']['MeasurementProgress'];

/** Diamètre du marqueur lecture seule (un peu plus petit que la saisie). */
const MARKER_SIZE = 24;

export interface LatestMeasurementsCardProps {
  /** Synthèse de progression (dernière valeur par point/côté). */
  progress: MeasurementProgress | undefined;
  /** Catalogue backend (libellés + drapeau `bilateral`). */
  sites: readonly MeasurementSite[];
  /** Silhouette : sexe du profil sportif (figée). */
  gender: MeasurementGender;
}

/** Formate une valeur en cm (Intl selon la langue active — 1 décimale max). */
function formatCm(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);
}

export function LatestMeasurementsCard({ progress, sites, gender }: LatestMeasurementsCardProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [view, setView] = useState<MeasurementView>('front');
  const [frame, setFrame] = useState<{ width: number } | null>(null);

  const lang = i18n.language === 'en' ? 'en' : 'fr';
  const series = useMemo(() => progress?.sites ?? [], [progress]);
  const siteByCode = useMemo(() => new Map(sites.map((site) => [site.code, site])), [sites]);
  const box = BODY_VIEW_BOXES[gender][view];

  /** Dernière valeur par (point, côté) — clés `valueKey(code, side)`. */
  const valueByKey = useMemo(() => {
    const record = new Map<string, { value: number; side: string }>();
    for (const candidate of series) {
      record.set(valueKey(candidate.site_code, asSide(candidate.side)), {
        value: candidate.latest_cm,
        side: candidate.side,
      });
    }
    return record;
  }, [series]);

  /** Marqueurs de la vue courante : un par côté si bilatéral, sinon un seul. */
  const markers = useMemo(() => {
    const list: {
      code: string;
      side: MeasurementSide | '';
      leftPct: number;
      topPct: number;
      text: string;
      /** Libellé complet (point + côté) — affiché par l'alerte d'appui. */
      label: string;
      valueCm: number;
    }[] = [];
    for (const point of pointsForView(view)) {
      const site = siteByCode.get(point.code);
      const pointLabel =
        site === undefined ? point.code : lang === 'en' ? site.label_en : site.label_fr;
      const sides: readonly (MeasurementSide | '')[] =
        site?.bilateral === true ? ['left', 'right'] : [''];
      for (const side of sides) {
        const entry = valueByKey.get(valueKey(point.code, side));
        // Point sans donnée du tout : pas de marqueur (le corps reste propre).
        if (entry === undefined) continue;
        const pos = markerPosition(point.code, gender, side);
        if (pos === null) continue;
        const sideInline =
          side === 'left'
            ? ` · ${t('settings.measurements.sideLeft')}`
            : side === 'right'
              ? ` · ${t('settings.measurements.sideRight')}`
              : '';
        list.push({
          code: point.code,
          side,
          leftPct: pos.leftPct,
          topPct: pos.topPct,
          text: formatCm(entry.value, lang),
          label: `${pointLabel}${sideInline}`,
          valueCm: entry.value,
        });
      }
    }
    return list;
  }, [view, gender, siteByCode, valueByKey, lang, t]);

  /**
   * Appui (ou appui long) sur un marqueur : la valeur EXACTE en clair.
   * Les pastilles sont compactes ; au-delà de 2–3 caractères le doigt demande
   * le détail — miroir de la demande « clique ou mets le doigt, je vois le
   * chiffre ». La liste sous le corps reste la lecture de référence.
   */
  const showMarkerValue = (marker: { label: string; valueCm: number }) => {
    Alert.alert(
      marker.label,
      `${formatCm(marker.valueCm, lang)} ${t('common.units.centimeters')}`,
      [{ text: t('common.close'), style: 'cancel' }],
    );
  };

  const svgHeight = frame !== null && frame.width > 0 ? (frame.width * box.height) / box.width : 0;
  const muscleFill = withAlpha(colors.mutedForeground, 0.12);

  return (
    <Card>
      <Text style={[styles.title, { color: colors.foreground }]}>
        {t('settings.measurements.latest.title')}
      </Text>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        {t('settings.measurements.latest.description')}
      </Text>

      <View style={styles.viewGroup}>
        <Text style={[styles.viewLabel, { color: colors.mutedForeground }]}>
          {t('settings.measurements.canvas.viewLabel')}
        </Text>
        <SegmentedControl<MeasurementView>
          options={[
            { value: 'front', label: t('settings.measurements.canvas.front') },
            { value: 'back', label: t('settings.measurements.canvas.back') },
          ]}
          value={view}
          onChange={setView}
        />
      </View>

      <View
        style={styles.canvas}
        onLayout={(event) => setFrame({ width: event.nativeEvent.layout.width })}
      >
        <Svg
          width="100%"
          height={svgHeight > 0 ? svgHeight : undefined}
          viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
          accessibilityElementsHidden
        >
          <Path
            d={BODY_OUTLINES[gender][view]}
            stroke={colors.border}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            fill="none"
          />
          {BODY_MUSCLES[gender][view].map((asset) => (
            <Fragment key={`${asset.slug}-${view}-${gender}`}>
              {asset.common.map((d, i) => (
                <Path key={`${asset.slug}-c-${i}`} d={d} fill={muscleFill} />
              ))}
              {asset.left.map((d, i) => (
                <Path key={`${asset.slug}-l-${i}`} d={d} fill={muscleFill} />
              ))}
              {asset.right.map((d, i) => (
                <Path key={`${asset.slug}-r-${i}`} d={d} fill={muscleFill} />
              ))}
            </Fragment>
          ))}
        </Svg>

        {/* Marqueurs lecture seule : pastille volt (largeur adaptative — plus
            de troncature des valeurs > 2 caractères), appui → valeur exacte.
            Le centrage passe par translateX(-50 %) : la pastille mesure sa
            largeur réelle quelle que soit la longueur du texte. */}
        {frame !== null &&
          svgHeight > 0 &&
          markers.map((marker) => (
            <Pressable
              key={valueKey(marker.code, marker.side)}
              onPress={() => showMarkerValue(marker)}
              onLongPress={() => showMarkerValue(marker)}
              accessibilityRole="button"
              accessibilityLabel={`${marker.label} — ${formatCm(marker.valueCm, lang)} ${t('common.units.centimeters')}`}
              hitSlop={6}
              style={[
                styles.marker,
                {
                  left: (marker.leftPct / 100) * frame.width,
                  top: (marker.topPct / 100) * svgHeight - MARKER_SIZE / 2,
                  backgroundColor: colors.volt,
                  borderColor: colors.volt,
                },
              ]}
            >
              <Text style={[styles.markerValue, { color: colors.voltForeground }]}>
                {marker.text}
              </Text>
            </Pressable>
          ))}
      </View>

      {/* Liste des valeurs (le corps est décoratif : c'est ici qu'on lit). */}
      <View style={styles.legend}>
        {series.map((candidate) => {
          const site = siteByCode.get(candidate.site_code);
          const pointLabel =
            site === undefined
              ? candidate.site_code
              : lang === 'en'
                ? site.label_en
                : site.label_fr;
          const sideInline =
            candidate.side === 'left'
              ? ` · ${t('settings.measurements.sideLeft')}`
              : candidate.side === 'right'
                ? ` · ${t('settings.measurements.sideRight')}`
                : '';
          return (
            <View key={valueKey(candidate.site_code, asSide(candidate.side))} style={styles.legendRow}>
              <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>
                {`${pointLabel}${sideInline}`}
              </Text>
              <Text style={[styles.legendValue, { color: colors.foreground }]}>
                {`${formatCm(candidate.latest_cm, lang)} ${t('common.units.centimeters')}`}
              </Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: {
    ...typography.heading,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.footnote,
    marginBottom: spacing.md,
  },
  viewGroup: {
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  viewLabel: {
    ...typography.caption,
    textTransform: 'uppercase',
  },
  canvas: {
    alignItems: 'center',
  },
  marker: {
    position: 'absolute',
    // Largeur adaptative (pastille) : minWidth conserve le cercle pour les
    // valeurs courtes, le texte long élargit la pastille sans troncature.
    minWidth: MARKER_SIZE,
    height: MARKER_SIZE,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    // Centrage sur le point de mesure quelle que soit la largeur réelle.
    transform: [{ translateX: '-50%' }],
  },
  markerValue: {
    ...typography.caption,
    fontSize: 9,
    fontWeight: '700',
  },
  legend: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  legendLabel: {
    ...typography.footnote,
  },
  legendValue: {
    ...typography.footnote,
    fontWeight: '600',
  },
});