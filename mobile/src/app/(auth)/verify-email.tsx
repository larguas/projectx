import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';

import { verifyEmail } from '@/auth/authApi';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

type VerifyStatus = 'verifying' | 'success' | 'failed';

/**
 * Écran de vérification d'e-mail : consomme le jeton du lien profond reçu.
 * Effectue la vérification automatiquement au montage (une seule fois).
 */
export default function VerifyEmailScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ token?: string }>();
  const [status, setStatus] = useState<VerifyStatus>('verifying');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    (async () => {
      if (!params.token) {
        setStatus('failed');
        return;
      }
      try {
        await verifyEmail(params.token);
        setStatus('success');
      } catch {
        setStatus('failed');
      }
    })();
  }, [params.token]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={styles.center}>
        {status === 'verifying' ? (
          <>
            <ActivityIndicator size="large" color={colors.volt} />
            <Text style={[styles.message, { color: colors.mutedForeground }]}>
              {t('auth.verifyEmail.verifying')}
            </Text>
          </>
        ) : status === 'success' ? (
          <Text style={[styles.message, { color: colors.success }]}>
            {t('auth.verifyEmail.success')}
          </Text>
        ) : (
          <>
            <Text style={[styles.message, { color: colors.destructive }]}>
              {t('auth.verifyEmail.failed')}
            </Text>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.lg,
  },
  message: { ...typography.callout, textAlign: 'center' },
});