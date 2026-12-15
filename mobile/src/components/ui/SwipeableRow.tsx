import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * SwipeableRow — ligne à actions balayables (convention iOS : on fait glisser
 * la ligne vers la gauche, les actions apparaissent à droite).
 *
 * Implémentation PURE React Native (PanResponder + Animated) — aucune
 * dépendance gesture native à initialiser, comportement maîtrisé :
 * - capture uniquement si l'intention est horizontale (|dx| > |dy|, seuil 12) ;
 * - ouverture par palier : relâché au-delà de 40 % de la largeur des actions ;
 * - une seule ligne ouverte à la fois (registry module : ouvrir une ligne en
 *   referme les autres — comportement iOS) ;
 * - ligne ouverte : tap sur le contenu = fermeture (couche transparente),
 *   tap sur une action = son onPress puis fermeture.
 *
 * Le kit UI reste sans i18n : le libellé d'accessibilité de la couche de
 * fermeture est fourni par l'hôte (`closeLabel`).
 */

export interface SwipeAction {
  /** Clé stable (React). */
  key: string;
  /** Libellé sous l'icône (i18n fourni par l'hôte). */
  label: string;
  /** Icône (nœud Ionicons typique). */
  icon: ReactNode;
  /** Ton : `destructive` = fond rouge (suppression). Défaut : fond neutre. */
  tone?: 'default' | 'destructive';
  onPress: () => void;
}

export interface SwipeableRowProps {
  children: ReactNode;
  /** Actions révélées par le balayage (dans l'ordre d'affichage, de gauche à droite). */
  actions: SwipeAction[];
  /** Largeur de chaque bouton d'action (pt). */
  actionWidth?: number;
  /** Libellé d'accessibilité de la couche « fermer les actions ». */
  closeLabel: string;
  /**
   * Style du conteneur (ex. espacement vertical entre les lignes d'une liste).
   * L'espacement vit ICI et non sur la carte enfant : la rangée d'actions
   * couvre exactement la hauteur du contenu, sans déborder dans le vide.
   */
  containerStyle?: StyleProp<ViewStyle>;
}

/** Largeur par défaut d'un bouton d'action. */
const DEFAULT_ACTION_WIDTH = 76;

/** Fraction de la largeur totale franchie pour ouvrir la ligne au relâché. */
const OPEN_RATIO = 0.4;

/**
 * Registry des lignes ouvertes : ouvrir une ligne en ferme les autres
 * (miroir iOS — deux lignes ouvertes simultanément seraient illisibles).
 */
const openRows = new Set<() => void>();

function closeOtherRows(self: () => void): void {
  for (const close of openRows) {
    if (close !== self) close();
  }
}

