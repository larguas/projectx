import { useCallback, useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
  type ImageStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { env } from '@/lib/env';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';

import { resolveMediaUrl } from './exerciseApi';

/**
 * Média d'un exercice (miroir de `ExerciseThumbnail.tsx` du frontend, adapté
 * RN) : boucle d'animation en lecture continue quand elle existe
 * (`animation_url`, muette — comme sur le frontend), photo originale sinon
 * (`image_url`), placeholder neutre (haltère) quand l'exercice n'a aucun
 * média — aucune image inventée. Si la démo échoue au chargement (serveur
 * injoignable, fichier corrompu), on retombe sur la photo puis le
 * placeholder.
 *
 * Les URLs du backend sont relatives (`/media/...`) : résolues contre
 * l'origine de l'API via `resolveMediaUrl`.
 */

export interface ExerciseMediaProps {
  /** URL de la boucle d'animation (`animation_url`), ou `null`. */
  animationUrl?: string | null;
  /** URL de la photo (`image_url`), ou `null`. */
  imageUrl?: string | null;
  /** Nom de l'exercice (libellé d'accessibilité). */
  name: string;
  /** Style du conteneur (dimensionné par l'appelant). */
  style?: StyleProp<ViewStyle>;
  /** Ajustement de la photo/vidéo dans le conteneur. */
  contentFit?: 'cover' | 'contain';
}

export function ExerciseMedia({
  animationUrl,
  imageUrl,
  name,
  style,
  contentFit = 'cover',
}: ExerciseMediaProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const label = t('exercises.detail.imageAlt', { name });
  // Échec de chargement de la démo (serveur injoignable, fichier corrompu…) :
  // on retombe sur la photo originale, puis sur le placeholder.
  const [videoFailed, setVideoFailed] = useState(false);
  const handleVideoError = useCallback(() => setVideoFailed(true), []);

  const animationUri = animationUrl
    ? resolveMediaUrl(animationUrl, env.apiBaseUrl)
    : null;
  const imageUri = imageUrl ? resolveMediaUrl(imageUrl, env.apiBaseUrl) : null;

  if (animationUri && !videoFailed) {
    return (
      <LoopVideo
        uri={animationUri}
        label={label}
        style={style}
        contentFit={contentFit}
        onError={handleVideoError}
      />
    );
  }

  if (imageUri) {
    return (
      <Image
        source={{ uri: imageUri }}
        // Le style partagé est un ViewStyle ; expo-image attend un
        // ImageStyle — les clés utilisées (dimension, rayon, overflow)
        // sont compatibles, le cast est sûr.
        style={[styles.base, style] as StyleProp<ImageStyle>}
        contentFit={contentFit}
        transition={200}
        accessibilityLabel={label}
      />
    );
  }

  // Placeholder neutre : aucun média fourni par le backend, ou démo en échec.
  return (
    <View
      style={[
        styles.base,
        styles.placeholder,
        { backgroundColor: colors.muted, borderColor: colors.border },
        style,
      ]}
      accessibilityLabel={label}
    >
      <Ionicons name="barbell-outline" size={28} color={colors.mutedForeground} />
    </View>
  );
}

/** Boucle muette en lecture continue (démo d'exercice). */
function LoopVideo({
  uri,
  label,
  style,
  contentFit,
  onError,
}: {
  uri: string;
  label: string;
  style?: StyleProp<ViewStyle>;
  contentFit: 'cover' | 'contain';
  /** Notifie un échec de chargement (l'appelant retombe sur la photo). */
  onError?: () => void;
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });

  // Lecture automatique à la monte (les démos d'exercices se lisent seules).
  // `play()` est synchrone (retourne `void`) : aucune promesse à rattraper.
  useEffect(() => {
    player.play();
  }, [player]);

  // Signalement des erreurs : si la source ne peut être lue (serveur
  // injoignable, fichier corrompu…), le player passe au statut `error` —
  // l'appelant retombe alors sur la photo, puis sur le placeholder.
  useEffect(() => {
    if (!onError) {
      return;
    }
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') {
        onError();
      }
    });
    return () => subscription.remove();
  }, [player, onError]);

  return (
    <VideoView
      player={player}
      style={[styles.base, style]}
      contentFit={contentFit}
      nativeControls={false}
      accessibilityLabel={label}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    overflow: 'hidden',
    borderRadius: radius.md,
    backgroundColor: 'transparent',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});