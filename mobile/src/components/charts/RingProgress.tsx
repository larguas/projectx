import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Circle, G, Svg } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';

/**
 * Anneau de progression (miroir de `RingProgress`/`ActivityRing` du frontend) :
 * piste neutre + arc de progression (strokeDasharray), contenu central
 * optionnel (valeur, icône…).
 */

export interface RingProgressProps {
  /** Fraction 0..1 (bornée côté affichage). */
  fraction: number;
  /** Taille totale (px). */
  size?: number;
  /** Épaisseur de l'arc (px). */
  strokeWidth?: number;
  /** Couleur de l'arc (défaut : 2e teinte de la palette). */
  color?: string;
  /** Contenu central (valeur, icône…). */
  children?: React.ReactNode;
  style?: ViewStyle;
}

export function RingProgress({
  fraction,
  size = 56,
  strokeWidth = 5,
  color: colorProp,
  children,
  style,
}: RingProgressProps) {
  const { colors, scheme } = useTheme();
  const color =
    colorProp ?? ((scheme === 'dark' ? chartPalette.dark : chartPalette.light)[1] ?? colors.volt);

  const clamped = Math.max(0, Math.min(1, fraction));
  const center = size / 2;
  const radius = center - strokeWidth / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <View style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        {/* Piste */}
        <Circle
          cx={center}
          cy={center}
          r={radius}
          stroke={withAlpha(colors.mutedForeground, 0.25)}
          strokeWidth={strokeWidth}
          fill="none"
        />
        {/* Progression (rotation -90° pour démarrer en haut) */}
        <G rotation={-90} origin={`${center}, ${center}`}>
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${circumference}`}
            strokeDashoffset={circumference * (1 - clamped)}
          />
        </G>
      </Svg>
      {children ? <View style={styles.center}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});