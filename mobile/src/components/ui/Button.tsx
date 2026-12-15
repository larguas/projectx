import {
  ActivityIndicator,
  Pressable,
  Text,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { glow, glowLight, radius, shadows, spacing, typography } from '@/theme/tokens';

/**
 * Bouton principal — style Apple : pilule pleine, graisse 600, halo adapté au
 * thème sur le CTA « signature » (volt électrique + halo lime en sombre,
 * quasi-noir premium + ombre neutre en clair — le CTA porte `primary`, pas
 * `volt`). Variantes : primary, secondary (gris), ghost (texte seul),
 * destructive (rouge).
 */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'lg' | 'md' | 'sm';

export interface ButtonProps extends Omit<PressableProps, 'style'> {
  title: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  /** Nœud d'icône optionnel avant le texte. */
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  fullWidth?: boolean;
}

export function Button({
  title,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  style,
  fullWidth = false,
  ...props
}: ButtonProps) {
  const { colors, scheme } = useTheme();
  const isDisabled = disabled || loading;

  const containerStyle: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: variant === 'secondary' || variant === 'ghost' ? 1 : 0,
    borderColor: variant === 'secondary' ? colors.border : 'transparent',
    backgroundColor:
      variant === 'primary'
        ? colors.primary
        : variant === 'secondary'
          ? colors.card
          : variant === 'destructive'
            ? colors.destructive
            : 'transparent',
    opacity: isDisabled ? 0.5 : 1,
    ...(fullWidth ? { alignSelf: 'stretch' } : null),
    // Halo du CTA : lime électrique en sombre (énergie), ombre neutre douce
    // en clair (la pilule quasi-noir se suffit — un halo coloré ternirait le
    // fond clair).
    ...(variant === 'primary' && !isDisabled
      ? scheme === 'dark'
        ? glow
        : glowLight
      : null),
    ...(variant === 'secondary' ? shadows.soft : null),
  };

  const textSize =
    size === 'lg' ? typography.subheading : size === 'sm' ? typography.footnote : typography.callout;
  const paddingVertical = size === 'lg' ? spacing.lg : size === 'sm' ? spacing.sm : spacing.md;
  const paddingHorizontal = size === 'lg' ? spacing.xl : size === 'sm' ? spacing.lg : spacing.xl;

  const textColor =
    variant === 'primary'
      ? colors.primaryForeground
      : variant === 'destructive'
        ? colors.destructiveForeground
        : variant === 'secondary'
          ? colors.foreground
          : colors.link;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={({ pressed }) => [
        containerStyle,
        { paddingVertical, paddingHorizontal },
        pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
        style,
      ]}
      {...props}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={variant === 'primary' ? colors.primaryForeground : colors.foreground}
        />
      ) : (
        <>
          {icon}
          <Text
            style={[
              textSize,
              { color: textColor, fontWeight: '600', marginLeft: icon ? spacing.sm : 0 },
            ]}
          >
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
}