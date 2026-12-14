import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { queryKeys } from '@/api/queryKeys';
import {
  listPlans,
  getSubscriptionMe,
  startCheckout,
  cancelSubscription,
  resumeSubscription,
  formatCents,
  localizedField,
  planFeatures,
  type BillingPeriod,
  type PlanRead,
} from '@/features/billing/billingApi';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  Badge,
  SegmentedControl,
  LoadingState,
  ErrorState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/**
 * Écran « Abonnement » : abonnement courant (statut, quotas), annulation /
 * reprise, et vitrine des offres avec checkout vers le navigateur système.
 * Aucune donnée de paiement ne transite par l'app.
 */
export default function BillingScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [billing, setBilling] = useState<BillingPeriod>('monthly');

  const lang = i18n.resolvedLanguage ?? 'fr';

  const subscriptionQuery = useQuery({
    queryKey: queryKeys.subscription,
    queryFn: getSubscriptionMe,
  });

  const plansQuery = useQuery({
    queryKey: queryKeys.plans,
    queryFn: listPlans,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['subscriptions'] });
  };

  const checkout = useMutation({
    mutationFn: (slug: string) => startCheckout(slug, billing),
    onSuccess: invalidate,
  });

  const cancel = useMutation({
    mutationFn: cancelSubscription,
    onSuccess: invalidate,
  });

  const resume = useMutation({
    mutationFn: resumeSubscription,
    onSuccess: invalidate,
  });

  if (subscriptionQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountBilling')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (subscriptionQuery.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.accountBilling')} />
        <ErrorState
          message={t('settings.account.billing.loadError')}
          onRetry={() => void subscriptionQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const me = subscriptionQuery.data;
  const subscription = me?.subscription ?? null;
  const planName = localizedField(me?.plan?.name, lang);
  const isSubscribed = me?.is_subscribed ?? false;
  // Un abonnement « en cours d'annulation » reste actif jusqu'à la fin de période.
  const cancelling =
    subscription != null && subscription.effective_status !== 'active' && isSubscribed;

  const notConfigured =
    checkout.isError &&
    checkout.error != null &&
    typeof checkout.error === 'object' &&
    'code' in checkout.error &&
    (checkout.error as { code?: string }).code === 'billing_not_configured';

  return (
    <Screen>
      <ScreenHeader title={t('navigation.screens.accountBilling')} />

      {/* Abonnement courant + quotas. */}
      <Card>
        <View style={styles.currentRow}>
          <Text style={[styles.planName, { color: colors.foreground }]}>{planName}</Text>
          <Badge
            label={t(
              isSubscribed
                ? cancelling
                  ? 'settings.account.billing.statusCancelling'
                  : 'settings.account.billing.statusActive'
                : 'settings.account.billing.statusFree',
            )}
            tone={isSubscribed ? (cancelling ? 'warning' : 'success') : 'neutral'}
          />
        </View>
        {subscription?.current_period_end ? (
          <Text style={[styles.period, { color: colors.mutedForeground }]}>
            {t('settings.account.billing.renewsAt', {
              date: new Date(subscription.current_period_end).toLocaleDateString(undefined, {
                dateStyle: 'medium',
              }),
            })}
          </Text>
        ) : null}

        {/* Quotas d'usage. */}
        <View style={styles.quotas}>
          <QuotaRow
            label={t('settings.account.billing.quotas.athletes')}
            used={me?.quotas.athletes.used}
            limit={me?.quotas.athletes.limit}
          />
          <QuotaRow
            label={t('settings.account.billing.quotas.sessions')}
            used={me?.quotas.sessions_this_month.used}
            limit={me?.quotas.sessions_this_month.limit}
          />
          <QuotaRow
            label={t('settings.account.billing.quotas.storage')}
            used={me?.quotas.storage_mb.used}
            limit={me?.quotas.storage_mb.limit}
            unit="Mo"
          />
        </View>

        {isSubscribed ? (
          cancelling ? (
            <Button
              title={t('settings.account.billing.resume')}
              variant="secondary"
              loading={resume.isPending}
              fullWidth
              onPress={() => resume.mutate()}
            />
          ) : (
            <Button
              title={t('settings.account.billing.cancel')}
              variant="ghost"
              loading={cancel.isPending}
              fullWidth
              onPress={() => cancel.mutate()}
            />
          )
        ) : null}
      </Card>

      {/* Vitrine des offres. */}
      <SegmentedControl<BillingPeriod>
        value={billing}
        onChange={setBilling}
        options={[
          { value: 'monthly', label: t('settings.account.billing.monthly') },
          { value: 'annual', label: t('settings.account.billing.annual') },
        ]}
        style={styles.periodToggle}
      />

      {plansQuery.isPending ? (
        <LoadingState message={t('common.loading')} />
      ) : plansQuery.isError ? (
        <ErrorState
          message={t('settings.account.billing.loadError')}
          onRetry={() => void plansQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : (
        (plansQuery.data ?? []).map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            lang={lang}
            billing={billing}
            isCurrent={me?.plan?.slug === plan.slug}
            busy={checkout.isPending && checkout.variables === plan.slug}
            notConfigured={notConfigured}
            onSubscribe={() => checkout.mutate(plan.slug)}
          />
        ))
      )}
    </Screen>
  );
}

