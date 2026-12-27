import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { Button } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';

import type { RestTimerApi } from './useRestTimer';

/** Incrément des boutons d'ajustement de la cible (secondes). */
const ADJUST_STEP = 15;

/** Horloge `mm:ss` (le repos ne dépasse jamais une heure). */
function formatClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

interface RestTimerBarProps {
  timer: RestTimerApi;
  /**
   * « Fin du repos » : arrêté du minuteur par le lecteur (capture du temps de
   * repos réellement pris avant la série suivante). Absent → arrêt simple.
   */
  onStopRest?: () => void;
}

/**
 * Bandeau de repos entre les séries (lecteur guidé) — portage mobile de
 * `RestTimerBar.tsx` du frontend. Comptage MONTANT : l'horloge part de 0 et
 * compte, la cible prescrite est affichée à côté (« cible 02:30 ») ; une fois
 * atteinte, l'horloge continue et les secondes au-delà s'affichent à côté
 * (« +15 s ») avec un surlignage « Prêt ! ». Ajustement ±15 s de la cible,
 * pause / reprise, et « Fin du repos » pour arrêter avant la prescription.
 * Masqué quand le minuteur est à l'arrêt.
 */
export function RestTimerBar({ timer, onStopRest }: RestTimerBarProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  if (timer.status === 'idle') return null;

  const reached = timer.reached;

  return (
    <View
      testID="rest-timer"
      accessibilityRole="timer"
      style={[
        styles.container,
        {
          borderColor: reached ? withAlpha(colors.volt, 0.4) : colors.border,
          backgroundColor: reached ? withAlpha(colors.volt, 0.1) : colors.card,
        },
      ]}
    >
      <View style={styles.infoRow}>
        <Text style={[styles.label, { color: colors.mutedForeground }]}>
          {reached ? t('sessionRun.rest.ready') : t('sessionRun.rest.label')}
        </Text>
        <Text style={[styles.clock, { color: colors.foreground }]}>{formatClock(timer.elapsed)}</Text>
        {timer.target > 0 ? (
          <Text style={[styles.target, { color: colors.mutedForeground }]}>
            {t('sessionRun.rest.target', { time: formatClock(timer.target) })}
          </Text>
        ) : null}
        {reached && timer.overtime > 0 ? (
          <Text testID="rest-overtime" style={[styles.overtime, { color: colors.mutedForeground }]}>
            {t('sessionRun.rest.overtime', { n: timer.overtime })}
          </Text>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Button
          title={t('sessionRun.rest.minus')}
          variant="secondary"
          size="sm"
          accessibilityLabel={t('sessionRun.rest.minusAria')}
          disabled={timer.target <= 0}
          onPress={() => timer.adjustTarget(-ADJUST_STEP)}
        />
        <Button
          title={t('sessionRun.rest.plus')}
          variant="secondary"
          size="sm"
          accessibilityLabel={t('sessionRun.rest.plusAria')}
          onPress={() => timer.adjustTarget(ADJUST_STEP)}
        />
        {timer.status === 'running' ? (
          <Button
            title={t('sessionRun.rest.pause')}
            variant="secondary"
            size="sm"
            icon={<Ionicons name="pause" size={14} color={colors.foreground} />}
            onPress={timer.pause}
          />
        ) : null}
        {timer.status === 'paused' ? (
          <Button
            title={t('sessionRun.rest.resume')}
            variant="secondary"
            size="sm"
            icon={<Ionicons name="play" size={14} color={colors.foreground} />}
            onPress={timer.resume}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={onStopRest ?? timer.stop}
          hitSlop={8}
          style={styles.stopButton}
        >
          <Ionicons name="stop" size={14} color={colors.mutedForeground} />
          <Text style={[styles.stopText, { color: colors.mutedForeground }]}>
            {t('sessionRun.rest.stop')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: spacing.sm + 4,
  },
  label: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    fontWeight: '600',
  },
  clock: {
    fontSize: 34,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.5,
  },
  target: {
    ...typography.caption,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  overtime: {
    ...typography.callout,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  stopButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  stopText: {
    ...typography.caption,
  },
});