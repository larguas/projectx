/*
 * max17048.h — wrapper fin autour du driver fuel_gauge mainline
 * (drivers/fuel_gauge/max17048/, CONFIG_MAX17048).
 *
 * Le driver mainline `maxim,max17048` expose l'API standard
 * `fuel_gauge_get_prop()` ; ce wrapper centralise la recherche du device
 * et fournit les deux mesures dont a besoin le firmware :
 *   - charge relative (%) → service BAS (bluetooth)
 *   - tension (µV)       → diagnostic / events
 *
 * Le MAX17048 est une jauge simple (modèle OCI) : pas de calibration
 * logicielle nécessaire ; précision ±3 % typ. (datasheet Maxim).
 */

#ifndef MYOX_DRIVER_MAX17048_H_
#define MYOX_DRIVER_MAX17048_H_

#include <stdbool.h>
#include <stdint.h>
#include <zephyr/device.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Récupère le device fuel_gauge (unique instance attendue).
 * Retour : pointeur ou NULL si absent/non prêt. */
const struct device *max17048_get(void);

/* Charge relative en % (0–100). `*pct` mis à jour si succès.
 * Retour : 0 ou errno négatif. */
int max17048_get_soc_pct(int *pct);

/* Tension de la batterie en µV. `*uv` mis à jour si succès.
 * Retour : 0 ou errno négatif. */
int max17048_get_voltage_uv(int32_t *uv);

/* Vrai si le device est présent et prêt (sinon le firmware dégrade :
 * BAS non alimenté, pas de crash). */
bool max17048_available(void);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_DRIVER_MAX17048_H_ */
