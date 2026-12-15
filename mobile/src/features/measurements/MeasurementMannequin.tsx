/**
 * Mannequin de mensurations — corps humain avec marqueurs des points de
 * mesure (portage mobile du `MeasurementCanvas` du frontend).
 *
 * Silhouette rendue en react-native-svg depuis `bodyGeometry` (même géométrie
 * `react-muscle-highlighter` que le BodyMap du tableau de bord), avec un calque
 * de marqueurs Pressable superposé (les paths SVG ne reçoivent pas les taps en
 * React Native).
 *
 * Interactions (miroir du frontend) :
 * - SegmentedControl Face/Dos et Homme/Femme (contrôlé par le parent) ;
 * - appui sur un marqueur → saisie du point ET DU CÔTÉ (la liste des champs
 *   reste le chemin d'accès complet) ;
 * - marqueur REMPLI (volt + valeur) si la valeur est saisie, atténué sinon.
 *
 * Points BILATÉRAUX (membres) : un marqueur PAR côté (le catalogue backend
 * porte le drapeau `bilateral`). Les points du tronc ont un marqueur unique.
 *
 * Placement : les pourcentages de `markerPosition` (coordonnées SVG brutes +
 * viewBox DU sexe — les deux silhouettes ne partagent pas le même viewBox)
 * sont convertis en pixels via la taille mesurée du conteneur. La silhouette
 * est décorative (`accessibilityElementsHidden`) ; chaque marqueur porte un
 * libellé d'accessibilité (point + côté + valeur éventuelle).
 */

