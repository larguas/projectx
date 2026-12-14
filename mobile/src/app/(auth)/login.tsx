import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Link } from 'expo-router';
import { useState } from 'react';
import { z } from 'zod';

import { login } from '@/auth/authApi';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/** Schéma de validation du formulaire de connexion. */
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

type LoginValues = z.infer<typeof loginSchema>;

/**
 * Écran de connexion (F05). E-mail + mot de passe, validation zod, erreur
 * mappée depuis le format d'erreur unique du backend.
 */
export default function LoginScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await login(values.email, values.password);
      // Le SessionGate redirige automatiquement vers les onglets.
    } catch (error) {
      // Trace la vraie erreur dans le log Metro (dev) — sans ça, un échec
      // réseau/API est invisible côté serveur.
      if (__DEV__) console.error('[auth] échec de connexion :', error);
      setServerError(t(`errors.${errorKeyFromApiError(error)}`));
    }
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
          <View style={styles.header}>
            <Text style={[styles.logo, { color: colors.foreground }]}>EMG</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>
              {t('auth.login.title')}
            </Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
              {t('auth.login.subtitle')}
            </Text>
          </View>

          {serverError ? (
            <View style={[styles.errorBox, { borderColor: colors.destructive }]}>
              <Text style={[styles.errorText, { color: colors.destructive }]}>{serverError}</Text>
            </View>
          ) : null}

          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                label={t('auth.login.email')}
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

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextField
                label={t('auth.login.password')}
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="••••••••"
                secure
                autoComplete="current-password"
                returnKeyType="go"
                onSubmitEditing={() => void onSubmit()}
              />
            )}
          />

          {/* Lien sans `asChild` : le Slot d'expo-router refuse les styles
              en tableau sur l'enfant (expo/expo#31352). Link rend son propre
              <Text> sur le natif, le style s'applique directement. */}
          <Link href="/(auth)/forgot-password" style={[styles.forgot, { color: colors.link }]}>
            {t('auth.login.forgotPassword')}
          </Link>

          <Button
            title={t('auth.login.submit')}
            onPress={() => void onSubmit()}
            loading={isSubmitting}
            fullWidth
            size="lg"
          />

          <View style={styles.footer}>
            <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
              {t('auth.login.noAccount')}
            </Text>
            <Link href="/(auth)/register" style={[styles.footerLink, { color: colors.link }]}>
              {t('auth.login.register')}
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  header: {
    marginBottom: spacing.xxl,
  },
  logo: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: spacing.xl,
    color: '#a3e635',
  },
  title: {
    ...typography.title,
  },
  subtitle: {
    ...typography.body,
    marginTop: spacing.xs,
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  errorText: {
    ...typography.footnote,
  },
  forgot: {
    ...typography.footnote,
    fontWeight: '600',
    alignSelf: 'flex-end',
    marginBottom: spacing.xl,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: spacing.xl,
    gap: spacing.xs,
  },
  footerText: {
    ...typography.footnote,
  },
  footerLink: {
    ...typography.footnote,
    fontWeight: '600',
  },
});