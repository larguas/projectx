/*
 * main.c — application firmware capteur MyoX (nRF52840)
 *
 * Séquence de démarrage :
 *   1. nom GAP dynamique MYOX-<6 hex> (ID FICR — SENSOR-WIRE §1.1) ;
 *   2. initialisation des sous-sys : pipeline EMG, flux IMU, logger,
 *      batterie, serveur GATT (callback CTRL → ctrl.c) ;
 *   3. démarrage du contrôleur BLE + publicité.
 *
 * Les threads (emg, stream_tx, logger, batterie, download) sont définis
 * via K_THREAD_DEFINE dans leurs modules : ils tournent dès le boot et
 * attendent leur sémaphore/file respective. L'acquisition ne démarre
 * qu'à la commande CTRL START_ACQ (FSM IDLE → ACQUIRING — ctrl.c).
 *
 * Dégradation gracieuse : chaque périphérique absent (ADS1299, LSM6DSO
 * sans module hal_st, NAND, MAX17048) désactive son flux sans empêcher
 * le démarrage — voir README § « Dégradation ».
 */

#include <stdio.h>
#include <zephyr/kernel.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/logging/log.h>

#include <hal/nrf_ficr.h>

#include "battery.h"
#include "ctrl.h"
#include "emg_pipeline.h"
#include "gatt_server.h"
#include "imu_stream.h"
#include "logger.h"

LOG_MODULE_REGISTER(myox_main, CONFIG_LOG_DEFAULT_LEVEL);

/* -------------------------------------------------------------------------- */
/* Nom GAP : MYOX-<6 hex>                                                        */
/* -------------------------------------------------------------------------- */

/* Suffixe déterministe dérivé de l'identifiant série FICR du nRF52840
 * (DEVICEID[0] et DEVICEID[1], 32 bits chacun). Combinaison retenue :
 * XOR des deux moitiés — à figer phase 4 (documenté README). */
static void build_gap_name(char *buf, size_t buf_size)
{
	uint32_t id0 = nrf_ficr_deviceid_get(NRF_FICR, 0);
	uint32_t id1 = nrf_ficr_deviceid_get(NRF_FICR, 1);
	uint32_t suffix = (id0 ^ id1) & 0xFFFFFFu;

	snprintf(buf, buf_size, "%s-%06X", CONFIG_MYOX_GAP_NAME_PREFIX, suffix);
}

/* -------------------------------------------------------------------------- */
/* Initialisation                                                               */
/* -------------------------------------------------------------------------- */

static int subsystems_init(void)
{
	int err;

	/* 1. File des flux capteurs : définie dans gatt_server.c. */

	/* 2. Pipeline EMG (ADS1299) — dégradation gracieuse si absent. */
	err = emg_pipeline_init(&myox_stream_q);
	if (err != 0) {
		LOG_ERR("emg_pipeline_init: %d", err);
		/* Non bloquant : le reste démarre quand même. */
	}

	/* 3. Flux IMU (LSM6DSO) — idem. */
	err = imu_stream_init(&myox_stream_q);
	if (err != 0) {
		LOG_ERR("imu_stream_init: %d", err);
	}

	/* 4. Logger (littlefs/NAND) — non bloquant. */
	err = logger_init();
	if (err != 0) {
		LOG_WRN("logger indisponible (%d) : LOGGING désactivé", err);
	}

	/* 5. Batterie (thread K_THREAD_DEFINE : déjà lancé). */
	battery_start();

	/* 6. Callback CTRL → FSM. */
	myox_gatt_set_ctrl_cb(ctrl_handle_write);

	return 0;
}

int main(void)
{
	char gap_name[CONFIG_BT_DEVICE_NAME_MAX + 1];
	int err;

	LOG_INF("MyoX firmware démarre (%s)", CONFIG_MYOX_GAP_NAME_PREFIX);

	/* 1. Nom GAP avant bt_enable (bt_set_name exige l'identité). */
	build_gap_name(gap_name, sizeof(gap_name));
	err = bt_set_name(gap_name);
	if (err != 0) {
		LOG_ERR("bt_set_name('%s'): %d", gap_name, err);
		/* On continue avec le nom par défaut. */
	} else {
		LOG_INF("nom GAP : %s", gap_name);
	}

	/* 2. Contrôleur BLE. */
	err = bt_enable(NULL);
	if (err != 0) {
		LOG_ERR("bt_enable: %d", err);
		return 0; /* le firmware continue sans BLE (diagnostic) */
	}

	LOG_INF("BLE prêt");

	/* 3. Sous-systèmes capteurs + callback CTRL. */
	subsystems_init();

	/* 4. Publicité (nom complet + UUID du service custom). */
	err = myox_gatt_start_advertising(gap_name);
	if (err != 0) {
		LOG_ERR("advertising: %d", err);
	}

	LOG_INF("initialisation terminée");

	return 0;
}
