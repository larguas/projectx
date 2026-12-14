import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File as FileSystemFile } from 'expo-file-system';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  getImportFormat,
  createImport,
  useImportJob,
  parseHeader,
  formatBytes,
  PREVIEW_BYTES,
  type ImportJob,
  type ParsedHeader,
} from '@/features/imports/importApi';
import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  TextField,
  Badge,
  LoadingState,
  ErrorState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Fichier choisi et validé (étape 1). */
interface SelectedFile {
  uri: string;
  name: string;
  size: number;
  header: ParsedHeader;
}

/**
 * Écran « Imports » (F17) : wizard en 3 étapes — choix du fichier CSV
 * (validation extension/taille + en-tête), correspondance colonnes → canaux,
 * puis suivi du job (polling). Aucun historique global : le backend n'expose
 * pas de liste des imports (comme le frontend).
 */
export default function ImportsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { athlete } = useMyAthlete();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selected, setSelected] = useState<SelectedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);

  // Formulaire de correspondance (étape 2).
  const [deviceId, setDeviceId] = useState('');
  const [setupId, setSetupId] = useState('');
  const [sampleRate, setSampleRate] = useState('');
  const [dataType, setDataType] = useState('');
  const [units, setUnits] = useState('');
  const [channelIds, setChannelIds] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const formatQuery = useQuery({
    queryKey: queryKeys.importFormat,
    queryFn: getImportFormat,
  });
  const format = formatQuery.data;

  const job = useImportJob(jobId);

  // --- Étape 1 : choix du fichier ------------------------------------------------
  const pickFile = async () => {
    if (!format) return;
    setFileError(null);
    const result = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values'],
      copyToCacheDirectory: true,
    });
    if (result.canceled || result.assets.length === 0) return;
    const asset = result.assets[0];
    if (!asset) return;

    const extension = `.${format.file_extension.replace(/^\./, '')}`;
    if (!asset.name.toLowerCase().endsWith(extension.toLowerCase())) {
      setFileError(t('settings.imports.file.extensionError', { ext: format.file_extension }));
      return;
    }
    if (asset.size != null && asset.size > format.max_file_bytes) {
      setFileError(
        t('settings.imports.file.tooLarge', { max: formatBytes(format.max_file_bytes) }),
      );
      return;
    }

    // Aperçu local : seules les premières octets sont analysées.
    try {
      const file = new FileSystemFile(asset.uri);
      const fullText = await file.text();
      const preview = fullText.slice(0, PREVIEW_BYTES);
      const header = parseHeader(preview, format);
      if (!header) {
        setFileError(t('settings.imports.file.noTimestamp'));
        return;
      }
      setSelected({ uri: asset.uri, name: asset.name, size: asset.size ?? 0, header });
      // Types de flux proposés par le format (premier par défaut).
      setDataType((current) => current || format.data_types[0] || '');
      // Une ligne de correspondance par colonne de données.
      setChannelIds(
        Object.fromEntries(header.dataColumns.map((column) => [column, ''])),
      );
      setStep(2);
    } catch {
      setFileError(t('settings.imports.file.readError'));
    }
  };

  // --- Étape 2 : soumission -------------------------------------------------------
  const submit = async () => {
    if (!athlete || !selected || !format) return;
    setFormError(null);

    const rate = Number(sampleRate);
    if (!Number.isFinite(rate) || rate <= 0) {
      setFormError(t('settings.imports.form.sampleRateRequired'));
      return;
    }
    if (!format.data_types.includes(dataType)) {
      setFormError(t('settings.imports.form.dataTypeRequired'));
      return;
    }
    const mapping = selected.header.dataColumns.map((column) => ({
      column,
      channelId: Number(channelIds[column] ?? ''),
    }));
    if (mapping.some((entry) => !Number.isInteger(entry.channelId) || entry.channelId < 1)) {
      setFormError(t('settings.imports.form.channelRequired'));
      return;
    }
    const seen = new Set<number>();
    for (const entry of mapping) {
      if (seen.has(entry.channelId)) {
        setFormError(t('settings.imports.form.channelUnique'));
        return;
      }
      seen.add(entry.channelId);
    }

    try {
      const accepted = await createImport({
        fileUri: selected.uri,
        fileName: selected.name,
        athleteId: athlete.id,
        deviceId: deviceId || undefined,
        setupId: setupId || undefined,
        sampleRate: rate,
        dataType,
        units,
        channelMapping: mapping,
      });
      setJobId(accepted.id);
      setStep(3);
    } catch (error) {
      setFormError(t(`errors.${errorKeyFromApiError(error)}`));
    }
  };

  // --- Listes optionnelles (capteurs / setups) ------------------------------------
  const devicesQuery = useQuery({
    queryKey: queryKeys.devices(),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/devices/');
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Schemas['Device'][];
    },
  });
  const setupsQuery = useQuery({
    queryKey: queryKeys.setups(),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/setups/', {
        params: { query: { page_size: 50 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as Schemas['SensorSetup'][];
    },
  });

  if (formatQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.imports')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (formatQuery.isError || !format) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.imports')} />
        <ErrorState
          message={t('settings.imports.formatError')}
          onRetry={() => void formatQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader
        title={t('navigation.screens.imports')}
        subtitle={t('settings.imports.subtitle')}
      />
      <View style={styles.steps}>
        {[1, 2, 3].map((value) => (
          <View
            key={value}
            style={[
              styles.stepDot,
              { backgroundColor: step >= value ? colors.volt : colors.muted },
            ]}
          />
        ))}
      </View>

      {step === 1 ? (
        <Card>
          <Text style={[styles.description, { color: colors.mutedForeground }]}>
            {t('settings.imports.step1Description', {
              ext: format.file_extension,
              max: formatBytes(format.max_file_bytes),
            })}
          </Text>
          {fileError ? (
            <Text style={[styles.error, { color: colors.destructive }]}>{fileError}</Text>
          ) : null}
          <Button
            title={t('settings.imports.pickFile')}
            icon={<Ionicons name="document-outline" size={16} color={colors.voltForeground} />}
            fullWidth
            onPress={() => void pickFile()}
          />
          {selected ? (
            <Text style={[styles.selectedFile, { color: colors.mutedForeground }]}>
              {selected.name} · {formatBytes(selected.size)}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {step === 2 && selected ? (
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Card>
            <Text style={[styles.description, { color: colors.mutedForeground }]}>
              {t('settings.imports.step2Description', { timestamp: selected.header.timestamp })}
            </Text>

            <Text style={[styles.label, { color: colors.mutedForeground }]}>
              {t('settings.imports.form.device')}
            </Text>
            <OptionList
              items={(devicesQuery.data ?? []).map((device) => ({
                id: device.id,
                label: device.name || device.id.slice(0, 8),
              }))}
              selectedId={deviceId}
              onSelect={(id) => setDeviceId((current) => (current === id ? '' : id))}
              noneLabel={t('settings.imports.form.noDevice')}
            />

            <Text style={[styles.label, { color: colors.mutedForeground }]}>
              {t('settings.imports.form.setup')}
            </Text>
            <OptionList
              items={(setupsQuery.data ?? []).map((setup) => ({
                id: setup.id,
                label: setup.name,
              }))}
              selectedId={setupId}
              onSelect={(id) => setSetupId((current) => (current === id ? '' : id))}
              noneLabel={t('settings.imports.form.noSetup')}
            />

            <View style={styles.row}>
              <View style={styles.half}>
                <TextField
                  label={t('settings.imports.form.sampleRate')}
                  value={sampleRate}
                  onChangeText={setSampleRate}
                  keyboardType="numeric"
                  placeholder="Hz"
                />
              </View>
              <View style={styles.half}>
                <TextField
                  label={t('settings.imports.form.units')}
                  value={units}
                  onChangeText={setUnits}
                  placeholder="mV"
                  autoCapitalize="none"
                />
              </View>
            </View>

            <Text style={[styles.label, { color: colors.mutedForeground }]}>
              {t('settings.imports.form.dataType')}
            </Text>
            <View style={styles.dataTypes}>
              {format.data_types.map((value) => {
                const selectedType = value === dataType;
                return (
                  <Pressable
                    key={value}
                    onPress={() => setDataType(value)}
                    style={[
                      styles.dataTypeChip,
                      {
                        borderColor: selectedType ? colors.volt : colors.border,
                        backgroundColor: selectedType ? colors.muted : 'transparent',
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dataTypeText,
                        { color: selectedType ? colors.foreground : colors.mutedForeground },
                      ]}
                    >
                      {value}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.mutedForeground }]}>
              {t('settings.imports.form.channels')}
            </Text>
            {selected.header.dataColumns.map((column) => (
              <View key={column} style={styles.channelRow}>
                <Text style={[styles.channelName, { color: colors.foreground }]} numberOfLines={1}>
                  {column}
                </Text>
                <View style={styles.channelInput}>
                  <TextField
                    value={channelIds[column] ?? ''}
                    onChangeText={(value) =>
                      setChannelIds((current) => ({ ...current, [column]: value }))
                    }
                    keyboardType="number-pad"
                    placeholder="#"
                  />
                </View>
              </View>
            ))}

            {formError ? (
              <Text style={[styles.error, { color: colors.destructive }]}>{formError}</Text>
            ) : null}
            <View style={styles.actions}>
              <Button
                title={t('common.back')}
                variant="ghost"
                onPress={() => setStep(1)}
                style={styles.action}
              />
              <Button
                title={t('settings.imports.submit')}
                fullWidth
                onPress={() => void submit()}
                style={styles.action}
              />
            </View>
          </Card>
        </ScrollView>
      ) : null}

      {step === 3 ? (
        <JobTracking
          jobId={jobId}
          job={job}
          onReset={() => {
            setStep(1);
            setSelected(null);
            setJobId(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

/** Suivi du job : statut, message, séance créée, bouton réinitialiser. */
function JobTracking({
  jobId,
  job,
  onReset,
}: {
  jobId: string | null;
  job: {
    data: ImportJob | undefined;
    isProcessing: boolean;
    error: unknown;
    refetch: () => void;
  };
  onReset: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  if (jobId == null) return null;

  if (job.error) {
    return (
      <ErrorState
        message={t(`errors.${errorKeyFromApiError(job.error)}`)}
        onRetry={() => job.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  if (!job.data) {
    return <LoadingState message={t('common.loading')} />;
  }

  const status = job.data.status;
  const tone =
    status === 'completed'
      ? 'success'
      : status === 'failed'
        ? 'destructive'
        : 'info';

  return (
    <Card>
      <View style={styles.jobRow}>
        <Text style={[styles.jobLabel, { color: colors.foreground }]}>
          {t('settings.imports.jobLabel')}
        </Text>
        <Badge label={t(`settings.imports.status.${status}`)} tone={tone} />
      </View>
      {job.data.message ? (
        <Text style={[styles.jobMessage, { color: colors.mutedForeground }]}>
          {job.data.message}
        </Text>
      ) : null}
      {job.isProcessing ? (
        <LoadingState message={t('settings.imports.processing')} />
      ) : null}
      {status === 'completed' && job.data.session_id ? (
        <Text style={[styles.jobSession, { color: colors.mutedForeground }]}>
          {t('settings.imports.sessionCreated', { id: job.data.session_id.slice(0, 8) })}
        </Text>
      ) : null}
      <Button
        title={t('settings.imports.another')}
        variant="secondary"
        fullWidth
        onPress={onReset}
        style={styles.resetButton}
      />
    </Card>
  );
}

/** Liste compacte d'options sélectionnables (tap pour choisir/déchoisir). */
function OptionList({
  items,
  selectedId,
  onSelect,
  noneLabel,
}: {
  items: { id: string; label: string }[];
  selectedId: string;
  onSelect: (id: string) => void;
  noneLabel: string;
}) {
  const { colors } = useTheme();
  if (items.length === 0) {
    return <Text style={[styles.noOptions, { color: colors.mutedForeground }]}>{noneLabel}</Text>;
  }
  return (
    <View style={styles.optionList}>
      {items.map((item) => {
        const selected = item.id === selectedId;
        return (
          <Pressable
            key={item.id}
            onPress={() => onSelect(item.id)}
            style={[
              styles.optionItem,
              {
                borderColor: selected ? colors.volt : colors.border,
                backgroundColor: selected ? colors.muted : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                styles.optionLabel,
                { color: selected ? colors.foreground : colors.mutedForeground },
              ]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  steps: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  stepDot: {
    flex: 1,
    height: 4,
    borderRadius: radius.xs,
  },
  description: {
    ...typography.footnote,
    marginBottom: spacing.md,
  },
  form: {
    paddingBottom: spacing.xxxl,
  },
  label: {
    ...typography.footnote,
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  half: {
    flex: 1,
  },
  dataTypes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  dataTypeChip: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  dataTypeText: {
    ...typography.footnote,
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.xs,
  },
  channelName: {
    ...typography.footnote,
    flex: 1,
  },
  channelInput: {
    width: 80,
  },
  error: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
  selectedFile: {
    ...typography.footnote,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  action: {
    flex: 1,
  },
  jobRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  jobLabel: {
    ...typography.callout,
    fontWeight: '600',
  },
  jobMessage: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  jobSession: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  resetButton: {
    marginTop: spacing.md,
  },
  noOptions: {
    ...typography.footnote,
    paddingVertical: spacing.xs,
  },
  optionList: {
    gap: spacing.xs,
  },
  optionItem: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  optionLabel: {
    ...typography.callout,
  },
});