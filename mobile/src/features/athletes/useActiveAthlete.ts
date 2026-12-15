/**
 * F07 — contexte « athlète actif » : résout le profil consulté (athlète actif
 * ou propre profil), valide l'athlète persisté contre la liste des autorisés
 * et expose ce que consomment le sélecteur, la bannière et le tableau de bord.
 *
 * Miroir frontend : `useActiveAthleteStore` + `useAuthorizedAthletes` +
 * `validateActiveAthlete` (la logique vit dans le store, ici seulement
 * l'assemblage React).
 */

import { useEffect } from 'react';

import { useSessionStore } from '@/auth/sessionStore';
import { useActiveAthleteStore, validateActiveAthlete } from '@/stores/activeAthleteStore';

import { findOwnProfile, useAuthorizedAthletes } from './useAuthorizedAthletes';

export interface ActiveAthleteContext {
  /** ID du profil consulté : athlète actif, sinon soi, sinon `null` (compte neuf). */
  viewedAthleteId: string | null;
  /** Profil « à soi » (email = compte connecté), absent tant que la liste charge. */
  ownProfileId: string | null;
  /** Athlète partagé actuellement sélectionné, ou `null` (« moi »). */
  sharedAthleteId: string | null;
  /** `true` quand les données consultées ne sont pas les siennes. */
  viewingShared: boolean;
  isLoading: boolean;
  isError: boolean;
  /** Erreur de chargement de la liste des sportifs autorisés (sinon `null`). */
  error: Error | null;
  refetch: () => void;
}

export function useActiveAthlete(): ActiveAthleteContext {
  const user = useSessionStore((s) => s.user);
  const activeAthleteId = useActiveAthleteStore((s) => s.activeAthleteId);
  const athletesQuery = useAuthorizedAthletes();

  // Athlète persisté plus autorisé (partage révoqué, autre session) :
  // retour sur soi (miroir du frontend — validation au chargement).
  useEffect(() => {
    if (athletesQuery.data) {
      validateActiveAthlete(athletesQuery.data.map((athlete) => athlete.id));
    }
  }, [athletesQuery.data]);

  const ownProfile = findOwnProfile(athletesQuery.data ?? [], user?.email);
  // L'athlète actif n'existe que s'il est dans la liste autorisée (sinon la
  // validation l'aura remis à null au prochain rendu).
  const sharedAthlete =
    activeAthleteId !== null && activeAthleteId !== ownProfile?.id
      ? (athletesQuery.data?.find((athlete) => athlete.id === activeAthleteId) ?? null)
      : null;

  return {
    viewedAthleteId: sharedAthlete?.id ?? ownProfile?.id ?? null,
    ownProfileId: ownProfile?.id ?? null,
    sharedAthleteId: sharedAthlete?.id ?? null,
    viewingShared: sharedAthlete !== null,
    isLoading: athletesQuery.isPending,
    isError: athletesQuery.isError,
    error: athletesQuery.error ?? null,
    refetch: () => void athletesQuery.refetch(),
  };
}