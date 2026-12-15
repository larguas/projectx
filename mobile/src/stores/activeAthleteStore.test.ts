import { useActiveAthleteStore, validateActiveAthlete } from './activeAthleteStore';

/**
 * Validation de l'athlète persisté contre la liste des sportifs autorisés
 * (partage révoqué ou autre session → retour sur « soi »).
 */
describe('validateActiveAthlete', () => {
  beforeEach(() => {
    useActiveAthleteStore.getState().setActiveAthlete(null);
  });

  it('accepte « soi » (null) sans toucher au store', () => {
    expect(validateActiveAthlete(['a1'])).toBe(true);
    expect(useActiveAthleteStore.getState().activeAthleteId).toBeNull();
  });

  it('conserve un athlète actif toujours autorisé', () => {
    useActiveAthleteStore.getState().setActiveAthlete('a2');
    expect(validateActiveAthlete(['a1', 'a2'])).toBe(true);
    expect(useActiveAthleteStore.getState().activeAthleteId).toBe('a2');
  });

  it('revient sur « soi » quand l’athlète n’est plus autorisé', () => {
    useActiveAthleteStore.getState().setActiveAthlete('a3');
    expect(validateActiveAthlete(['a1', 'a2'])).toBe(false);
    expect(useActiveAthleteStore.getState().activeAthleteId).toBeNull();
  });
});