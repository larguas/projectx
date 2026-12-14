import { useMemo } from 'react';
import { View } from 'react-native';
import { Defs, LinearGradient, Path, Stop, Svg } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette } from '@/theme/tokens';

/**
 * Mini sparkline (miroir de `MiniSparkline`/`StatCard.sparkline` du frontend) :
 * ligne fine sans axes pour les tuiles de statistiques. ViewBox fixe
 * « 0 0 100 32 » étiré sur la largeur (trait non déformé via
 * vectorEffect="non-scaling-stroke").
 */

export interface SparklineProps {
  values: readonly number[];
  height?: number;
  accent?: string;
  /** Remplissage sous la courbe (dégradé vers le bas). */
  fill?: boolean;
}

export function Sparkline({ values, height = 32, accent: accentProp, fill = false }: SparklineProps) {
  const { scheme } = useTheme();
  const accent = accentProp ?? (scheme === 'dark' ? chartPalette.dark : chartPalette.light)[0];
  const gradientId = useMemo(() => `spark-${Math.random().toString(36).slice(2, 9)}`, []);

  const { line, area } = useMemo(() => {
    if (values.length === 0) return { line: '', area: '' };
    const max = Math.max(...values);
    const min = Math.min(...values, 0);
    const span = max - min || 1;
    const coords = values.map((v, i) => {
      const x = values.length === 1 ? 50 : (i / (values.length - 1)) * 100;
      const y = 30 - ((v - min) / span) * 28;
      return { x, y };
    });
    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(2)} ${c.y.toFixed(2)}`)
      .join(' ');
    const last = coords[coords.length - 1];
    const first = coords[0];
    const areaPath =
      coords.length > 1 && last && first
        ? `${linePath} L${last.x.toFixed(2)} 32 L${first.x.toFixed(2)} 32 Z`
        : '';
    return { line: linePath, area: areaPath };
  }, [values]);

  if (!line) return <View style={{ height }} />;

  return (
    <Svg
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      width="100%"
      height={height}
      accessibilityElementsHidden
    >
      {fill && area ? (
        <>
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={accent} stopOpacity={0.3} />
              <Stop offset="1" stopColor={accent} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={area} fill={`url(#${gradientId})`} />
        </>
      ) : null}
      <Path
        d={line}
        stroke={accent}
        strokeWidth={1.5}
        fill="none"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  );
}