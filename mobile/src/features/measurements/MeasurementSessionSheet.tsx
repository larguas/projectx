/**
 * F24 (mobile) — feuille de saisie d'une séance de mensurations (création ou
 * modification).
 *
 * Miroir de `SessionDialog` du frontend : mannequin (marqueur → champ), date
 * (préremplie aujourd'hui à la création, jamais dans le futur), notes ≤ 500,
 * au moins une mensuration, sélecteur de côté (les deux / gauche / droit) pour
 * chaque point bilatéral — changer le choix vide les valeurs du côté retiré
 * (`keepSides`). Taper un marqueur d'un côté masqué élargit le choix à « les
 * deux » (aucune donnée perdue).
 *
 * Saisie LIBRE (aucune borne — règle produit alignée sur le backend). En
 * modification, `values` = REMPLACEMENT COMPLET (décision backend). Le backend
 * reste l'autorité : une séance par jour → 409 `entry_exists`, message dédié.
 */

import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ScrollViewInstance, TextInputInstance } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError, ApiError } from '@/api/client';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { todayIso } from '@/lib/isoForm';
import { Button, SegmentedControl, TextField } from '@/components/ui';
import { MeasurementMannequin } from '@/features/measurements/MeasurementMannequin';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

import {
  buildValuesPayload,
  deriveSides,
  entryToDraft,
  keepSides,
  validateSessionForm,
  type SessionIssue,
  type ValuesDraft,
} from './measurementForm';
import {
  sidesForChoice,
  valueKey,
  type MeasurementGender,
  type MeasurementSide,
  type MeasurementView,
  type SideChoice,
} from './measurementPoints';

type MeasurementEntry = components['schemas']['MeasurementEntry'];
type MeasurementSite = components['schemas']['MeasurementSite'];

interface MeasurementSessionSheetProps {
  visible: boolean;
  athleteId: string;
  /** Séance à modifier ; `null` = création. */
  entry: MeasurementEntry | null;
  /** Catalogue backend des points de mesure. */
  sites: readonly MeasurementSite[];
  /** Silhouette par défaut : sexe de l'athlète (comme le frontend). */
  defaultGender: MeasurementGender;
  onClose: () => void;
  /** Enregistrement réussi (création ou mise à jour). */
  onSaved: () => void;
}

/** Erreurs par clé de champ (`measured_on`, `notes`, `valueKey`, `global`). */
type IssuesByField = Record<string, string>;

const SIDE_CHOICES: readonly SideChoice[] = ['both', 'left', 'right'];

