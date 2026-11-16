import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'

import { listAthletes, type AthleteProfile } from './athleteApi'

/** Taille de page demandée au backend (max 200) : le nombre d'athlètes autorisés est petit. */
const PAGE_SIZE = 200
/** Plafond de sécurité : ne pas suivre `next` indéfiniment si le backend répond mal. */
const MAX_PAGES = 5

/**
 * Sportifs autorisés (F07) : propre profil + partages actifs, agrégés sur
 * plusieurs pages. Alimente le sélecteur de la barre supérieure et la bannière
 * « vous consultez les données de… ». Les listes paginées des écrans utilisent
 * la clé `athletes.list(page)` ; celle-ci est un jeu de données distinct.
 */
export function useAuthorizedAthletes() {
  return useQuery({
    queryKey: queryKeys.athletes.authorized(),
    queryFn: async () => {
      const athletes: AthleteProfile[] = []
      let page = 1
      for (;;) {
        const data = await listAthletes(page, { pageSize: PAGE_SIZE })
        athletes.push(...data.results)
        if (!data.next || page >= MAX_PAGES) break
        page += 1
      }
      return athletes
    },
  })
}
