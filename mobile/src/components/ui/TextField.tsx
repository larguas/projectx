import { useState, type Ref } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Champ de texte — style Apple : fond discret, focus animé, label flottant
 * simplifié (label au-dessus), icône d'œil pour les mots de passe.
 */

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  error?: string | null;
  /** Masque la saisie (mot de passe) avec bascule d'visibilité. */
  secure?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Ref du champ TextInput (focus programme — ex. marqueur du mannequin). */
  inputRef?: Ref<TextInputInstance>;
}

export function TextField({
  label,
  error,
  secure = false,
  style,
  inputRef,
  onFocus,
  onBlur,
  ...props
}: TextFieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(secure);

  const borderColor = error ? colors.destructive : focused ? colors.ring : colors.input;

  return (
    <View style={[styles.container, style]}>
      {label ? (
        <Text style={[styles.label, { color: colors.mutedForeground }]}>{label}</Text>
      ) : null}
      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: colors.card,
            borderColor,
            borderRadius: radius.sm,
          },
        ]}
      >
        <TextInput
          ref={inputRef}
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.ring}
          style={[styles.input, { color: colors.foreground }]}
          secureTextEntry={hidden}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...props}
        />
        {secure ? (
          <Text
            accessibilityRole="button"
            onPress={() => setHidden((h) => !h)}
            style={[styles.toggle, { color: colors.link }]}
          >
            {hidden ? '● ● ●' : 'abc'}
          </Text>
        ) : null}
      </View>
      {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.lg,
  },
  label: {
    ...typography.footnote,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
  },
  input: {
    flex: 1,
    ...typography.body,
    paddingVertical: spacing.md,
  },
  toggle: {
    ...typography.footnote,
    fontWeight: '600',
    paddingLeft: spacing.sm,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.xs,
  },
});