import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Link, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { z } from 'zod';

import { resetPassword } from '@/auth/authApi';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

const resetSchema = z
  .object({
    password: z.string().min(10),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'auth.register.passwordMismatch',
    path: ['confirmPassword'],
  });

type ResetValues = z.infer<typeof resetSchema>;

/**
 * Écran de réinitialisation du mot de passe. Les jetons `uid` et `token`
 * proviennent du lien profond reçu par e-mail (paramètres d'URL).
 */
export default function ResetPasswordScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ uid?: string; token?: string }>();
  const [done, setDone] = useState(false);
  const [invalid, setInvalid] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (!params.uid || !params.token) {
      setInvalid(true);
      return;
    }
    try {
      await resetPassword(params.uid, params.token, values.password);
      setDone(true);
    } catch {
      setInvalid(true);
    }
  });

  if (done) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: colors.background }]}>
        <View style={styles.center}>
          <Text style={[styles.successText, { color: colors.success }]}>
            {t('auth.resetPassword.success')}
          </Text>
          <Link href="/(auth)/login" asChild>
            <Text style={[styles.link, { color: colors.link }]}>{t('auth.forgotPassword.backToLogin')}</Text>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.title, { color: colors.foreground }]}>
            {t('auth.resetPassword.title')}
          </Text>

          {invalid ? (
            <View style={[styles.errorBox, { borderColor: colors.destructive }]}>
              <Text style={[styles.errorText, { color: colors.destructive }]}>
                {t('auth.resetPassword.invalidLink')}
              </Text>
            </View>
          ) : null}

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                label={t('auth.resetPassword.newPassword')}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="••••••••"
                secure
                autoComplete="new-password"
                error={errors.password ? t('auth.register.passwordHint') : null}
              />
            )}
          />

          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                label={t('auth.resetPassword.confirmPassword')}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="••••••••"
                secure
                autoComplete="new-password"
                returnKeyType="go"
                onSubmitEditing={() => void onSubmit()}
                error={errors.confirmPassword ? t('auth.register.passwordMismatch') : null}
              />
            )}
          />

          <Button
            title={t('auth.resetPassword.submit')}
            onPress={() => void onSubmit()}
            loading={isSubmitting}
            fullWidth
            size="lg"
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.lg,
  },
  title: { ...typography.title, marginBottom: spacing.xl },
  errorBox: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  errorText: { ...typography.footnote },
  successText: { ...typography.callout, textAlign: 'center' },
  link: { ...typography.footnote, fontWeight: '600' },
});