import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import type { components } from '@/api/schema';
import { ApiError } from '@/api/client';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, TextField } from '@/components/ui';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { useAnnotationMutations, useAnnotations, type Annotation, type AnnotationKind } from './annotationApi';
import { formatOffsetMs } from './format';

type SessionDetail = components['schemas']['SessionDetail'];

/** Les 7 types d'annotation (même ordre que le frontend). */
const ANNOTATION_KINDS: readonly AnnotationKind[] = [
  'set_start',
  'set_end',
  'rep_start',
  'rep_end',
  'note',
  'artifact',
  'sync_pulse',
];

type TFunc = ReturnType<typeof useTranslation>['t'];

/** Message d'erreur localisé (codes stables du backend). */
function annotationErrorMessage(error: unknown, t: TFunc): string {
  if (error instanceof ApiError) {
    if (error.code === 'forbidden') return t('sessions.annotations.errors.forbidden');
    if (error.code === 'conflict') return t('sessions.annotations.errors.conflict');
    if (error.code === 'validation') return t('sessions.annotations.errors.validation');
  }
  return t('errors.generic');
}

/**
 * Onglet « Annotations » : liste (tri serveur par décalage), ajout, édition
 * et suppression. Droits côté interface = confort ; le backend reste l'autorité
 * (403/409 gérés proprement).
 */
export function AnnotationsTab({ sessionId, session }: { sessionId: string; session: SessionDetail }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const query = useAnnotations(sessionId);
  const { create, update, remove } = useAnnotationMutations(sessionId);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Annotation | null>(null);

  const canAnnotate = session.status === 'recording' || session.status === 'completed';
  const canEdit = canAnnotate && session.editable;

  const annotations = query.data?.pages.flatMap((page) => page.results) ?? [];

  const confirmDelete = (annotation: Annotation) => {
    Alert.alert(
      t('sessions.annotations.deleteTitle'),
      t('sessions.annotations.deleteMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('sessions.annotations.delete'),
          style: 'destructive',
          onPress: () => remove.mutate(annotation.id),
        },
      ],
    );
  };

  return (
    <View style={styles.stack}>
      {/* Bannières d'information (droits/état). */}
      {!canAnnotate ? (
        <InfoBanner
          message={
            session.status === 'created'
              ? t('sessions.annotations.blockedCreated')
              : session.status === 'cancelled'
                ? t('sessions.annotations.blockedCancelled')
                : t('sessions.annotations.blockedFailed')
          }
        />
      ) : !session.editable ? (
        <InfoBanner message={t('sessions.annotations.readOnly')} />
      ) : null}

      {query.isPending ? <LoadingState message={t('common.loading')} /> : null}

      {query.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : null}

      {!query.isPending && !query.isError && annotations.length === 0 && !adding ? (
        <EmptyState
          icon={<Ionicons name="create-outline" size={36} color={colors.mutedForeground} />}
          title={t('sessions.annotations.emptyTitle')}
          description={t('sessions.annotations.emptyMessage')}
        />
      ) : null}

      {/* Liste (tri serveur par offset_ms). */}
      {annotations.map((annotation) =>
        editing?.id === annotation.id ? (
          <AnnotationForm
            key={annotation.id}
            initialValue={annotation}
            onSave={(input) => update.mutateAsync({ annotationId: annotation.id, input })}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <Card key={annotation.id}>
            <View style={styles.rowHeader}>
              <View style={styles.rowHeaderLeft}>
                <Text style={[styles.kindLabel, { color: colors.foreground }]}>
                  {t(`sessions.annotations.kinds.${annotation.kind}`)}
                </Text>
                {annotation.kind === 'artifact' ? (
                  <Badge label={t('sessions.annotations.artifactBadge')} tone="warning" />
                ) : null}
              </View>
              <Text style={[styles.offsetText, { color: colors.mutedForeground }]}>
                {formatOffsetMs(annotation.offset_ms)}
              </Text>
            </View>
            {annotation.text ? (
              <Text style={[styles.text, { color: colors.mutedForeground }]}>{annotation.text}</Text>
            ) : null}
            {canEdit ? (
              <View style={styles.rowActions}>
                <Pressable onPress={() => setEditing(annotation)} hitSlop={8} accessibilityLabel={t('sessions.annotations.editTitle')}>
                  <Ionicons name="pencil-outline" size={16} color={colors.mutedForeground} />
                </Pressable>
                <Pressable onPress={() => confirmDelete(annotation)} hitSlop={8} accessibilityLabel={t('sessions.annotations.deleteTitle')}>
                  <Ionicons name="trash-outline" size={16} color={colors.destructive} />
                </Pressable>
              </View>
            ) : null}
          </Card>
        ),
      )}

      {/* Charger plus (pagination). */}
      {query.hasNextPage ? (
        <Button
          title={t('sessions.annotations.loadMore')}
          variant="secondary"
          size="sm"
          loading={query.isFetchingNextPage}
          onPress={() => void query.fetchNextPage()}
        />
      ) : null}

      {/* Ajout. */}
      {canEdit && !adding ? (
        <Button
          title={t('sessions.annotations.addTitle')}
          variant="secondary"
          size="sm"
          icon={<Ionicons name="add" size={14} color={colors.foreground} />}
          onPress={() => setAdding(true)}
        />
      ) : null}
      {canEdit && adding ? (
        <AnnotationForm
          onSave={(input) => create.mutateAsync(input)}
          onCancel={() => setAdding(false)}
        />
      ) : null}
    </View>
  );
}