export function SwipeableRow({
  children,
  actions,
  actionWidth = DEFAULT_ACTION_WIDTH,
  closeLabel,
  containerStyle,
}: SwipeableRowProps) {
  const { colors } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const translateX = useRef(new Animated.Value(0)).current;

  // Positions courantes synchronisées par listener (pas de __getValue()).
  const currentX = useRef(0);
  const startX = useRef(0);
  // Largeur toujours fraîche : le responder est créé UNE fois.
  const totalWidthRef = useRef(actions.length * actionWidth);
  totalWidthRef.current = actions.length * actionWidth;

  // Position courante synchronisée par listener (pas de __getValue()) —
  // cleanup obligatoire : le listener vit autant que la ligne (RN 0.88 :
  // `addListener` renvoie un id, retrait par `removeListener(id)`).
  useEffect(() => {
    const listenerId = translateX.addListener(({ value }) => {
      currentX.current = value;
    });
    return () => translateX.removeListener(listenerId);
  }, [translateX]);

  /** Fermeture immédiate (refermée par les autres lignes via le registry). */
  const closeSelf = useRef(() => {
    setIsOpen(false);
    Animated.timing(translateX, { toValue: 0, duration: 180, useNativeDriver: true }).start();
  }).current;

  const snapTo = (open: boolean) => {
    const total = totalWidthRef.current;
    setIsOpen(open);
    if (open) closeOtherRows(closeSelf);
    Animated.timing(translateX, {
      toValue: open ? -total : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  };

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_event, gesture) => {
        // Capture seulement si l'intention est franchement horizontale —
        // le défilement vertical de la liste parente reste prioritaire.
        if (Math.abs(gesture.dx) < 12 || Math.abs(gesture.dx) < Math.abs(gesture.dy)) {
          return false;
        }
        startX.current = currentX.current;
        return true;
      },
      onPanResponderMove: (_event, gesture) => {
        const next = Math.min(0, Math.max(-totalWidthRef.current, startX.current + gesture.dx));
        translateX.setValue(next);
      },
      onPanResponderRelease: () => {
        const total = totalWidthRef.current;
        if (total <= 0) return;
        snapTo(currentX.current < -total * OPEN_RATIO);
      },
      onPanResponderTerminate: () => {
        // Le scroller parent a repris la main : on snap sur la position la
        // plus proche plutôt que de laisser la ligne mi-ouverte.
        const total = totalWidthRef.current;
        if (total <= 0) return;
        snapTo(currentX.current < -total * 0.5);
      },
    })).current;

  if (actions.length === 0) {
    // Sans action, pas de balayage : le conteneur (et son espacement) suffit.
    return <View style={containerStyle}>{children}</View>;
  }

  return (
    <View {...pan.panHandlers} style={[styles.container, containerStyle]}>
      {/* Actions ancrées à droite, révélées par le glissement de la ligne.
          Elles vivent DERRIÈRE le contenu : le contenu porte `zIndex: 1` et
          un fond opaque (couleur de l'écran) — ainsi aucune pile de rendu
          (native ou web) ne peut les laisser apparaître ligne fermée, et le
          margement bas des cartes (vide entre deux lignes) est masqué. */}
      <View style={styles.actionsRow}>
        {actions.map((action) => {
          const destructive = action.tone === 'destructive';
          return (
            <Pressable
              key={action.key}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={() => {
                action.onPress();
                closeSelf();
              }}
              style={({ pressed }) => [
                styles.action,
                {
                  width: actionWidth,
                  backgroundColor: destructive ? colors.destructive : colors.muted,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              {action.icon}
              <Text
                style={[
                  styles.actionLabel,
                  { color: destructive ? colors.destructiveForeground : colors.foreground },
                ]}
                numberOfLines={1}
              >
                {action.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Animated.View
        style={[
          styles.content,
          {
            transform: [{ translateX }],
            // Fond opaque = couleur de l'écran : le contenu recouvre
            // intégralement les actions (y compris la bande de marges entre
            // deux cartes). zIndex : le contenu prime sur les actions
            // absolues, quel que soit le moteur de rendu.
            backgroundColor: colors.background,
          },
        ]}
      >
        {children}
        {/* Ligne ouverte : tap sur le contenu = fermeture des actions. */}
        {isOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={closeSelf}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // Même arrondi que les cartes (`radius.md`) : le bloc d'actions révélé
    // prolonge la forme de la carte qu'il accompagne.
    borderRadius: radius.md,
  },
  actionsRow: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    // Coins droits côté gauche (ils glissent sous la carte), coins arrondis
    // à droite avec le MÊME rayon que les cartes — la forme révélée par le
    // balayage prolonge celle de la carte. `overflow: 'hidden'` découpe le
    // bouton destructeur (dernier, à droite) dans cet arrondi.
    borderTopRightRadius: radius.md,
    borderBottomRightRadius: radius.md,
    overflow: 'hidden',
  },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  actionLabel: {
    ...typography.caption,
    fontWeight: '600',
  },
  content: {
    // Pleine largeur + zIndex : les actions (absolues) vivent derrière la
    // ligne — le contenu les recouvre toujours à l'état fermé.
    width: '100%',
    zIndex: 1,
  },
});