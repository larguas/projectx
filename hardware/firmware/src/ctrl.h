/*
 * ctrl.h — machine à états + parsing des commandes CTRL
 *
 * FSM (ARCHITECTURE.md §6) :
 *
 *   IDLE ──START_ACQ──▶ ACQUIRING ──START_LOG──▶ LOGGING
 *    ▲                      │  ▲                    │
 *    └──────STOP_ACQ────────┘  └──────STOP_LOG──────┘
 *
 *   - IDLE      : aucun flux ; seules SET_TIME / GET_STATUS / START_ACQ.
 *   - ACQUIRING : EMG + IMU en streaming BLE (notify).
 *   - LOGGING   : idem ACQUIRING + écriture NAND de chaque trame.
 *
 * Les commandes arrivent via le callback CTRL du serveur GATT
 * (gatt_server.c) : 1er octet = code (SENSOR-WIRE §5), paramètres
 * ensuite. Chaque commande reçoit un accusé (trame type = code,
 * payload = statut + données spécifiques — layout à figer phase 4).
 *
 * GET_STATUS répond par une trame STATUS (type 0x20) en indicate sur
 * CTRL — choix d'implémentation à valider phase 4.
 */

#ifndef MYOX_CTRL_H_
#define MYOX_CTRL_H_

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* États de la FSM. */
enum myox_fsm {
	MYOX_FSM_IDLE = 0,
	MYOX_FSM_ACQUIRING,
	MYOX_FSM_LOGGING,
};

/* Drapeaux d'erreur (payload STATUS / EVENT). */
#define MYOX_ERR_EMG_ABSENT (1u << 0) /* ADS1299 absent/non prêt */
#define MYOX_ERR_IMU_ABSENT (1u << 1) /* LSM6DSO absent (module ST) */
#define MYOX_ERR_LOG_ABSENT (1u << 2) /* NAND/littlefs indisponible */
#define MYOX_ERR_BATT_ABSENT (1u << 3) /* MAX17048 absent */

/* Point d'entrée : traite une écriture CTRL brute (payload = code +
 * paramètres). Appelée en contexte callback GATT : ne pas bloquer —
 * les commandes longues (START_DOWNLOAD) sont déléguées à un thread. */
void ctrl_handle_write(const uint8_t *data, uint16_t len);

/* État courant (diagnostic / STATUS). */
enum myox_fsm ctrl_fsm(void);

/* Masque d'acquisition courant (bit0 EMG ch1, bit1 EMG ch2, bit2 IMU). */
uint8_t ctrl_acq_mask(void);

/* Drapeaux d'erreur cumulés. */
uint32_t ctrl_err_flags(void);

/* Démarre le thread de download LOG_CHUNK (commande 0x08).
 * `offset`/`length` en octets du fichier de log. Retour : 0 ou errno. */
int ctrl_start_download(uint32_t offset, uint32_t length);

/* Arrête le download en cours (commande 0x09). */
int ctrl_stop_download(void);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_CTRL_H_ */
