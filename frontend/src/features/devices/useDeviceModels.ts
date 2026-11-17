import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'

import { listDeviceModels, type DeviceModel } from './deviceApi'

/** Plafond de sécurité : ne pas suivre `next` indéfiniment si le backend répond mal. */
const MAX_PAGES = 5

/**
 * Catalogue des modèles de capteurs (F08), agrégé sur plusieurs pages.
 * Alimente le formulaire d'enregistrement d'un capteur.
 */
export function useDeviceModels() {
  return useQuery({
    queryKey: queryKeys.devices.models(),
    queryFn: async () => {
      const models: DeviceModel[] = []
      let page = 1
      for (;;) {
        const data = await listDeviceModels(page)
        models.push(...data.results)
        if (!data.next || page >= MAX_PAGES) break
        page += 1
      }
      return models
    },
  })
}
