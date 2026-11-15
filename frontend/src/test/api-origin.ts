/**
 * Origine absolue pour les tests : le `fetch` de Node n'accepte pas d'URL
 * relatives, et MSW résout les chemins relatifs des handlers contre
 * `location.origin` (jsdom), qui ne correspondrait pas à la requête.
 */
export const TEST_API_ORIGIN = 'http://localhost'
