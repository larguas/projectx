import { athleteDisplayName } from './athleteDisplay';

/**
 * Libellé d'affichage d'un athlète : `display_name` prioritaire, repli sport,
 * puis ID tronqué (miroir des tests frontend).
 */
describe('athleteDisplayName', () => {
  it('privilégie display_name (« Prénom Nom »)', () => {
    expect(athleteDisplayName({ id: 'a1', display_name: 'Camille Dubois', sport: 'EMG' })).toBe(
      'Camille Dubois',
    );
  });

  it('ignore un display_name vide ou blanc', () => {
    expect(athleteDisplayName({ id: 'a1', display_name: '   ', sport: 'cyclisme' })).toBe(
      'cyclisme',
    );
  });

  it('retombe sur le sport puis sur l’ID tronqué', () => {
    expect(athleteDisplayName({ id: 'a1', display_name: null, sport: null })).toBe('#a1');
    expect(athleteDisplayName({ id: '123e4567-e89b', display_name: '' })).toBe('#123e4567');
  });
});