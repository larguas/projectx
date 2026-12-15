/*
 * gatt_server.h — serveur GATT MyoX + horloge capteur + émission wire
 *
 * UUIDs FIGÉS (SENSOR-WIRE.md §1.1 — recopiés à l'identique dans
 * app.overlay/README, ne pas modifier) :
 *
 *   Service custom      37129cba-cf19-43c7-b9d3-5e9447bec753
 *   ├ EMG_NOTIFY        8a4758ac-1402-4c06-89b7-7c6b3796ec29  (notify)
 *   ├ IMU_NOTIFY        0e25e2e1-8626-440c-b6ea-a55d4f8e4dec  (notify)
 *   ├ LOG_NOTIFY        58f0d856-75f3-4ba8-bd93-080a7a46ccc1  (notify)
 *   └ CTRL              0bcda5bb-bb42-41de-9ab2-f5bfab65aeac  (write + indicate)
 *
 * Ce module possède :
 *   - l'horloge capteur `ts` (µs, rebouclage u32 ≈ 71,6 min, recalée par
 *     SET_TIME — SENSOR-WIRE §4.3) ;
 *   - les compteurs de séquence par type (§4.1) ;
 *   - la construction des trames wire et leur notification ;
 *   - le thread `stream_tx_thread` qui draine la file k_msgq des flux
 *     capteurs (EMG/IMU), notifie les caractéristiques abonnées et
 *     réinjecte chaque trame dans le logger quand l'état est LOGGING.
 *
 * Les écritures CTRL sont transmises au module ctrl via le callback
 * enregistré par myox_gatt_set_ctrl_cb().
 */

#ifndef MYOX_GATT_SERVER_H_
#define MYOX_GATT_SERVER_H_

#include <stdbool.h>
#include <stdint.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/kernel.h>

#include "wire.h"

#ifdef __cplusplus
extern "C" {
#endif

/* UUIDs 128 bits figés — encodés via BT_UUID_128_ENCODE (ordre
 * w32, w16, w16, w16, w48 de la forme lisible). Utilisation :
 *   static const struct bt_uuid_128 mon_uuid = MYOX_UUID_...;
 * Ne pas modifier : contrat gelé avec les clients (SENSOR-WIRE §1.1). */
#define MYOX_UUID_SERVICE \
	BT_UUID_INIT_128(BT_UUID_128_ENCODE(0x37129cba, 0xcf19, 0x43c7, \
					    0xb9d3, 0x5e9447bec753))
#define MYOX_UUID_EMG_NOTIFY \
	BT_UUID_INIT_128(BT_UUID_128_ENCODE(0x8a4758ac, 0x1402, 0x4c06, \
					    0x89b7, 0x7c6b3796ec29))
#define MYOX_UUID_IMU_NOTIFY \
	BT_UUID_INIT_128(BT_UUID_128_ENCODE(0x0e25e2e1, 0x8626, 0x440c, \
					    0xb6ea, 0xa55d4f8e4dec))
#define MYOX_UUID_LOG_NOTIFY \
	BT_UUID_INIT_128(BT_UUID_128_ENCODE(0x58f0d856, 0x75f3, 0x4ba8, \
					    0xbd93, 0x080a7a46ccc1))
#define MYOX_UUID_CTRL \
	BT_UUID_INIT_128(BT_UUID_128_ENCODE(0x0bcda5bb, 0xbb42, 0x41de, \
					    0x9ab2, 0xf5bfab65aeac))

/* État d'abonnement par caractéristique (pour ne pas notifier dans le
 * vide — économie d'énergie et de CPU). */
enum myox_sub {
	MYOX_SUB_EMG = 0,
	MYOX_SUB_IMU,
	MYOX_SUB_LOG,
	MYOX_SUB_COUNT,
};

/* Callback de réception d'une écriture CTRL (payload brut = code +
 * paramètres, SENSOR-WIRE §5). Appelée en contexte callback GATT :
 * ne pas bloquer. */
typedef void (*myox_ctrl_cb_t)(const uint8_t *data, uint16_t len);

/* File des flux capteurs (EMG/IMU → stream_tx_thread). Définie dans
 * gatt_server.c ; les producteurs (emg_pipeline, imu_stream) la
 * reçoivent via leur fonction d'init(). */
extern struct k_msgq myox_stream_q;

/* Enregistre le handler CTRL (ctrl.c l'appelle depuis main()). */
void myox_gatt_set_ctrl_cb(myox_ctrl_cb_t cb);

/* Construit + notifie une trame data sur la caractéristique adaptée au
 * `type` (EMG_RAW → EMG_NOTIFY, IMU_* → IMU_NOTIFY, LOG_CHUNK →
 * LOG_NOTIFY). Seq et ts sont attribués ici.
 * Retour : 0 si notifiée (ou fabrication OK sans abonné), errno sinon. */
int myox_gatt_send(uint8_t type, const uint8_t *payload, uint16_t len);

/* Accusé de commande : trame type = code de la commande, payload =
 * statut (1er octet) + données spécifiques (voir ctrl.c). Indicate. */
int myox_gatt_send_ack(uint8_t cmd, const uint8_t *extra, uint16_t extra_len);

/* Indique une trame arbitraire (type inclus) sur CTRL — utilisé pour
 * les réponses STATUS (type 0x20). Séquence prise sur le compteur CTRL. */
int myox_gatt_indicate(uint8_t type, const uint8_t *payload, uint16_t len);

/* Recalage horloge (SET_TIME) : ts repart de utc_seconds*1e6 + utc_us. */
void myox_gatt_set_time(uint32_t utc_seconds, uint16_t utc_us);

/* Horloge capteur courante en µs (u32, rebouclage naturel). */
uint32_t myox_gatt_now_us(void);

/* Compteurs de séquence courants (EMG_RAW, IMU_ACC, IMU_GYRO) — pour
 * les accusés STOP_ACQ / GET_STATUS. */
void myox_gatt_get_seqs(uint32_t *emg, uint32_t *acc, uint32_t *gyro);

/* Abonnement CCC d'une caractéristique data. */
bool myox_gatt_subscribed(enum myox_sub sub);

/* Démarre l'advertissement. `gap_name` : nom GAP complet à annoncer en
 * NOM_COMPLETE (MYOX-<6 hex>, construit par main() depuis l'ID FICR —
 * CONFIG_BT_DEVICE_NAME_DYNAMIC=y, le nom n'est pas statique). Doit
 * correspondre au nom posé via bt_set_name(). Retour : 0 ou errno. */
int myox_gatt_start_advertising(const char *gap_name);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_GATT_SERVER_H_ */
