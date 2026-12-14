import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { queryKeys } from '@/api/queryKeys';
import { getConsents, acceptConsent } from '@/features/privacy/privacyApi';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  Badge,
  LoadingState,
  ErrorState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/** Clés i18n des libellés de document (repli sur le titre backend si inconnu). */
const DOCUMENT_TITLE_KEYS: Record<string, string> = {
  terms: 'settings.privacy.consents.documentTitles.terms',
  privacy: 'settings.privacy.consents.documentTitles.privacy',
};

/**
 * Écran « Consentements » (F20) : documents légaux requis (version courante)
 * et mes réponses. Un document requis non accepté affiche un bouton
 * « Accepter » ; les documents acceptés affichent la date d'acceptation.
 */
export default function ConsentsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.consents,
    queryFn: getConsents,
  });

  const accept = useMutation({
    mutationFn: (doc: { document: string; version: string }) =>
      acceptConsent(doc.document, doc.version),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.consents });
    },
  });

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.privacyConsents')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.privacyConsents')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const consents = query.data;
  const accepted = new Set((consents?.mine ?? []).map((c) => c.document));
  // Documents requis manquants = requis non encore acceptés.
  const missing = (consents?.required ?? []).filter((d) => !accepted.has(d.document));

  const documentTitle = (doc: string, fallback: string) => {
    const key = DOCUMENT_TITLE_KEYS[doc];
    return key ? t(key) : fallback;
  };

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.privacyConsents')}
        subtitle={t('settings.privacy.consents.subtitle')}
      />

      {missing.length > 0 ? (
        <>
          <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
            {t('settings.privacy.consents.requiredSection')}
          </Text>
          {missing.map((doc) => (
            <Card key={doc.document}>
              <View style={styles.row}>
                <View style={styles.info}>
                  <Text style={[styles.title, { color: colors.foreground }]}>
                    {documentTitle(doc.document, doc.title)}
                  </Text>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                    {t('settings.privacy.consents.version', { version: doc.version })}
                  </Text>
                </View>
                <Button
                  title={t('settings.privacy.consents.accept')}
                  size="sm"
                  loading={accept.isPending}
                  onPress={() => accept.mutate({ document: doc.document, version: doc.version })}
                />
              </View>
            </Card>
          ))}
        </>
      ) : null}

      <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
        {t('settings.privacy.consents.mineSection')}
      </Text>
      {(consents?.mine ?? []).length === 0 ? (
        <Card>
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
            {t('settings.privacy.consents.empty')}
          </Text>
        </Card>
      ) : (
        (consents?.mine ?? []).map((consent) => (
          <Card key={`${consent.document}-${consent.version}`}>
            <View style={styles.row}>
              <View style={styles.info}>
                <Text style={[styles.title, { color: colors.foreground }]}>
                  {documentTitle(consent.document, consent.document)}
                </Text>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                  {t('settings.privacy.consents.acceptedAt', {
                    date: new Date(consent.accepted_at).toLocaleDateString(undefined, {
                      dateStyle: 'long',
                    }),
                  })}
                </Text>
              </View>
              <Badge label={t('settings.privacy.consents.acceptedBadge')} tone="success" />
            </View>
          </Card>
        ))
      )}

      {accept.isError ? (
        <Text style={[styles.error, { color: colors.destructive }]}>
          {t(`errors.${errorKeyFromApiError(accept.error)}`)}
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionLabel: {
    ...typography.footnote,
    fontWeight: '600',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  info: {
    flex: 1,
  },
  title: {
    ...typography.callout,
    fontWeight: '600',
  },
  meta: {
    ...typography.footnote,
    marginTop: 2,
  },
  emptyText: {
    ...typography.footnote,
  },
  error: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
});