export function MeasurementSessionSheet({
  visible,
  athleteId,
  entry,
  sites,
  defaultGender,
  onClose,
  onSaved,
}: MeasurementSessionSheetProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const [measuredOn, setMeasuredOn] = useState('');
  const [notes, setNotes] = useState('');
  const [values, setValues] = useState<ValuesDraft>({});
  const [sides, setSides] = useState<Record<string, SideChoice>>({});
  const [issues, setIssues] = useState<IssuesByField>({});
  const [apiErrorMessage, setApiErrorMessage] = useState<string | null>(null);

  // Mannequin : vue + override du genre (null = suivre le sexe de l'athlète).
  const [canvasView, setCanvasView] = useState<MeasurementView>('front');
  const [genderOverride, setGenderOverride] = useState<MeasurementGender | null>(null);
  const gender = genderOverride ?? defaultGender;

  // Navigation marqueur → champ : refs des champs + position des groupes.
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const fieldRefs = useRef<Record<string, TextInputInstance | null>>({});
  const groupY = useRef<Record<string, number>>({});

  // Préremplissage à l'ouverture : création = aujourd'hui / vide / « les deux » ;
  // modification = valeurs + côtés déduits de la séance.
  useEffect(() => {
    if (!visible) return;
    setMeasuredOn(entry?.measured_on ?? todayIso());
    setNotes(entry?.notes ?? '');
    setValues(entry ? entryToDraft(entry) : {});
    setSides(deriveSides(entry));
    setIssues({});
    setApiErrorMessage(null);
  }, [visible, entry]);

  const siteLabel = (code: string) => {
    const site = sites.find((candidate) => candidate.code === code);
    if (!site) return code;
    return i18n.language === 'en' ? site.label_en : site.label_fr;
  };
  const sideLabel = (side: MeasurementSide | '') =>
    side === 'left'
      ? t('settings.measurements.sideLeft')
      : side === 'right'
        ? t('settings.measurements.sideRight')
        : '';

  const changeChoice = (code: string, choice: SideChoice) => {
    setSides((current) => ({ ...current, [code]: choice }));
    // Vider les valeurs des côtés retirés (miroir `keepSides` du frontend).
    setValues((current) => keepSides(current, choice));
  };

  /** Appui sur un marqueur : descendre au champ ET le focus ; si le côté est
   * masqué par le sélecteur, élargir à « les deux » (aucune donnée perdue). */
  const focusMarker = (code: string, side: MeasurementSide | '') => {
    const site = sites.find((candidate) => candidate.code === code);
    if (site?.bilateral === true && side !== '') {
      setSides((current) => {
        const choice = current[code] ?? 'both';
        return sidesForChoice(choice).includes(side) ? current : { ...current, [code]: 'both' };
      });
    }
    const key = valueKey(code, side);
    const y = groupY.current[code];
    if (y !== undefined) {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.md), animated: true });
    }
    fieldRefs.current[key]?.focus();
  };

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        measured_on: measuredOn.trim(),
        notes: notes.trim(),
        // REMPLACEMENT COMPLET des valeurs en modification (backend).
        values: buildValuesPayload(values),
      };
      const { error: apiErr, response } = entry
        ? await api.PATCH('/api/v1/athletes/{athlete_pk}/body-measurements/{id}/', {
            params: { path: { athlete_pk: athleteId, id: entry.id } },
            body: payload,
          })
        : await api.POST('/api/v1/athletes/{athlete_pk}/body-measurements/', {
            params: { path: { athlete_pk: athleteId } },
            body: payload,
          });
      if (apiErr) throw toApiError(response.status, apiErr);
    },
    onError: (err) => {
      // Une séance existe déjà pour cette date → message dédié (miroir du
      // frontend) plutôt que le « conflit » générique.
      if (err instanceof ApiError && err.code === 'entry_exists') {
        setApiErrorMessage(t('settings.measurements.errors.entryExists'));
        return;
      }
      setApiErrorMessage(t(`errors.${errorKeyFromApiError(err)}`));
    },
    onSuccess: () => onSaved(),
  });

  const submit = () => {
    const found: SessionIssue[] = validateSessionForm({ measuredOn, notes, values });
    const next: IssuesByField = {};
    let globalMessage: string | null = null;
    for (const issue of found) {
      const message = t(issue.key, issue.params ?? {});
      if (issue.field === 'global') globalMessage = message;
      else next[issue.field] = message;
    }
    setIssues(next);
    setApiErrorMessage(globalMessage);
    if (found.length > 0) return;
    mutation.mutate();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={onClose}
      />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {entry
            ? t('settings.measurements.form.editTitle')
            : t('settings.measurements.form.createTitle')}
        </Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('settings.measurements.form.description')}
        </Text>
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.content}>
            <View style={styles.mannequinWrap}>
              <MeasurementMannequin
                view={canvasView}
                onViewChange={setCanvasView}
                gender={gender}
                onGenderChange={setGenderOverride}
                sites={sites}
                values={values}
                onMarkerPress={focusMarker}
              />
            </View>

            <TextField
              label={t('settings.measurements.form.dateLabel')}
              value={measuredOn}
              onChangeText={setMeasuredOn}
              placeholder={t('settings.measurements.form.datePlaceholder')}
              autoCapitalize="none"
              autoCorrect={false}
              error={issues.measured_on}
            />
            <TextField
              label={t('settings.measurements.form.notes')}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('settings.measurements.form.notesPlaceholder')}
              autoCapitalize="sentences"
              multiline
              error={issues.notes}
            />

            {sites.map((site) => {
              if (!site.bilateral) {
                const key = valueKey(site.code, '');
                return (
                  <View
                    key={key}
                    onLayout={(event) => {
                      groupY.current[site.code] = event.nativeEvent.layout.y;
                    }}
                  >
                    <TextField
                      label={siteLabel(site.code)}
                      value={values[key] ?? ''}
                      onChangeText={(text) =>
                        setValues((current) => ({ ...current, [key]: text }))
                      }
                      keyboardType="decimal-pad"
                      autoCapitalize="none"
                      inputRef={(element) => {
                        fieldRefs.current[key] = element;
                      }}
                      error={issues[key]}
                    />
                  </View>
                );
              }
              const choice = sides[site.code] ?? 'both';
              return (
                <View
                  key={site.code}
                  style={styles.siteBlock}
                  onLayout={(event) => {
                    groupY.current[site.code] = event.nativeEvent.layout.y;
                  }}
                >
                  <Text style={[styles.siteTitle, { color: colors.foreground }]}>
                    {siteLabel(site.code)}
                  </Text>
                  <SegmentedControl
                    options={SIDE_CHOICES.map((side) => ({
                      value: side,
                      label:
                        side === 'both'
                          ? t('settings.measurements.sides.both')
                          : side === 'left'
                            ? t('settings.measurements.sides.left')
                            : t('settings.measurements.sides.right'),
                    }))}
                    value={choice}
                    onChange={(next) => changeChoice(site.code, next)}
                  />
                  {sidesForChoice(choice).map((side) => {
                    const key = valueKey(site.code, side);
                    return (
                      <TextField
                        key={key}
                        label={sideLabel(side)}
                        value={values[key] ?? ''}
                        onChangeText={(text) =>
                          setValues((current) => ({ ...current, [key]: text }))
                        }
                        keyboardType="decimal-pad"
                        autoCapitalize="none"
                        inputRef={(element) => {
                          fieldRefs.current[key] = element;
                        }}
                        error={issues[key]}
                      />
                    );
                  })}
                </View>
              );
            })}

            {apiErrorMessage ? (
              <Text style={[styles.apiError, { color: colors.destructive }]}>{apiErrorMessage}</Text>
            ) : null}
          </View>
        </ScrollView>
        <Button
          title={entry ? t('settings.measurements.form.saveChanges') : t('common.save')}
          onPress={submit}
          loading={mutation.isPending}
          fullWidth
          size="lg"
        />
        <Button title={t('common.cancel')} variant="ghost" onPress={onClose} fullWidth />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
    maxHeight: '90%',
  },
  sheetTitle: {
    ...typography.heading,
  },
  description: {
    ...typography.footnote,
  },
  scroll: {
    maxHeight: 460,
  },
  content: {
    gap: spacing.md,
  },
  mannequinWrap: {
    // Corps centré, largeur contenue (ratio du viewBox ~0,5 → hauteur raisonnable).
    width: '62%',
    maxWidth: 240,
    alignSelf: 'center',
    marginBottom: spacing.lg,
  },
  siteBlock: {
    gap: spacing.sm,
  },
  siteTitle: {
    ...typography.subheading,
  },
  apiError: {
    ...typography.footnote,
  },
});