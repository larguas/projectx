import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';

import {
  BODY_BACK_MUSCLES,
  BODY_FRONT_MUSCLES,
  BODY_BACK_OUTLINE,
  BODY_FRONT_OUTLINE,
  BODY_VIEWBOX,
} from './bodyGeometry';
import { slugsForGroup, type BodyMapView } from './muscleMapping';

/**
 * Mini body map « muscles travaillés » (miroir de `ExerciseBodyMap.tsx` du
 * frontend) : les deux silhouettes Face + Dos côte à côte, zones ciblées en
 * accent. Utilisé dans le détail d'exercice pour visualiser les muscles
 * sollicités (rôle principal/secondaire confondus — le backend fournit les
 * groupes, le mapping vit dans `muscleMapping`).
 */

export interface ExerciseBodyMapProps {
  /** Codes de groupes musculaires (backend) à mettre en évidence. */
  groupCodes: readonly string[];
  /** Hauteur de chaque silhouette (largeur = hauteur / 2). */
  height?: number;
}

const VIEWS: BodyMapView[] = ['front', 'back'];

export function ExerciseBodyMap({ groupCodes, height = 150 }: ExerciseBodyMapProps) {
  const { colors, scheme } = useTheme();

  const accent = (scheme === 'dark' ? chartPalette.dark : chartPalette.light)[0];
  const defaultFill = withAlpha(colors.mutedForeground, 0.12);
  const width = height / 2;

  // Slugs ciblés par vue (union des groupes de l'exercice).
  const highlighted = new Map<BodyMapView, Set<string>>();
  for (const view of VIEWS) {
    const slugs = new Set<string>();
    for (const code of groupCodes) {
      for (const slug of slugsForGroup(code, view)) slugs.add(slug);
    }
    highlighted.set(view, slugs);
  }

  return (
    <View style={styles.row} accessibilityElementsHidden>
      {VIEWS.map((view) => {
        const assets = view === 'front' ? BODY_FRONT_MUSCLES : BODY_BACK_MUSCLES;
        const outline = view === 'front' ? BODY_FRONT_OUTLINE : BODY_BACK_OUTLINE;
        const slugs = highlighted.get(view) ?? new Set<string>();
        return (
          <Svg key={view} viewBox={BODY_VIEWBOX[view]} width={width} height={height}>
            <Path
              d={outline}
              stroke={colors.border}
              strokeWidth={2}
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
            {assets.map((asset) => {
              const fill = slugs.has(asset.slug) ? accent : defaultFill;
              return (
                <Fragment key={asset.slug}>
                  {asset.common.map((d, i) => (
                    <Path key={`${asset.slug}-c-${i}`} d={d} fill={fill} />
                  ))}
                  {asset.left.map((d, i) => (
                    <Path key={`${asset.slug}-l-${i}`} d={d} fill={fill} />
                  ))}
                  {asset.right.map((d, i) => (
                    <Path key={`${asset.slug}-r-${i}`} d={d} fill={fill} />
                  ))}
                </Fragment>
              );
            })}
          </Svg>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
  },
});