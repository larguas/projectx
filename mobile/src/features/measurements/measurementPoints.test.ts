import {
  MEASUREMENT_POINTS,
  asSide,
  markerPosition,
  pointForCode,
  pointsForView,
  sidesForChoice,
  valueKey,
} from './measurementPoints';

/**
 * Tests de la table des points de mensuration (logique pure — aucun réseau).
 *
 * Règles vérifiées (portage du frontend) : les 9 codes du catalogue backend
 * sont couverts, chaque point est marqué sur UNE vue, les points du tronc ont
 * gauche = droite, les membres sont miroirs autour de la ligne médiane, et les
 * pourcentages de marqueurs utilisent la boîte du sexe courant (les deux
 * silhouettes de la librairie n'ont pas le même viewBox).
 */

describe('MEASUREMENT_POINTS', () => {
  it('couvre exactement les 9 codes du catalogue backend', () => {
    const codes = MEASUREMENT_POINTS.map((point) => point.code);
    expect(codes).toEqual([
      'neck',
      'chest',
      'waist',
      'biceps',
      'forearm',
      'thigh',
      'wrist',
      'hip',
      'calf',
    ]);
  });

  it('répartit 7 points sur la face et 2 sur le dos', () => {
    expect(pointsForView('front')).toHaveLength(7);
    expect(pointsForView('back')).toHaveLength(2);
  });

  it('a les points du tronc avec gauche = droite (les deux sexes)', () => {
    for (const code of ['neck', 'chest', 'waist', 'hip']) {
      const point = pointForCode(code);
      expect(point).toBeDefined();
      if (point === undefined) continue;
      expect(point.male.left).toEqual(point.male.right);
      expect(point.female.left).toEqual(point.female.right);
    }
  });

  it('a les membres bilatéraux miroirs autour de la ligne médiane', () => {
    // Médianes : face homme 363 / femme 320 ; dos homme 1084 / femme 1146.
    const medians: Record<string, { male: number; female: number }> = {
      biceps: { male: 363, female: 320 },
      forearm: { male: 363, female: 320 },
      thigh: { male: 363, female: 320 },
      wrist: { male: 363, female: 320 },
      calf: { male: 1084, female: 1146 },
    };
    for (const [code, { male, female }] of Object.entries(medians)) {
      const point = pointForCode(code);
      expect(point).toBeDefined();
      if (point === undefined) continue;
      expect((point.male.left.x + point.male.right.x) / 2).toBe(male);
      expect((point.female.left.x + point.female.right.x) / 2).toBe(female);
    }
  });
});

describe('pointForCode', () => {
  it('retourne la definition d un code connu', () => {
    expect(pointForCode('biceps')?.view).toBe('front');
    expect(pointForCode('calf')?.view).toBe('back');
  });

  it('retourne undefined pour un code inconnu', () => {
    expect(pointForCode('shoulder')).toBeUndefined();
  });
});

describe('pointsForView', () => {
  it('conserve l ordre du catalogue (haut du corps vers le bas)', () => {
    expect(pointsForView('front').map((p) => p.code)).toEqual([
      'neck',
      'chest',
      'waist',
      'biceps',
      'forearm',
      'thigh',
      'wrist',
    ]);
    expect(pointsForView('back').map((p) => p.code)).toEqual(['hip', 'calf']);
  });
});

describe('markerPosition', () => {
  it('calcule les pourcentages avec la boîte HOMME face (0 0 724 1448)', () => {
    // cou : (363/724, 280/1448)
    expect(markerPosition('neck', 'male')).toEqual({ leftPct: 50.138, topPct: 19.337 });
  });

  it('calcule les pourcentages avec la boîte FEMME face (-50 -40 734 1538)', () => {
    // cou femme : ((320+50)/734, (286+40)/1538)
    expect(markerPosition('neck', 'female')).toEqual({ leftPct: 50.409, topPct: 21.196 });
  });

  it('calcule les pourcentages avec la boîte HOMME dos (724 0 724 1448)', () => {
    // hanches : ((1084-724)/724, 700/1448)
    expect(markerPosition('hip', 'male')).toEqual({ leftPct: 49.724, topPct: 48.343 });
  });

  it('différencie les côtés d un point bilatéral', () => {
    expect(markerPosition('biceps', 'male', 'right')).toEqual({ leftPct: 27.901, topPct: 30.939 });
    expect(markerPosition('biceps', 'male', 'left')).toEqual({ leftPct: 72.376, topPct: 30.939 });
  });

  it('fait retomber un bilatéral sans côté sur le DROIT (convention legacy)', () => {
    expect(markerPosition('biceps', 'male', '')).toEqual(
      markerPosition('biceps', 'male', 'right'),
    );
  });

  it('retourne null pour un code inconnu', () => {
    expect(markerPosition('nope', 'male')).toBeNull();
  });
});

describe('valueKey', () => {
  it('concatène code et côté pour les points bilatéraux', () => {
    expect(valueKey('biceps', 'left')).toBe('biceps:left');
    expect(valueKey('calf', 'right')).toBe('calf:right');
  });

  it('rend le code seul pour les points du tronc', () => {
    expect(valueKey('neck', '')).toBe('neck');
  });
});

describe('asSide', () => {
  it('conserve left/right et retombe sur "" pour le reste', () => {
    expect(asSide('left')).toBe('left');
    expect(asSide('right')).toBe('right');
    expect(asSide('up')).toBe('');
    expect(asSide(undefined)).toBe('');
  });
});

describe('sidesForChoice', () => {
  it('déroule both en gauche puis droite', () => {
    expect(sidesForChoice('both')).toEqual(['left', 'right']);
    expect(sidesForChoice('left')).toEqual(['left']);
    expect(sidesForChoice('right')).toEqual(['right']);
  });
});
