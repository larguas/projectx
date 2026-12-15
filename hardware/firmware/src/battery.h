/*
 * battery.h — supervision batterie MyoX (MAX17048 → service BAS BLE)
 *
 * Un thread périodique (CONFIG_MYOX_BATTERY_POLL_S, défaut 10 s) lit la
 * charge relative et la tension via le wrapper max17048, puis publie la
 * charge dans le service BAS (`bt_bas_set_battery_level`, notify
 * automatique si un client est abonné).
 *
 * Dégradation gracieuse : si le MAX17048 est absent, le thread journalise
 * une seule fois et se met en veille longue ; pas de crash.
 */

#ifndef MYOX_BATTERY_H_
#define MYOX_BATTERY_H_

#include <stdint.h> /* int32_t (battery_last_voltage_uv) */

#ifdef __cplusplus
extern "C" {
#endif

/* Démarre le thread de supervision (appelé depuis main après l'init BT). */
void battery_start(void);

/* Dernière charge lue (%) — pour GET_STATUS sans I²C bloquant.
 * -1 si jamais lue avec succès. */
int battery_last_soc_pct(void);

/* Dernière tension lue (µV) — 0 si jamais lue avec succès. */
int32_t battery_last_voltage_uv(void);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_BATTERY_H_ */
