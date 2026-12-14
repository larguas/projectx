/**
 * Body map anatomique — portage mobile de la feature F13 du frontend.
 * Géométrie extraite de react-muscle-highlighter (MIT), rendu react-native-svg.
 */
export { BodyMap, type BodyMapProps, type BodyMapGroup } from './BodyMap';
export { ExerciseBodyMap, type ExerciseBodyMapProps } from './ExerciseBodyMap';
export {
  MUSCLE_GROUP_CODES,
  GROUP_SLUGS,
  slugsForGroup,
  groupForSlugInView,
  intensityIndex,
  measuredSides,
  buildBodyPartData,
  trendDirection,
  resolveMuscleFill,
  type BodyMapView,
  type BodyMapEntry,
  type MuscleGroupCode,
  type MuscleWithSides,
  type MeasuredSides,
  type PathSide,
} from './muscleMapping';