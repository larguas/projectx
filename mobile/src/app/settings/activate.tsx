import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Screen, ScreenHeader, Card, Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type DeviceClientInfo = components['schemas']['DeviceClientInfo'];

/** Phase de l'écran : saisie, succès ou refus. */
type Phase = 'form' | 'success' | 'denied';

/** Majuscules automatiques et suppression des espaces (format lisible XXXX-XXXX). */
function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/\s+/g, '');
}

/**
 * Écran « Activer un module » (F06) : approbation du flux « device code ». Le
 * module PC (ou une autre app) affiche un code ; l'utilisateur connecté le
 * saisit ici, voit l'identité du client puis autorise ou refuse.
 */
export default function ActivateScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<Phase>('form');

  // Identité du client avant approbation (jamais bloquante).
  const infoQuery = useDeviceClientInfo(code);
  const clientInfo = infoQuery.data;

  const approve = useMutation({
    mutationFn: (decision: boolean) =>
      api
        .POST('/api/v1/auth/device/approve/', {
          body: { user_code: code, approve: decision },
        })
        .then(({ error, response }) => {
          if (error) throw toApiError(response.status, error);
        }),
    onSuccess: (_data, decision) => {
      setPhase(decision ? 'success' : 'denied');
    },
  });

  const reset = () => {
    setCode('');
    setPhase('form');
    approve.reset();
  };

  // --- Phase de résultat -------------------------------------------------------
  if (phase !== 'form') {
    const success = phase === 'success';
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.activate')} />
        <View style={styles.result}>
          <Ionicons
            name={success ? 'checkmark-circle' : 'close-circle'}
            size={48}
            color={success ? colors.success : colors.mutedForeground}
          />
          <Text style={[styles.resultTitle, { color: colors.foreground }]}>
            {success
              ? t('settings.activate.successTitle')
              : t('settings.activate.deniedTitle')}
          </Text>
          <Text style={[styles.resultMessage, { color: colors.mutedForeground }]}>
            {success
              ? t('settings.activate.successMessage')
              : t('settings.activate.deniedMessage')}
          </Text>
          <Button
            title={t('settings.activate.another')}
            variant="secondary"
            fullWidth
            onPress={reset}
            style={styles.resultButton}
          />
        </View>
      </Screen>
    );
  }

  // --- Phase de saisie ---------------------------------------------------------
  const errorKey = approve.isError ? errorKeyFromApiError(approve.error) : null;
  const errorMessage =
    errorKey === 'rateLimited'
      ? t('settings.activate.errors.rateLimited')
      : errorKey === 'conflict'
        ? t('settings.activate.errors.conflict')
        : errorKey
          ? t(`errors.${errorKey}`)
          : null;

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.activate')}
        subtitle={t('settings.activate.subtitle')}
      />
      <Card>
        <TextField
          label={t('settings.activate.codeLabel')}
          value={code}
          onChangeText={(value) => {
            setCode(normalizeCode(value));
            approve.reset();
          }}
          placeholder="XXXX-XXXX"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="done"
        />
        {clientInfo ? (
          <View style={styles.clientRow}>
            <Ionicons name="laptop-outline" size={18} color={colors.volt} />
            <View style={styles.clientInfo}>
              <Text style={[styles.clientName, { color: colors.foreground }]}>
                {t('settings.activate.clientKnown', { name: clientInfo.client_name })}
              </Text>
              <Text style={[styles.clientMeta, { color: colors.mutedForeground }]}>
                {t('settings.activate.clientMeta', {
                  type:
                    clientInfo.client_type === 'pc_agent'
                      ? t('settings.activate.clientTypePcAgent')
                      : t('settings.activate.clientTypeMobile'),
                  version: clientInfo.client_version,
                })}
              </Text>
            </View>
          </View>
        ) : (
          <Text style={[styles.clientUnknown, { color: colors.mutedForeground }]}>
            {t('settings.activate.clientUnknown')}
          </Text>
        )}
        {errorMessage ? (
          <Text style={[styles.error, { color: colors.destructive }]}>{errorMessage}</Text>
        ) : null}
        <View style={styles.actions}>
          <Button
            title={t('settings.activate.deny')}
            variant="ghost"
            loading={approve.isPending}
            disabled={code.length === 0}
            onPress={() => approve.mutate(false)}
            style={styles.action}
          />
          <Button
            title={t('settings.activate.approve')}
            loading={approve.isPending}
            disabled={code.length === 0}
            onPress={() => approve.mutate(true)}
            style={styles.action}
          />
        </View>
      </Card>
    </Screen>
  );
}

/**
 * Identité du client demandée en tâche de fond (dès que le code atteint 8
 * caractères) : jamais bloquante, toute erreur garde le message générique.
 */
function useDeviceClientInfo(code: string) {
  return useQuery({
    queryKey: ['device-client-info', code],
    enabled: code.length >= 8,
    retry: false,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/auth/device/{user_code}/', {
        params: { path: { user_code: code } },
      });
      if (error) throw toApiError(response.status, error);
      return data as DeviceClientInfo;
    },
  });
}

const styles = StyleSheet.create({
  result: {
    alignItems: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  resultTitle: {
    ...typography.heading,
    fontWeight: '700',
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  resultMessage: {
    ...typography.footnote,
    textAlign: 'center',
  },
  resultButton: {
    marginTop: spacing.md,
  },
  clientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  clientInfo: {
    flex: 1,
  },
  clientName: {
    ...typography.callout,
    fontWeight: '600',
  },
  clientMeta: {
    ...typography.footnote,
    marginTop: 2,
  },
  clientUnknown: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  action: {
    flex: 1,
  },
});