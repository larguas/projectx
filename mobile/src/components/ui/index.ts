/**
 * Bibliothèque de composants UI — design system « Apple × fitness ».
 * Règle : les écrans n'utilisent QUE ces composants + les tokens du thème.
 */
export { Button, type ButtonProps, type ButtonVariant, type ButtonSize } from './Button';
export { Card, SectionTitle, type CardProps } from './Card';
export { TextField, type TextFieldProps } from './TextField';
export { Screen, ScreenHeader, type ScreenProps } from './Screen';
export { LoadingState, EmptyState, ErrorState } from './States';
export { Badge, type BadgeProps, type BadgeTone } from './Badge';
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from './SegmentedControl';
export { MetricPills, type MetricPillsProps, type MetricPillOption } from './MetricPills';
export { ChoiceChips, type ChoiceChipsProps, type ChoiceChipOption } from './ChoiceChips';
export { SettingsGroup, type SettingsGroupProps, type SettingsItem } from './SettingsList';
export { SwipeableRow, type SwipeAction, type SwipeableRowProps } from './SwipeableRow';