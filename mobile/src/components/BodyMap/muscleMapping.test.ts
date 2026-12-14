import {
  buildBodyPartData,
  groupForSlugInView,
  intensityIndex,
  measuredSides,
  resolveMuscleFill,
  slugsForGroup,
  trendDirection,
} from './muscleMapping';

/**
 * Tests du mapping corps ↔ groupes musculaires (portage F13). Logique pure :
 * intensité, découpe G/D, entrées de rendu, tendances.
 */

describe('slugsForGroup / groupForSlugInView', () => {
  it('mappe les groupes backend vers les slugs anatomiques (face)', () => {
    expect(slugsForGroup('chest', 'front')).toEqual(['chest']);
    expect(slugsForGroup('abdomen', 'front')).toEqual(['abs', 'obliques']);
    expect(slugsForGroup('thigh', 'front')).toEqual(['quadriceps']);
    // Groupe absent de la vue face.
    expect(slugsForGroup('calf', 'front')).toEqual([]);
  });

  it('mappe les groupes backend vers les slugs anatomiques (dos)', () => {
    expect(slugsForGroup('back', 'back')).toEqual(['upper-back', 'lower-back', 'trapezius']);
    expect(slugsForGroup('glutes', 'back')).toEqual(['gluteal']);
    expect(slugsForGroup('upper_arm', 'back')).toEqual(['triceps']);
  });

  it('mapping inverse slug → groupe, null si non mappé', () => {
    expect(groupForSlugInView('front', 'chest')).toBe('chest');
    expect(groupForSlugInView('back', 'hamstring')).toBe('thigh');
    // Slugs non couverts par les 10 groupes.
    expect(groupForSlugInView('front', 'knees')).toBeNull();
    expect(groupForSlugInView('front', 'head')).toBeNull();
  });

  it('code inconnu → liste vide', () => {
    expect(slugsForGroup('inconnu', 'front')).toEqual([]);
  });
});

describe('intensityIndex', () => {
  it('répartit le ratio valeur/max sur 5 crans (1-based)', () => {
    expect(intensityIndex(10, 100)).toBe(1); // 0.1 → ceil(0.5) = 1
    expect(intensityIndex(50, 100)).toBe(3); // 0.5 → ceil(2.5) = 3
    expect(intensityIndex(100, 100)).toBe(5); // 1 → ceil(5) = 5
    expect(intensityIndex(200, 100)).toBe(5); // borné à 5
  });

  it('null sans activité ou sans base', () => {
    expect(intensityIndex(0, 100)).toBeNull();
    expect(intensityIndex(-5, 100)).toBeNull();
    expect(intensityIndex(10, 0)).toBeNull();
    expect(intensityIndex(10, NaN)).toBeNull();
  });
});

describe('measuredSides', () => {
  const muscles = [
    { group_code: 'thigh', sides: { left: 12, right: null } },
    { group_code: 'thigh', sides: { left: null, right: 8 } },
    { group_code: 'chest', sides: { left: null, right: null } },
  ];

  it('détecte les côtés mesurés par groupe', () => {
    expect(measuredSides(muscles, 'thigh')).toBe('both');
    expect(measuredSides([muscles[0]!], 'thigh')).toBe('left');
    expect(measuredSides([muscles[2]!], 'chest')).toBe('none');
    expect(measuredSides([], 'chest')).toBe('none');
  });
});

describe('buildBodyPartData', () => {
  const groups = [
    { code: 'chest', value: 100 },
    { code: 'thigh', value: 40 },
    { code: 'calf', value: 0 },
  ];

  it('émet une entrée par slug mappé avec intensité', () => {
    const entries = buildBodyPartData('front', groups, []);
    const chest = entries.find((e) => e.slug === 'chest');
    expect(chest).toMatchObject({ groupCode: 'chest', intensity: 5 });
    const quads = entries.find((e) => e.slug === 'quadriceps');
    expect(quads).toMatchObject({ groupCode: 'thigh', intensity: 2 });
    // Groupe à zéro : aucune entrée.
    expect(entries.some((e) => e.groupCode === 'calf')).toBe(false);
  });

  it('zone ciblée sans donnée : émise quand même (accent visible)', () => {
    // calf n'existe qu'en vue dos (slugs « calves ») : la zone ciblée y est
    // émise même sans donnée ; en vue face, aucun slug → aucune entrée.
    const entries = buildBodyPartData('back', groups, [], 'calf');
    const calves = entries.find((e) => e.slug === 'calves');
    expect(calves).toMatchObject({ groupCode: 'calf', active: true });
    expect(calves?.intensity).toBeUndefined();
    // En vue face, « calves » n'existe pas : aucune entrée pour ce groupe.
    const frontEntries = buildBodyPartData('front', groups, [], 'calf');
    expect(frontEntries.some((e) => e.groupCode === 'calf')).toBe(false);
  });

  it('découpe G/D : side présent si un seul côté mesuré', () => {
    const muscles = [{ group_code: 'chest', sides: { left: 5, right: null } }];
    const entries = buildBodyPartData('front', groups, muscles);
    expect(entries.find((e) => e.slug === 'chest')?.side).toBe('left');
  });

  it('vue dos : seuls les slugs du dos sont émis', () => {
    const entries = buildBodyPartData('back', groups, []);
    // chest/calf absents du dos ; thigh → hamstring.
    expect(entries.some((e) => e.slug === 'chest')).toBe(false);
    expect(entries.find((e) => e.slug === 'hamstring')?.groupCode).toBe('thigh');
  });
});

describe('trendDirection', () => {
  it('compare ancien → récent', () => {
    expect(trendDirection([{ value: 10 }, { value: 20 }])).toBe('up');
    expect(trendDirection([{ value: 20 }, { value: 10 }])).toBe('down');
    expect(trendDirection([{ value: 10 }, { value: 10 }])).toBe('flat');
  });

  it('null si série trop courte ou sans base', () => {
    expect(trendDirection([])).toBeNull();
    expect(trendDirection([{ value: 10 }])).toBeNull();
    expect(trendDirection([{ value: 0 }, { value: 10 }])).toBeNull();
  });
});

describe('resolveMuscleFill', () => {
  const palette = ['c1', 'c2', 'c3', 'c4', 'c5'];

  it('priorité : accent (zone ciblée) > intensité > défaut', () => {
    expect(
      resolveMuscleFill({ slug: 'chest', groupCode: 'chest', active: true, intensity: 3 }, palette, 'ACC', 'DEF', 'left'),
    ).toBe('ACC');
    expect(
      resolveMuscleFill({ slug: 'chest', groupCode: 'chest', intensity: 3 }, palette, 'ACC', 'DEF', 'left'),
    ).toBe('c3');
    expect(resolveMuscleFill(undefined, palette, 'ACC', 'DEF', 'left')).toBe('DEF');
    expect(
      resolveMuscleFill({ slug: 'chest', groupCode: 'chest' }, palette, 'ACC', 'DEF', 'left'),
    ).toBe('DEF');
  });

  it('côté non mesuré reste en défaut ; paths communs toujours colorés', () => {
    const entry = { slug: 'chest', groupCode: 'chest', intensity: 2, side: 'left' as const };
    expect(resolveMuscleFill(entry, palette, 'ACC', 'DEF', 'left')).toBe('c2');
    expect(resolveMuscleFill(entry, palette, 'ACC', 'DEF', 'right')).toBe('DEF');
    expect(resolveMuscleFill(entry, palette, 'ACC', 'DEF', 'common')).toBe('c2');
  });
});