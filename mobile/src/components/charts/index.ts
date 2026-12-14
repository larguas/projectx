/**
 * Primitives de graphiques — fait main en react-native-svg / Views
 * (décision : zéro dépendance de graphisme, contrôle design total).
 * Miroirs mobiles des visuals du frontend (`statVisuals.tsx`, Recharts).
 */
export { AreaChart, type AreaChartProps, type AreaChartPoint } from './AreaChart';
export { BarChart, type BarChartProps, type BarChartBar } from './BarChart';
export {
  Heatmap,
  toHeatmapWeeks,
  levelOf,
  type HeatmapProps,
  type HeatmapDay,
  type HeatmapWeek,
} from './Heatmap';
export { RingProgress, type RingProgressProps } from './RingProgress';
export { Sparkline, type SparklineProps } from './Sparkline';
export { HBars, type HBarsProps, type HBarRow } from './HBars';
export { MirrorBars, type MirrorBarsProps, type MirrorBarRow } from './MirrorBars';