/** Ligne de quota : « utilisé / limite » (limite `null` = illimité). */
function QuotaRow({
  label,
  used,
  limit,
  unit,
}: {
  label: string;
  used: number | undefined;
  limit: number | null | undefined;
  unit?: string;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const value =
    limit == null
      ? t('settings.account.billing.unlimited')
      : `${used ?? 0} / ${limit}${unit ? ` ${unit}` : ''}`;
  return (
    <View style={styles.quotaRow}>
      <Text style={[styles.quotaLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.quotaValue, { color: colors.foreground }]}>{value}</Text>
    </View>
  );
}

/** Carte d'une offre du vitrine. */
function PlanCard({
  plan,
  lang,
  billing,
  isCurrent,
  busy,
  notConfigured,
  onSubscribe,
}: {
  plan: PlanRead;
  lang: string;
  billing: BillingPeriod;
  isCurrent: boolean;
  busy: boolean;
  notConfigured: boolean;
  onSubscribe: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const name = localizedField(plan.name, lang);
  const tagline = localizedField(plan.tagline, lang);
  const features = planFeatures(plan.features, lang);
  const cents = billing === 'annual' ? plan.price_annual_cents : plan.price_monthly_cents;
  const price = formatCents(cents, plan.currency, lang === 'en' ? 'en-US' : 'fr-FR');

  return (
    <Card style={styles.planCard}>
      <View style={styles.planHeader}>
        <View style={styles.planInfo}>
          <Text style={[styles.planName, { color: colors.foreground }]}>{name}</Text>
          {tagline ? (
            <Text style={[styles.tagline, { color: colors.mutedForeground }]}>{tagline}</Text>
          ) : null}
        </View>
        {isCurrent ? (
          <Badge label={t('settings.account.billing.currentPlan')} tone="volt" />
        ) : null}
      </View>
      <Text style={[styles.price, { color: colors.foreground }]}>{price}</Text>
      {features.length > 0 ? (
        <View style={styles.features}>
          {features.map((feature) => (
            <View key={feature} style={styles.featureRow}>
              <Ionicons name="checkmark" size={14} color={colors.volt} />
              <Text style={[styles.featureText, { color: colors.mutedForeground }]}>{feature}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {!isCurrent ? (
        <Button
          title={t('settings.account.billing.subscribe')}
          loading={busy}
          fullWidth
          onPress={onSubscribe}
          style={styles.subscribe}
        />
      ) : null}
      {notConfigured ? (
        <Text style={[styles.notConfigured, { color: colors.mutedForeground }]}>
          {t('settings.account.billing.notConfigured')}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  currentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  planName: {
    ...typography.heading,
    fontWeight: '700',
    flex: 1,
  },
  period: {
    ...typography.footnote,
    marginTop: spacing.xs,
  },
  quotas: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  quotaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  quotaLabel: {
    ...typography.footnote,
  },
  quotaValue: {
    ...typography.footnote,
    fontVariant: ['tabular-nums'],
  },
  periodToggle: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  planCard: {
    marginTop: spacing.md,
  },
  planHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  planInfo: {
    flex: 1,
  },
  tagline: {
    ...typography.footnote,
    marginTop: 2,
  },
  price: {
    ...typography.title,
    fontWeight: '700',
    marginTop: spacing.sm,
    fontVariant: ['tabular-nums'],
  },
  features: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  featureText: {
    ...typography.footnote,
    flex: 1,
  },
  subscribe: {
    marginTop: spacing.md,
  },
  notConfigured: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
});