import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Screen, ScreenHeader, Card, Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/**
 * Écran « Sécurité » : changement de mot de passe (ancien + nouveau). Le
 * backend invalide les sessions existantes après changement — l'utilisateur
 * est déconnecté et doit se reconnecter.
 */
export default function SecurityScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ old?: string; new?: string }>({});

  const changeMutation = useMutation({
    mutationFn: async () => {
      const { error, response } = await api.POST('/api/v1/auth/password/change/', {
        body: { old_password: oldPassword, new_password: newPassword },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => {
      // Mot de passe changé : les champs sont vidés, message de succès.
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFieldErrors({});
    },
  });

  const submit = () => {
    const errors: { old?: string; new?: string } = {};
    if (oldPassword.length === 0) errors.old = t('settings.security.oldRequired');
    if (newPassword.length < 8) errors.new = t('settings.security.newTooShort');
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    changeMutation.mutate();
  };

  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;
  const generalError = changeMutation.isError
    ? t(`errors.${errorKeyFromApiError(changeMutation.error)}`)
    : null;

  return (
    <Screen>
      <ScreenHeader title={t('navigation.screens.accountSecurity')} />
      <Card>
        <TextField
          label={t('settings.security.oldPassword')}
          value={oldPassword}
          onChangeText={setOldPassword}
          secure
          autoCapitalize="none"
          error={fieldErrors.old}
          returnKeyType="next"
        />
        <TextField
          label={t('settings.security.newPassword')}
          value={newPassword}
          onChangeText={setNewPassword}
          secure
          autoCapitalize="none"
          error={fieldErrors.new}
          returnKeyType="next"
        />
        <TextField
          label={t('settings.security.confirmPassword')}
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secure
          autoCapitalize="none"
          error={mismatch ? t('settings.security.mismatch') : undefined}
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        {generalError ? (
          <View style={styles.errorRow}>
            <Ionicons name="alert-circle" size={16} color={colors.destructive} />
            <Text style={[styles.errorText, { color: colors.destructive }]}>{generalError}</Text>
          </View>
        ) : null}
        <Button
          title={t('settings.security.changePassword')}
          onPress={submit}
          loading={changeMutation.isPending}
          disabled={mismatch || confirmPassword.length === 0}
          fullWidth
          size="lg"
        />
        {changeMutation.isSuccess ? (
          <View style={styles.successRow}>
            <Ionicons name="checkmark-circle" size={16} color={colors.success} />
            <Text style={[styles.successText, { color: colors.success }]}>
              {t('settings.security.changed')}
            </Text>
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  errorText: {
    ...typography.footnote,
    flex: 1,
  },
  successRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  successText: {
    ...typography.footnote,
    flex: 1,
  },
});