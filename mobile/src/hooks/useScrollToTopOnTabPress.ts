import { useEffect, type RefObject } from 'react';
import { useNavigation } from 'expo-router';

/** Conteneur défilable avec `scrollTo` (ScrollView, SectionList…). */
export interface Scrollable {
  scrollTo: (options: { y: number; animated: boolean }) => void;
}

/**
 * Conteneur défilable avec `scrollToOffset` (FlatList : les types RN 0.88
 * n'exposent PAS `scrollTo` sur l'instance FlatList — `scrollToOffset` est
 * l'équivalent pour remettre la liste à zéro).
 */
export interface OffsetScrollable {
  scrollToOffset: (options: { offset: number; animated: boolean }) => void;
}

/** Cible du retour-en-haut : ScrollView (scrollTo) ou FlatList (scrollToOffset). */
export type ScrollToTopTarget = Scrollable | OffsetScrollable;

/**
 * Remet la liste à tout en haut quand son onglet est ré-appuyé — comportement
 * natif iOS/Android « re-tap sur l'onglet courant = retour en haut », absent
 * d'Expo Router par défaut.
 *
 * `tabPress` n'existe pas dans la map d'évènements par défaut de
 * `NavigationProp` (les génériques d'expo-router sont figés) : cast
 * structurel du listener, justifié — React Navigation émet bien cet
 * évènement pour les onglets du bas (y compris quand l'onglet est déjà
 * actif, seul cas intéressant ici).
 */
export function useScrollToTopOnTabPress<T extends ScrollToTopTarget>(
  ref: RefObject<T | null>,
): void {
  const navigation = useNavigation();
  useEffect(() => {
    const remove = (
      navigation as unknown as {
        addListener: (type: string, effect: () => void) => () => void;
      }
    ).addListener('tabPress', () => {
      // Cast justifié : T est générique, le narrowing `in` n'est pas
      // possible sur un générique contraint par une union.
      const target = ref.current as ScrollToTopTarget | null;
      if (target === null || target === undefined) return;
      if ('scrollTo' in target) {
        target.scrollTo({ y: 0, animated: true });
      } else if ('scrollToOffset' in target) {
        target.scrollToOffset({ offset: 0, animated: true });
      }
    });
    return remove;
  }, [navigation, ref]);
}