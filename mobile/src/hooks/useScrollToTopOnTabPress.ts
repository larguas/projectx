import { useEffect, type RefObject } from 'react';
import { useNavigation } from 'expo-router';

/** Conteneur défilable avec `scrollTo` (ScrollView, FlatList, SectionList…). */
export interface Scrollable {
  scrollTo: (options: { y: number; animated: boolean }) => void;
}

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
export function useScrollToTopOnTabPress<T extends Scrollable>(ref: RefObject<T | null>): void {
  const navigation = useNavigation();
  useEffect(() => {
    const remove = (
      navigation as unknown as {
        addListener: (type: string, effect: () => void) => () => void;
      }
    ).addListener('tabPress', () => {
      ref.current?.scrollTo({ y: 0, animated: true });
    });
    return remove;
  }, [navigation, ref]);
}