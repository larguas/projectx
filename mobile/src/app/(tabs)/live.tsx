import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import type { ScrollViewInstance } from 'react-native';
import { useScrollToTopOnTabPress } from '@/hooks/useScrollToTopOnTabPress';
import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import { Screen, ScreenHeader, Button, Card, Badge, SegmentedControl } from '@/components/ui';
import { useAcquisition, useDisposeAcquisition } from '@/ingestion/useAcquisition';
import {
  completeSession,
  createAndStartLiveSession,
  listMuscles,
  pauseSession,
  provisionSensor,
  ProvisionError,
  resumeSession,
} from '@/ingestion/liveProvision';
import type { SensorProfile } from '@/ble/profiles';
import { isBleAvailable } from '@/ble/BleSensorService';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type AthleteProfile = components['schemas']['AthleteProfile'];

/**
 * Écran « Direct » — garde d'environnement.
 *
 * `react-native-ble-plx` est un module natif tiers : absent dans Expo Go (et
 * sans support Bluetooth sur l'appareil). La détection est constante pour toute
 * la durée de vie de l'app → deux composants distincts, aucun hook conditionnel.
 */
export default function LiveScreen() {
  if (!isBleAvailable()) return <BleUnavailableScreen />;
  return <LiveAcquisition />;
}

/**
 * Écran « Direct » (acquisition LIVE) — la différence majeure avec le frontend
 * web : connexion Bluetooth DIRECTE aux capteurs depuis le téléphone.
 *
 * Déroulé :
 * 1. vérification de l'état Bluetooth (off / refusé / non supporté) ;
 * 2. scan + liste des capteurs compatibles → connexion ;
 * 3. « Démarrer la séance » : provisionne le capteur (modèle temporaire),
 *    choisit le muscle du canal, crée + démarre la séance backend ;
 * 4. enregistrement : biofeedback + stats, pause/reprise, terminaison.
 */