import { Fragment, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';
import { useTranslation } from 'react-i18next';

import type { components } from '@/api/schema';
import {
  BODY_MUSCLES,
  BODY_OUTLINES,
  BODY_VIEW_BOXES,
} from '@/components/BodyMap/bodyGeometry';
import { SegmentedControl } from '@/components/ui';
import { withAlpha } from '@/lib/chart';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import {
  markerPosition,
  pointsForView,
  valueKey,
  type MeasurementGender,
  type MeasurementSide,
  type MeasurementView,
} from './measurementPoints';

type MeasurementSite = components['schemas']['MeasurementSite'];

/** Diamètre du marqueur (cible de tap ~28 px, valeur affichée dedans). */
const MARKER_SIZE = 28;

/** Définition d'un marqueur à rendre (position résolue en % du cadre). */
interface MarkerSpec {
  readonly code: string;
  readonly side: MeasurementSide | '';
  readonly leftPct: number;
  readonly topPct: number;
  /** Valeur saisie (brute), vide si absente. */
  readonly value: string;
  /** Libellé d'accessibilité complet. */
  readonly label: string;
}

export interface MeasurementMannequinProps {
  view: MeasurementView;
  onViewChange: (view: MeasurementView) => void;
  gender: MeasurementGender;
  onGenderChange: (gender: MeasurementGender) => void;
  /** Catalogue backend (drapeau `bilateral` + libellés des points). */
  sites: readonly MeasurementSite[];
  /** Valeurs de saisie en cours, clés `valueKey(code, side)`. */
  values: Record<string, string>;
  /** Appui sur un marqueur : saisie du point et du côté. */
  onMarkerPress: (code: string, side: MeasurementSide | '') => void;
}

/** Marqueurs rendus pour une vue : un par côté si bilatéral, sinon un seul. */
function sidesForSite(site: MeasurementSite | undefined): readonly (MeasurementSide | '')[] {
  return site?.bilateral === true ? ['left', 'right'] : [''];
}

export function MeasurementMannequin({
  view,
  onViewChange,
  gender,
  onGenderChange,
  sites,
  values,
  onMarkerPress,
}: MeasurementMannequinProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [frame, setFrame] = useState<{ width: number; height: number } | null>(null);

  const lang = i18n.language === 'en' ? 'en' : 'fr';
  const siteByCode = useMemo(() => new Map(sites.map((site) => [site.code, site])), [sites]);
  const box = BODY_VIEW_BOXES[gender][view];

  const markers = useMemo<MarkerSpec[]>(() => {
    const list: MarkerSpec[] = [];
    for (const point of pointsForView(view)) {
      const site = siteByCode.get(point.code);
      for (const side of sidesForSite(site)) {
        const pos = markerPosition(point.code, gender, side);
        if (pos === null) continue;
        const value = (values[valueKey(point.code, side)] ?? '').trim();
        const pointLabel =
          site === undefined
            ? point.code
            : lang === 'en'
              ? site.label_en
              : site.label_fr;
        const sideLabel =
          side === 'left'
            ? t('settings.measurements.sideLeft')
            : side === 'right'
              ? t('settings.measurements.sideRight')
              : '';
        const label =
          sideLabel === ''
            ? pointLabel
            : `${pointLabel} — ${sideLabel}${value === '' ? '' : `, ${value} cm`}`;
        list.push({
          code: point.code,
          side,
          leftPct: pos.leftPct,
          topPct: pos.topPct,
          value,
          label,
        });
      }
    }
    return list;
  }, [view, gender, siteByCode, values, lang, t]);

  // La silhouette garde le ratio du viewBox du sexe (largeur pilotée par le parent).
  const svgHeight =
    frame !== null && frame.width > 0 ? (frame.width * box.height) / box.width : 0;

  const muscleFill = withAlpha(colors.mutedForeground, 0.12);
  const outline = BODY_OUTLINES[gender][view];
  const muscles = BODY_MUSCLES[gender][view];

  const viewBox = `${box.x} ${box.y} ${box.width} ${box.height}`;

  return (
    <View style={styles.wrap}>
      <View style={styles.controlGroup}>
        <Text style={[styles.controlLabel, { color: colors.mutedForeground }]}>
          {t('settings.measurements.canvas.viewLabel')}
        </Text>
        <SegmentedControl<MeasurementView>
          options={[
            { value: 'front', label: t('settings.measurements.canvas.front') },
            { value: 'back', label: t('settings.measurements.canvas.back') },
          ]}
          value={view}
          onChange={onViewChange}
        />
      </View>
      <View style={styles.controlGroup}>
        <Text style={[styles.controlLabel, { color: colors.mutedForeground }]}>
          {t('settings.measurements.canvas.genderLabel')}
        </Text>
        <SegmentedControl<MeasurementGender>
          options={[
            { value: 'male', label: t('settings.measurements.canvas.male') },
            { value: 'female', label: t('settings.measurements.canvas.female') },
          ]}
          value={gender}
          onChange={onGenderChange}
        />
      </View>

      <View
        style={styles.canvas}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setFrame({ width, height });
        }}
        accessibilityElementsHidden
      >
        <Svg width="100%" height={svgHeight > 0 ? svgHeight : undefined} viewBox={viewBox}>
          <Path
            d={outline}
            stroke={colors.border}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            fill="none"
          />
          {muscles.map((asset) => (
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

        {/* Calque des marqueurs : les paths SVG ne portent pas les taps en RN. */}
        {frame !== null &&
          svgHeight > 0 &&
          markers.map((marker) => {
            const filled = marker.value !== '';
            return (
              <Pressable
                key={valueKey(marker.code, marker.side)}
                onPress={() => onMarkerPress(marker.code, marker.side)}
                accessibilityRole="button"
                accessibilityLabel={marker.label}
                hitSlop={6}
                style={[
                  styles.marker,
                  {
                    // Centrage translateX(-50 %) : la pastille adaptative
                    // (minWidth) reste centrée sur le point, quelle que soit
                    // la largeur du texte (plus de troncature > 2 caractères).
                    left: (marker.leftPct / 100) * frame.width,
                    top: (marker.topPct / 100) * svgHeight - MARKER_SIZE / 2,
                    backgroundColor: filled ? colors.volt : withAlpha(colors.mutedForeground, 0.18),
                    borderColor: filled ? colors.volt : withAlpha(colors.mutedForeground, 0.35),
                  },
                ]}
              >
                {filled ? (
                  <Text style={[styles.markerValue, { color: colors.voltForeground }]}>
                    {marker.value}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
      </View>

      <Text style={[styles.hint, { color: colors.mutedForeground }]}>
        {t('settings.measurements.canvas.hint')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.md,
  },
  controlGroup: {
    gap: spacing.xs,
  },
  controlLabel: {
    ...typography.caption,
    textTransform: 'uppercase',
  },
  canvas: {
    alignItems: 'center',
  },
  marker: {
    position: 'absolute',
    // Largeur adaptative (pastille) : le cercle minWidth conserve le rendu
    // pour les valeurs courtes ; « 100 » ou « 100.5 » élargissent sans être
    // tronqués. Centrage par translateX(-50 %) (style inline du marqueur).
    minWidth: MARKER_SIZE,
    height: MARKER_SIZE,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    transform: [{ translateX: '-50%' }],
  },
  markerValue: {
    ...typography.caption,
    fontSize: 10,
    fontWeight: '700',
  },
  hint: {
    ...typography.footnote,
    textAlign: 'center',
  },
});
