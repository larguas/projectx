import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import { deleteAccount } from '@/features/privacy/privacyApi';
import { useAuth } from '@/auth/useAuth';
import { Screen, ScreenHeader, Card, Button, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Mot de confirmation attendu par le backend (constante `ACCOUNT_DELETION_CONFIRMATION`). */
const CONFIRMATION_PHRASE = 'SUPPRIMER';

/**
 * Écran « Supprimer mon compte » (F20) : action irréversible. Mot de passe +
 * mot de confirmation (« SUPPRIMER ») exigés par le backend ; après
 * suppression, la session locale est effacée et l'utilisateur est redirigé
 * vers la connexion (garde `RequireAuth`).
 */
export default function DeleteAccountScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { signOut } = useAuth();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirmation?: string }>({});

  const deleteMutation = useMutation({
    mutationFn: () => deleteAccount(password, confirmation),
    onSuccess: () => {
      // Compte supprimé : purge locale (refresh token + store + cache).
      // L'appel serveur de logout échoue silencieusement (compte inexistant).
      void signOut();
      queryClient.clear();
    },
  });

  const passwordTooShort = password.length > 0 && password.length < 8;
  const confirmationMatches = confirmation === CONFIRMATION_PHRASE;

  const onDelete = () => {
    Alert.alert(
      t('settings.privacy.delete.dialogTitle'),
      t('settings.privacy.delete.dialogMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('settings.privacy.delete.confirmButton'),
          style: 'destructive',
          onPress: () => {
            const errors: { password?: string; confirmation?: string } = {};
            if (password.length < 8) errors.password = t('settings.privacy.delete.errors.password');
            if (!confirmationMatches) {
              errors.confirmation = t('settings.privacy.delete.errors.confirmation');
            }
            setFieldErrors(errors);
            if (Object.keys(errors).length === 0) {
              deleteMutation.mutate();
            }
          },
        },
      ],
    );
  };

  const generalError = deleteMutation.isError
    ? deleteMutation.error instanceof ApiError && deleteMutation.error.status === 400
      ? deleteMutation.error.code === 'invalid_confirmation'
        ? t('settings.privacy.delete.errors.confirmation')
        : deleteMutation.error.code === 'invalid_password'
          ? t('settings.privacy.delete.errors.password')
          : t('settings.privacy.delete.errors.server')
      : t('settings.privacy.delete.errors.server')
    : null;

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.privacyDelete')}
        subtitle={t('settings.privacy.delete.subtitle')}
      />

      <Card>
        <View style={styles.warningRow}>
          <Ionicons name="alert-circle" size={20} color={colors.destructive} />
          <Text style={[styles.warningText, { color: colors.foreground }]}>
            {t('settings.privacy.delete.warning')}
          </Text>
        </View>

        <TextField
          label={t('settings.privacy.delete.passwordLabel')}
          value={password}
          onChangeText={setPassword}
          secure
          autoCapitalize="none"
          error={fieldErrors.password}
        />
        <TextField
          label={t('settings.privacy.delete.confirmationLabel')}
          value={confirmation}
          onChangeText={setConfirmation}
          placeholder={CONFIRMATION_PHRASE}
          autoCapitalize="characters"
          autoCorrect={false}
          error={fieldErrors.confirmation}
        />
        {generalError ? (
          <Text style={[styles.error, { color: colors.destructive }]}>{generalError}</Text>
        ) : null}
        <Button
          title={t('settings.privacy.delete.deleteButton')}
          variant="destructive"
          loading={deleteMutation.isPending}
          disabled={passwordTooShort || !confirmationMatches}
          fullWidth
          size="lg"
          onPress={onDelete}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  warningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  warningText: {
    ...typography.footnote,
    flex: 1,
  },
  error: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
});