function LiveAcquisition() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const acq = useAcquisition();
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTopOnTabPress(scrollRef);
  useDisposeAcquisition();

  const user = useSessionStore((s) => s.user);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [provisionError, setProvisionError] = useState<string | null>(null);
  // Muscle et côté choisis explicitement dans la feuille : les canaux sont
  // verrouillés au démarrage de la séance (409 ensuite) et le détail mobile
  // est en lecture seule — aucun choix ne peut être « affiné » après coup.
  const [muscleId, setMuscleId] = useState<string | null>(null);
  const [side, setSide] = useState<components['schemas']['SideEnum']>('na');

  // Profil sportif « à soi ».
  const athletesQuery = useQuery({
    queryKey: queryKeys.athletes,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/');
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as AthleteProfile[];
    },
  });
  const myAthlete = athletesQuery.data?.find((a) => a.email === user?.email);

  // Catalogue des muscles (choix du canal) — chargé à l'ouverture de la feuille.
  const musclesQuery = useQuery({
    queryKey: queryKeys.muscleCatalog,
    queryFn: listMuscles,
    enabled: sheetOpen,
  });
  const muscles = musclesQuery.data ?? [];

  const profile = acq.connectedSensor?.profile ?? null;

  // ——— Démarrage de séance ————————————————————————————————

  const startSession = useCallback(async () => {
    if (!acq.connectedSensor || !myAthlete || !profile || !muscleId) return;
    setProvisioning(true);
    setProvisionError(null);
    try {
      // 1. Provisionne le capteur (Device backend, modèle temporaire).
      const device = await provisionSensor(acq.connectedSensor.name);

      // 2. Crée + démarre la séance backend avec le muscle et le côté choisis
      //    dans la feuille (verrouillés au démarrage — voir le commentaire
      //    d'état plus haut).
      const session = await createAndStartLiveSession({
        athleteId: myAthlete.id,
        deviceId: device.id,
        muscleId,
        side,
        dataType: profile.dataType,
        units: profile.units,
      });

      // 3. Démarre l'orchestration (BLE → blocs → outbox → upload).
      await acq.startSession({
        sessionId: session.id,
        deviceId: device.id,
        athleteId: myAthlete.id,
        dataType: profile.dataType,
        channelId: profile.channelId,
        units: profile.units,
        deviceModel: profile.name,
      });
      setSheetOpen(false);
    } catch (error) {
      setProvisionError(
        error instanceof ProvisionError ? error.message : t('errors.generic'),
      );
    } finally {
      setProvisioning(false);
    }
  }, [acq, myAthlete, profile, muscleId, side, t]);

  // ——— Rendu selon l'état BLE ———————————————————————————

  let body: React.ReactNode;
  if (acq.bleStatus === 'unauthorized') {
    body = (
      <Card>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>
          {t('live.bluetooth.permissionDenied')}
        </Text>
        <Text style={[styles.cardText, { color: colors.mutedForeground }]}>
          {t('live.bluetooth.permissionDeniedMessage')}
        </Text>
      </Card>
    );
  } else if (acq.bleStatus === 'poweredOff') {
    body = (
      <Card>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>
          {t('live.bluetooth.off')}
        </Text>
        <Text style={[styles.cardText, { color: colors.mutedForeground }]}>
          {t('live.bluetooth.offMessage')}
        </Text>
      </Card>
    );
  } else if (acq.bleStatus === 'unsupported') {
    body = (
      <Card>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>
          {t('live.bluetooth.unsupported')}
        </Text>
      </Card>
    );
  } else if (acq.connectedSensor && acq.bleStatus === 'connected') {
    body = acq.recording ? (
      <RecordingPanel />
    ) : (
      <ConnectedPanel
        sensor={acq.connectedSensor}
        profile={profile}
        onStart={() => setSheetOpen(true)}
        onDisconnect={() => void acq.disconnect()}
        provisionError={provisionError}
      />
    );
  } else {
    body = <ScanPanel onRescan={() => void acq.rescan()} onConnect={(s) => void acq.connect(s)} />;
  }

  return (
    <Screen>
      <ScreenHeader title={t('live.title')} />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {body}
      </ScrollView>

      {/* Feuille de démarrage de séance (confirmation + muscle + côté). */}
      <Modal visible={sheetOpen} transparent animationType="slide" onRequestClose={() => setSheetOpen(false)}>
        <Pressable
          style={[styles.sheetBackdrop, { backgroundColor: colors.overlay }]}
          onPress={() => !provisioning && setSheetOpen(false)}
        />
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
            {t('live.session.create')}
          </Text>
          <Text style={[styles.sheetText, { color: colors.mutedForeground }]}>
            {profile ? `${profile.name} · ${profile.units}` : ''}
          </Text>

          {/* Muscle du canal (requis) — verrouillé au démarrage de la séance. */}
          <Text style={[styles.sheetLabel, { color: colors.mutedForeground }]}>
            {t('live.session.muscle')}
          </Text>
          {musclesQuery.isLoading ? (
            <ActivityIndicator color={colors.volt} />
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
              {muscles.map((muscle) => {
                const active = muscle.id === muscleId;
                return (
                  <Pressable
                    key={muscle.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setMuscleId(muscle.id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.volt : colors.muted,
                        borderColor: active ? colors.volt : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? colors.voltForeground : colors.foreground },
                      ]}
                      numberOfLines={1}
                    >
                      {muscle.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          {muscleId === null ? (
            <Text style={[styles.sheetHint, { color: colors.mutedForeground }]}>
              {t('live.session.muscleHint')}
            </Text>
          ) : null}

          {/* Côté du canal — visible et modifiable (défaut N/A), verrouillé
              au démarrage comme le muscle. */}
          <Text style={[styles.sheetLabel, { color: colors.mutedForeground }]}>
            {t('live.session.side')}
          </Text>
          <SegmentedControl
            value={side}
            onChange={setSide}
            options={[
              { value: 'left', label: t('live.session.sideLeft') },
              { value: 'right', label: t('live.session.sideRight') },
              { value: 'na', label: t('live.session.sideNa') },
            ]}
          />

          {provisionError ? (
            <Text style={[styles.sheetError, { color: colors.destructive }]}>{provisionError}</Text>
          ) : null}
          <Button
            title={t('live.session.start')}
            onPress={startSession}
            loading={provisioning}
            disabled={muscleId === null}
            fullWidth
            size="lg"
          />
          <Button
            title={t('common.cancel')}
            variant="ghost"
            onPress={() => setSheetOpen(false)}
            disabled={provisioning}
            fullWidth
          />
        </View>
      </Modal>
    </Screen>
  );
}

// ——— Panneaux ————————————————————————————————————————————

/**
 * Écran explicatif quand le module natif BLE est absent (Expo Go, appareil sans
 * Bluetooth) : tout le reste de l'app reste utilisable, seule l'acquisition
 * LIVE exige un build de développement.
 */
function BleUnavailableScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Screen>
      <ScreenHeader title={t('live.title')} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Card>
          <View style={styles.unavailableRow}>
            <View style={[styles.sensorIcon, { backgroundColor: colors.muted }]}>
              <Ionicons name="bluetooth-outline" size={20} color={colors.mutedForeground} />
            </View>
            <Text style={[styles.cardTitle, { color: colors.foreground, marginBottom: 0 }]}>
              {t('live.bleUnavailable.title')}
            </Text>
          </View>
          <Text style={[styles.cardText, { color: colors.mutedForeground }]}>
            {t('live.bleUnavailable.message')}
          </Text>
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            {t('live.bleUnavailable.hint')}
          </Text>
        </Card>
      </ScrollView>
    </Screen>
  );
}

/** Panneau de scan : liste des capteurs découverts. */
function ScanPanel({
  onRescan,
  onConnect,
}: {
  onRescan: () => void;
  onConnect: (sensor: import('@/ble/BleSensorService').DiscoveredSensor) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const acq = useAcquisition();
  const scanning = acq.bleStatus === 'scanning';

  return (
    <>
      {scanning ? (
        <Card>
          <View style={styles.scanningRow}>
            <ActivityIndicator color={colors.volt} />
            <Text style={[styles.cardText, { color: colors.mutedForeground }]}>
              {t('live.bluetooth.scanning')}
            </Text>
          </View>
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            {t('live.bluetooth.scanHint')}
          </Text>
          <Button title={t('live.bluetooth.stopScan')} variant="secondary" onPress={onRescan} fullWidth />
        </Card>
      ) : null}

      {acq.discovered.length === 0 && !scanning ? (
        <Card>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>
            {t('live.bluetooth.noDevices')}
          </Text>
          <Text style={[styles.cardText, { color: colors.mutedForeground }]}>
            {t('live.bluetooth.noDevicesMessage')}
          </Text>
          <Button title={t('live.bluetooth.rescan')} onPress={onRescan} fullWidth />
        </Card>
      ) : null}

      {acq.discovered.map((sensor) => (
        <Card key={sensor.id} flush>
          <View style={styles.sensorRow}>
            <View style={[styles.sensorIcon, { backgroundColor: colors.muted }]}>
              <Ionicons name="bluetooth" size={20} color={colors.volt} />
            </View>
            <View style={styles.sensorInfo}>
              <Text style={[styles.sensorName, { color: colors.foreground }]}>{sensor.name}</Text>
              <Text style={[styles.sensorMeta, { color: colors.mutedForeground }]}>
                {sensor.profile?.name ?? '—'}
                {sensor.rssi !== null ? ` · ${sensor.rssi} dBm` : ''}
              </Text>
            </View>
            <Button
              title={t('live.bluetooth.connect')}
              size="sm"
              onPress={() => onConnect(sensor)}
            />
          </View>
        </Card>
      ))}
    </>
  );
}

/** Panneau capteur connecté (avant démarrage de séance). */
function ConnectedPanel({
  sensor,
  profile,
  onStart,
  onDisconnect,
  provisionError,
}: {
  sensor: { name: string };
  profile: SensorProfile | null;
  onStart: () => void;
  onDisconnect: () => void;
  provisionError: string | null;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const acq = useAcquisition();

  return (
    <>
      <Card>
        <View style={styles.sensorRow}>
          <View style={[styles.sensorIcon, { backgroundColor: colors.muted }]}>
            <Ionicons name="bluetooth" size={20} color={colors.volt} />
          </View>
          <View style={styles.sensorInfo}>
            <Text style={[styles.sensorName, { color: colors.foreground }]}>{sensor.name}</Text>
            <Text style={[styles.sensorMeta, { color: colors.mutedForeground }]}>
              {profile?.name ?? '—'} · {t('live.bluetooth.connected')}
            </Text>
          </View>
          <Badge label={t('live.bluetooth.connected')} tone="success" />
        </View>

        {profile ? (
          <View style={[styles.specGrid, { borderTopColor: colors.border }]}>
            <Spec label={t('live.sensor.sampleRate')} value={`${acq.sampleRateHz || profile.nominalSampleRateHz} Hz`} />
            <Spec label={t('live.sensor.unit')} value={profile.units} />
            <Spec label={t('live.sensor.dataType')} value={profile.dataType} />
          </View>
        ) : null}

        <Button title={t('live.bluetooth.disconnect')} variant="secondary" onPress={onDisconnect} fullWidth />
      </Card>

      {provisionError ? (
        <Card>
          <Text style={[styles.cardText, { color: colors.destructive }]}>{provisionError}</Text>
        </Card>
      ) : null}

      <Button title={t('live.session.start')} onPress={onStart} fullWidth size="lg" />
    </>
  );
}

/** Panneau d'enregistrement : biofeedback + stats + contrôles. */
function RecordingPanel() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const acq = useAcquisition();
  const [completing, setCompleting] = useState(false);

  const activationLabel =
    acq.activation < 0.33
      ? t('live.biofeedback.low')
      : acq.activation < 0.66
        ? t('live.biofeedback.moderate')
        : t('live.biofeedback.high');

  /** Pause : flush local d'abord (plus de blocs), puis statut backend. */
  const onPause = () => {
    acq.pause();
    if (acq.sessionId) void pauseSession(acq.sessionId).catch(() => undefined);
  };

  /** Reprise : le backend repasse `recording` AVANT que les blocs repartent. */
  const onResume = async () => {
    if (acq.sessionId) {
      try {
        await resumeSession(acq.sessionId);
      } catch {
        // Backend injoignable : la reprise locale reste possible, les blocs
        // partiront à la reconnexion (file d'attente).
      }
    }
    acq.resume();
  };

  /**
   * Terminaison : flush + vidage de la file (stopSession), puis `complete`
   * backend — dans cet ordre, l'ingestion exige le statut `recording`.
   */
  const onComplete = () => {
    Alert.alert(
      t('live.session.completeConfirm.title'),
      t('live.session.completeConfirm.message'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('live.session.complete'),
          style: 'destructive',
          onPress: async () => {
            const sessionId = acq.sessionId;
            setCompleting(true);
            try {
              await acq.stopSession();
              if (sessionId) {
                try {
                  await completeSession(sessionId);
                } catch {
                  // Terminaison backend impossible : les blocs envoyés restent,
                  // la séance sera finalisable depuis le web.
                }
                router.push(`/session/${sessionId}`);
              }
            } finally {
              setCompleting(false);
            }
          },
        },
      ],
    );
  };

  return (
    <>
      {/* Biofeedback */}
      <Card>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>
          {t('live.biofeedback.title')}
        </Text>
        <View style={styles.activationRow}>
          <View style={[styles.activationTrack, { backgroundColor: colors.muted }]}>
            <View
              style={[
                styles.activationFill,
                {
                  backgroundColor: colors.volt,
                  width: `${Math.round(acq.activation * 100)}%`,
                },
              ]}
            />
          </View>
          <Text style={[styles.activationValue, { color: colors.foreground }]}>
            {activationLabel}
          </Text>
        </View>
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t('live.biofeedback.hint')}
        </Text>
        {acq.lastValue !== null ? (
          <Text style={[styles.lastValue, { color: colors.mutedForeground }]}>
            {acq.lastValue.toFixed(2)} {t('common.units.millivolts')}
          </Text>
        ) : null}
      </Card>

      {/* Stats séance */}
      <Card>
        <View style={styles.statsGrid}>
          <Stat label={t('live.session.elapsed')} value={formatElapsed(acq.totalSamples, acq.sampleRateHz)} />
          <Stat label={t('live.session.samples')} value={String(acq.totalSamples)} />
          <Stat label={t('live.session.blocksSent')} value={String(acq.totalBlocks - acq.pendingBlocks)} />
          <Stat label={t('live.session.blocksPending')} value={String(acq.pendingBlocks)} />
        </View>
        {acq.uploader.uploading ? (
          <View style={styles.syncRow}>
            <ActivityIndicator size="small" color={colors.volt} />
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>{t('live.session.syncPending')}</Text>
          </View>
        ) : acq.pendingBlocks === 0 && acq.totalBlocks > 0 ? (
          <Text style={[styles.hint, { color: colors.success }]}>{t('live.session.syncDone')}</Text>
        ) : null}
      </Card>

      {/* Contrôles */}
      {acq.paused ? (
        <Button title={t('live.session.resume')} onPress={() => void onResume()} fullWidth size="lg" />
      ) : (
        <Button title={t('live.session.pause')} variant="secondary" onPress={onPause} fullWidth size="lg" />
      )}
      <Button
        title={t('live.session.complete')}
        variant="destructive"
        onPress={onComplete}
        loading={completing}
        fullWidth
      />
    </>
  );
}

/** Petite cellule de spécification (label + valeur). */
function Spec({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.spec}>
      <Text style={[styles.specLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.specValue, { color: colors.foreground }]}>{value}</Text>
    </View>
  );
}

/** Cellule de statistique (valeur + label). */
function Stat({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color: colors.foreground }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

/** Formate une durée estimée à partir du nombre d'échantillons et de la fréquence. */
function formatElapsed(samples: number, rateHz: number): string {
  if (samples === 0 || rateHz <= 0) return '0:00';
  const totalSeconds = Math.floor(samples / rateHz);
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  cardTitle: {
    ...typography.subheading,
    marginBottom: spacing.sm,
  },
  cardText: {
    ...typography.callout,
    marginBottom: spacing.lg,
  },
  hint: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  scanningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  unavailableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  sensorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
  },
  sensorIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sensorInfo: {
    flex: 1,
  },
  sensorName: {
    ...typography.callout,
    fontWeight: '600',
  },
  sensorMeta: {
    ...typography.footnote,
    marginTop: 2,
  },
  specGrid: {
    flexDirection: 'row',
    gap: spacing.lg,
    paddingVertical: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginBottom: spacing.lg,
  },
  spec: {
    flex: 1,
  },
  specLabel: {
    ...typography.footnote,
  },
  specValue: {
    ...typography.callout,
    fontWeight: '600',
    marginTop: 2,
  },
  activationRow: {
    gap: spacing.sm,
  },
  activationTrack: {
    height: 12,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  activationFill: {
    height: '100%',
    borderRadius: radius.full,
  },
  activationValue: {
    ...typography.callout,
    fontWeight: '600',
  },
  lastValue: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
  },
  stat: {
    minWidth: '40%',
    flex: 1,
  },
  statValue: {
    ...typography.heading,
  },
  statLabel: {
    ...typography.footnote,
    marginTop: 2,
  },
  syncRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  sheetBackdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  sheetTitle: {
    ...typography.heading,
  },
  sheetText: {
    ...typography.callout,
  },
  sheetError: {
    ...typography.footnote,
  },
  sheetLabel: {
    ...typography.footnote,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sheetHint: {
    ...typography.footnote,
  },
  chipRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  chip: {
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipText: {
    ...typography.callout,
    fontWeight: '600',
  },
});