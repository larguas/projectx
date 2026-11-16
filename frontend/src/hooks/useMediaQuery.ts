import { useEffect, useState } from 'react'

/**
 * Valeur d'une requête CSS media (ex. « (min-width: 640px) »), réévaluée à
 * chaque changement de viewport. jsdom n'expose pas `matchMedia` : la requête
 * est alors considérée comme vraie, ce qui correspond à la mise en page
 * desktop attendue par les tests unitaires.
 */
export function useMediaQuery(query: string): boolean {
  const getMatches = () => {
    try {
      return window.matchMedia(query).matches
    } catch {
      return true
    }
  }

  const [matches, setMatches] = useState(getMatches)

  useEffect(() => {
    let media: MediaQueryList
    try {
      media = window.matchMedia(query)
    } catch {
      return // Pas de matchMedia (jsdom) : la valeur initiale suffit.
    }
    const listener = (event: MediaQueryListEvent) => setMatches(event.matches)
    setMatches(media.matches)
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [query])

  return matches
}
