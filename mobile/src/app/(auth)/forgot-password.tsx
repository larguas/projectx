import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Link } from 'expo-router';
import { useState } from 'react';
import { z } from 'zod';

import { requestPasswordReset } from '@/auth/authApi';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

const forgotSchema = z.object({
  email: z.string().email(),
});

type ForgotValues = z.infer<typeof forgotSchema>;

/**
 * Écran « mot de passe oublié » : saisie de l'e-mail, envoi du lien de
 * réinitialisation. La réponse est identique que le compte existe ou non
 * (pas d'énumération de comptes).
 */
export default function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [sent, setSent] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await requestPasswordReset(values.email);
    } catch {
      // Réponse identique existe/ou non : on affiche quand même « envoyé ».
    }
    setSent(true);
  });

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
            {t('auth.forgotPassword.title')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {t('auth.forgotPassword.subtitle')}
          </Text>

          {sent ? (
            <View style={[styles.sentBox, { borderColor: colors.success }]}>
              <Text style={[styles.sentText, { color: colors.success }]}>
                {t('auth.forgotPassword.sent')}
              </Text>
            </View>
          ) : (
            <>
              <Controller
                control={control}
                name="email"
                render={({ field: { onChange, onBlur, value } }) => (
                  <TextField
                    label={t('auth.forgotPassword.email')}
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    placeholder="you@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    error={errors.email ? t('auth.login.invalidEmail') : null}
                  />
                )}
              />
              <Button
                title={t('auth.forgotPassword.submit')}
                onPress={() => void onSubmit()}
                loading={isSubmitting}
                fullWidth
                size="lg"
              />
            </>
          )}

          <Link href="/(auth)/login" asChild>
            <Text style={[styles.back, { color: colors.link }]}>
              {t('auth.forgotPassword.backToLogin')}
            </Text>
          </Link>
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
  title: { ...typography.title },
  subtitle: { ...typography.body, marginTop: spacing.xs, marginBottom: spacing.xl },
  sentBox: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  sentText: { ...typography.callout },
  back: {
    ...typography.footnote,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});