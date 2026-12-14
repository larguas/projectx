/**
 * Tests du décodage JWT (logique pure — payload seulement, sans signature).
 */

import { decodeJwt, getTokenExpiryMs, isExpiringSoon } from './jwt';

/** Construit un JWT factice (header.payload.signature) avec un payload donné. */
function makeJwt(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `header.${encoded}.signature`;
}

describe('decodeJwt', () => {
  it('décode le payload d’un JWT valide', () => {
    const token = makeJwt({ sub: 'user-1', exp: 1900000000, jti: 'abc' });
    const payload = decodeJwt(token);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe('user-1');
    expect(payload?.exp).toBe(1900000000);
    expect(payload?.jti).toBe('abc');
  });

  it('gère le base64url (tirets et underscores)', () => {
    // Payload dont l'encodage standard contient + et / → converti en - et _.
    const value = '~~~???';
    const json = JSON.stringify({ sub: value });
    const standard = Buffer.from(json).toString('base64');
    const urlSafe = standard.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const token = `header.${urlSafe}.signature`;
    expect(token).toMatch(/[-_]/);
    expect(decodeJwt(token)?.sub).toBe(value);
  });

  it('renvoie null sur un jeton illisible', () => {
    expect(decodeJwt('')).toBeNull();
    expect(decodeJwt('sans-points')).toBeNull();
    expect(decodeJwt('header!.pas-base64!.signature')).toBeNull();
  });
});

describe('getTokenExpiryMs', () => {
  it('convertit exp (secondes) en millisecondes', () => {
    const token = makeJwt({ exp: 1900000000 });
    expect(getTokenExpiryMs(token)).toBe(1900000000 * 1000);
  });

  it('renvoie null sans claim exp ou sur jeton illisible', () => {
    expect(getTokenExpiryMs(makeJwt({ sub: 'x' }))).toBeNull();
    expect(getTokenExpiryMs('bad')).toBeNull();
  });
});

describe('isExpiringSoon', () => {
  const now = 1_900_000_000_000;

  it('vrai si le jeton expire dans la marge', () => {
    const token = makeJwt({ exp: now / 1000 + 30 }); // expire dans 30 s
    expect(isExpiringSoon(token, 60_000, now)).toBe(true);
  });

  it('faux si le jeton dure au-delà de la marge', () => {
    const token = makeJwt({ exp: now / 1000 + 3600 }); // expire dans 1 h
    expect(isExpiringSoon(token, 60_000, now)).toBe(false);
  });

  it('vrai par prudence si le jeton est illisible', () => {
    expect(isExpiringSoon('bad', 60_000, now)).toBe(true);
  });
});