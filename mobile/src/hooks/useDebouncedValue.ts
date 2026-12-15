import { useEffect, useState } from 'react';

/**
 * Valeur retardée (debounce) : renvoie `value` après `delayMs` sans
 * modification. Évite de marteler l'API à chaque frappe dans une barre de
 * recherche (miroir du comportement attendu des listes filtrées).
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}