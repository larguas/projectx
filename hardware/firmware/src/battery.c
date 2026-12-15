/*
 * battery.c — voir battery.h.
 */

#include "battery.h"

#include <stdbool.h>
#include <zephyr/kernel.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/services/bas.h>
#include <zephyr/logging/log.h>

#include "drivers/max17048.h"

LOG_MODULE_REGISTER(battery, CONFIG_LOG_DEFAULT_LEVEL);

#define BATTERY_THREAD_STACK 1024
#define BATTERY_THREAD_PRIO 4 /* sous les threads de stream (6/7) */
/* Période de repli si le capteur est absent (une nouvelle tentative
 * toutes les 60 s plutôt que 10 s — évite le spam de logs I²C). */
#define BATTERY_RETRY_PERIOD_S 60

static int last_soc_pct = -1;
static int32_t last_voltage_uv;
static bool sensor_present;
static bool warned_absent;

static void battery_thread(void *p1, void *p2, void *p3)
{
	ARG_UNUSED(p1);
	ARG_UNUSED(p2);
	ARG_UNUSED(p3);

	sensor_present = max17048_available();

	while (true) {
		if (!sensor_present) {
			if (!warned_absent) {
				LOG_WRN("MAX17048 absent : BAS desactive (degradation)");
				warned_absent = true;
			}
			k_sleep(K_SECONDS(BATTERY_RETRY_PERIOD_S));
			/* Nouvelle tentative : le composant peut être
			 * réapparu (rare, mais sans coût). */
			sensor_present = max17048_available();
			continue;
		}

		int soc = -1;
		int32_t uv = 0;

		if (max17048_get_soc_pct(&soc) == 0 && soc >= 0) {
			last_soc_pct = soc;
			/* BAS : niveau 0–100 (uint8). Notify auto si abonné. */
			(void)bt_bas_set_battery_level((uint8_t)soc);
		} else {
			LOG_WRN("lecture SOC MAX17048 echouee");
		}

		if (max17048_get_voltage_uv(&uv) == 0) {
			last_voltage_uv = uv;
		}

		k_sleep(K_SECONDS(CONFIG_MYOX_BATTERY_POLL_S));
	}
}

K_THREAD_DEFINE(battery_tid, BATTERY_THREAD_STACK, battery_thread,
		NULL, NULL, NULL, BATTERY_THREAD_PRIO, 0, 0);

void battery_start(void)
{
	/* Le thread est défini via K_THREAD_DEFINE : déjà lancé au boot.
	 * Fonction conservée pour symétrie d'API (et future garde
	 * conditionnelle si le BT n'est pas actif). */
}

int battery_last_soc_pct(void)
{
	return last_soc_pct;
}

int32_t battery_last_voltage_uv(void)
{
	return last_voltage_uv;
}
