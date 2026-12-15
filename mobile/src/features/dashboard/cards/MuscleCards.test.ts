import { topBalanceMuscles } from './MuscleCards';
import type { components } from '@/api/schema';

// expo-router embarque la pile native (indisponible sous Jest) ; ces tests
// ne couvrent que le tri pur `topBalanceMuscles`, le routeur est mocké.
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

type AthleteSummaryMuscle = components['schemas']['AthleteSummaryMuscle'];

/** Fabrique un muscle de test. */
function muscle(
  code: string,
  value: number,
  asymmetryPct: number | null,
): AthleteSummaryMuscle {
  return {
    code,
    name: code,
    group_code: 'thigh',
    group_name: 'Cuisse',
    body_region: 'lower_limb',
    value,
    sides: { left: value, right: value },
    asymmetry_pct: asymmetryPct,
  };
}

/** Tests du tri « top N » de la carte d'équilibre (portage du frontend). */

describe('topBalanceMuscles', () => {
  const muscles = [
    muscle('a', 10, 5),
    muscle('b', 30, 40),
    muscle('c', 20, null),
    muscle('d', 50, 15),
  ];

  it('priorise les muscles avec asymétrie, tri décroissant', () => {
    const top = topBalanceMuscles(muscles, 3);
    expect(top.map((m) => m.code)).toEqual(['b', 'd', 'a']);
  });

  it('sans aucune asymétrie : tri par valeur décroissante', () => {
    const noAsym = [muscle('x', 10, null), muscle('y', 42, null), muscle('z', 7, null)];
    const top = topBalanceMuscles(noAsym, 2);
    expect(top.map((m) => m.code)).toEqual(['y', 'x']);
  });

  it('limite respectée', () => {
    expect(topBalanceMuscles(muscles, 2)).toHaveLength(2);
    expect(topBalanceMuscles([], 3)).toHaveLength(0);
  });

  it('ne mute pas le tableau source', () => {
    const source = [muscle('a', 1, null), muscle('b', 2, 30)];
    topBalanceMuscles(source, 2);
    expect(source.map((m) => m.code)).toEqual(['a', 'b']);
  });
});