/** Bannière d'information (icône + message). */
function InfoBanner({ message }: { message: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.banner, { backgroundColor: colors.muted, borderRadius: radius.sm }]}>
      <Ionicons name="information-circle-outline" size={16} color={colors.mutedForeground} />
      <Text style={[styles.bannerText, { color: colors.mutedForeground }]}>{message}</Text>
    </View>
  );
}

/** Formulaire d'annotation (création ou édition inline) — la soumission est
 * assurée par le parent via `onSave` (il détient les mutations). */
function AnnotationForm({
  initialValue,
  onSave,
  onCancel,
}: {
  initialValue?: Annotation;
  onSave: (input: { kind: AnnotationKind; offset_ms: number; text: string }) => Promise<unknown>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [kind, setKind] = useState<AnnotationKind>(initialValue?.kind ?? 'note');
  const [offset, setOffset] = useState(String(initialValue?.offset_ms ?? 0));
  const [text, setText] = useState(initialValue?.text ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const offsetNumber = Number(offset);
    if (!Number.isInteger(offsetNumber) || offsetNumber < 0) {
      setError(t('sessions.annotations.errors.offsetInvalid'));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave({ kind, offset_ms: offsetNumber, text });
      onCancel();
    } catch (mutationError) {
      setError(annotationErrorMessage(mutationError, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <Text style={[styles.formTitle, { color: colors.foreground }]}>
        {initialValue ? t('sessions.annotations.editTitle') : t('sessions.annotations.addTitle')}
      </Text>
      {/* Type (puces défilantes). */}
      <Text style={[styles.formLabel, { color: colors.mutedForeground }]}>
        {t('sessions.annotations.kindLabel')}
      </Text>
      <View style={styles.kindRow}>
        {ANNOTATION_KINDS.map((value) => {
          const selected = value === kind;
          return (
            <Pressable
              key={value}
              onPress={() => setKind(value)}
              style={[
                styles.kindChip,
                {
                  borderColor: selected ? colors.volt : colors.border,
                  backgroundColor: selected ? colors.muted : 'transparent',
                },
              ]}
            >
              <Text style={[styles.kindChipText, { color: selected ? colors.foreground : colors.mutedForeground }]}>
                {t(`sessions.annotations.kinds.${value}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <TextField
        label={t('sessions.annotations.offsetLabel')}
        value={offset}
        onChangeText={setOffset}
        keyboardType="number-pad"
        error={error}
      />
      <TextField
        label={t('sessions.annotations.textLabel')}
        value={text}
        onChangeText={setText}
        placeholder={t('sessions.annotations.textPlaceholder')}
        multiline
      />
      <View style={styles.formActions}>
        <Button
          title={t('sessions.annotations.cancelAction')}
          variant="ghost"
          onPress={onCancel}
          style={styles.formButton}
        />
        <Button
          title={t('sessions.annotations.save')}
          onPress={() => void submit()}
          loading={saving}
          style={styles.formButton}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    padding: spacing.md,
  },
  bannerText: { ...typography.footnote, flex: 1 },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  kindLabel: { ...typography.callout, fontWeight: '600' },
  offsetText: { ...typography.caption, fontVariant: ['tabular-nums'] },
  text: { ...typography.footnote, marginTop: spacing.xs },
  rowActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  formTitle: { ...typography.callout, fontWeight: '600' },
  formLabel: { ...typography.caption, marginTop: spacing.sm, marginBottom: spacing.xs },
  kindRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  kindChip: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  kindChipText: { ...typography.caption },
  formActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  formButton: { flex: 1 },
});