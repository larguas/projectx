/*
 * gatt_server.c — voir gatt_server.h.
 *
 * Architecture BLE :
 *   - un service custom (UUID figé) avec 4 caractéristiques ;
 *   - les caractéristiques data (EMG/IMU/LOG) : notify + CCC ;
 *   - CTRL : write (commandes) + indicate (accusés) ;
 *   - thread `stream_tx_thread` : draine la file k_msgq des flux
 *     capteurs, construit la trame wire (seq + ts), notifie, et
 *     réinjecte dans le logger si l'état est LOGGING.
 *
 * Horloge (SENSOR-WIRE §4.3) : `ts` = µs depuis la mise sous tension ou
 * le dernier SET_TIME, en u32 (rebouclage ≈ 71,6 min, géré côté client).
 * La résolution est limitée à 1 ms (k_uptime) — à affiner phase 5 si
 * besoin (Q8).
 */

#include "gatt_server.h"

#include <string.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/gatt.h>
#include <zephyr/logging/log.h>

#include "logger.h"
#include "stream.h"

LOG_MODULE_REGISTER(gatt_server, CONFIG_LOG_DEFAULT_LEVEL);

/* -------------------------------------------------------------------------- */
/* UUIDs (instance statique — pattern samples/bluetooth/peripheral)            */
/* -------------------------------------------------------------------------- */

static const struct bt_uuid_128 myox_service_uuid = MYOX_UUID_SERVICE;
static const struct bt_uuid_128 myox_emg_uuid = MYOX_UUID_EMG_NOTIFY;
static const struct bt_uuid_128 myox_imu_uuid = MYOX_UUID_IMU_NOTIFY;
static const struct bt_uuid_128 myox_log_uuid = MYOX_UUID_LOG_NOTIFY;
static const struct bt_uuid_128 myox_ctrl_uuid = MYOX_UUID_CTRL;

/* -------------------------------------------------------------------------- */
/* État interne                                                                 */
/* -------------------------------------------------------------------------- */

/* Abonnement CCC par caractéristique data. */
static volatile bool subscribed[MYOX_SUB_COUNT];

/* Horloge : décalage appliqué par SET_TIME (µs, u32 avec repli naturel).
 * ts_courant = (k_uptime_ms × 1000) + ts_offset. */
static uint32_t ts_offset_us;

/* Séquences par type de trame (§4.1). Les accusés CTRL utilisent leur
 * propre compteur (les codes 0x01–0x0A chevauchent les types data —
 * ambiguïté de la spec, à figer phase 4). */
static wire_seq_t seq_emg;
static wire_seq_t seq_acc;
static wire_seq_t seq_gyro;
static wire_seq_t seq_log;
static wire_seq_t seq_ctrl;

/* Handler CTRL (ctrl.c). */
static myox_ctrl_cb_t ctrl_cb;

/* File des flux capteurs (remplie par emg_pipeline / imu_stream,
 * drainée par stream_tx_thread ci-dessous). */
K_MSGQ_DEFINE(myox_stream_q, sizeof(struct stream_msg), STREAM_MSGQ_DEPTH, 4);

void myox_gatt_set_ctrl_cb(myox_ctrl_cb_t cb)
{
	ctrl_cb = cb;
}

void myox_gatt_set_time(uint32_t utc_seconds, uint16_t utc_us)
{
	uint32_t now_ms = (uint32_t)k_uptime_get_32();
	uint32_t now_us = now_ms * 1000u;
	uint32_t target = utc_seconds * 1000000u + utc_us;

	/* Décalage tel que ts_courant devienne `target` maintenant. */
	ts_offset_us = target - now_us;

	LOG_INF("horloge recalée : ts=%u µs (utc=%u s + %u µs)", target,
		utc_seconds, utc_us);
}

uint32_t myox_gatt_now_us(void)
{
	return (uint32_t)k_uptime_get_32() * 1000u + ts_offset_us;
}

void myox_gatt_get_seqs(uint32_t *emg, uint32_t *acc, uint32_t *gyro)
{
	if (emg) {
		*emg = seq_emg.next;
	}
	if (acc) {
		*acc = seq_acc.next;
	}
	if (gyro) {
		*gyro = seq_gyro.next;
	}
}

bool myox_gatt_subscribed(enum myox_sub sub)
{
	if (sub >= MYOX_SUB_COUNT) {
		return false;
	}

	return subscribed[sub];
}

/* -------------------------------------------------------------------------- */
/* Callbacks CCC                                                                */
/* -------------------------------------------------------------------------- */

static void ccc_changed_emg(const struct bt_gatt_attr *attr, uint16_t value)
{
	ARG_UNUSED(attr);
	subscribed[MYOX_SUB_EMG] = (value & BT_GATT_CCC_NOTIFY) != 0;
}

static void ccc_changed_imu(const struct bt_gatt_attr *attr, uint16_t value)
{
	ARG_UNUSED(attr);
	subscribed[MYOX_SUB_IMU] = (value & BT_GATT_CCC_NOTIFY) != 0;
}

static void ccc_changed_log(const struct bt_gatt_attr *attr, uint16_t value)
{
	ARG_UNUSED(attr);
	subscribed[MYOX_SUB_LOG] = (value & BT_GATT_CCC_NOTIFY) != 0;
}

/* CTRL : indication armée par le client via le CCC (R|W, voir plus bas) ;
 * sans abonnement, bt_gatt_indicate échoue proprement (-ENOTCONN). */

/* -------------------------------------------------------------------------- */
/* Réception CTRL : transfert brut au module ctrl                               */
/* -------------------------------------------------------------------------- */

static ssize_t ctrl_write(struct bt_conn *conn, const struct bt_gatt_attr *attr,
			  const void *buf, uint16_t len, uint16_t offset,
			  uint8_t flags)
{
	ARG_UNUSED(conn);
	ARG_UNUSED(attr);
	ARG_UNUSED(offset);
	ARG_UNUSED(flags);

	if (ctrl_cb != NULL && len > 0) {
		ctrl_cb((const uint8_t *)buf, len);
	}

	return len;
}

/* Les caractéristiques data sont notify-only : pas de callback de
 * lecture (la pile refuse automatiquement les lectures). */

/* -------------------------------------------------------------------------- */
/* Définition du service GATT                                                   */
/* -------------------------------------------------------------------------- */

/* Index des attributs dans `myox_svc.attrs[]` (ordre de déclaration) :
 *  0 : service primaire
 *  1/2 : EMG (déclaration/valeur), 3 : CCC
 *  4/5 : IMU, 6 : CCC
 *  7/8 : LOG, 9 : CCC
 *  10/11 : CTRL (write+indicate), 12 : CCC indicate (interne) */
#define ATTR_EMG_VALUE 2
#define ATTR_IMU_VALUE 5
#define ATTR_LOG_VALUE 8
#define ATTR_CTRL_VALUE 11

BT_GATT_SERVICE_DEFINE(myox_svc,
	BT_GATT_PRIMARY_SERVICE(&myox_service_uuid),

	/* EMG_NOTIFY — notify des trames WIRE_TYPE_EMG_RAW. */
	BT_GATT_CHARACTERISTIC(&myox_emg_uuid.uuid,
			       BT_GATT_CHRC_NOTIFY,
			       BT_GATT_PERM_READ,
			       NULL, NULL, NULL),
	BT_GATT_CCC(ccc_changed_emg, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),

	/* IMU_NOTIFY — notify des trames IMU_ACC / IMU_GYRO. */
	BT_GATT_CHARACTERISTIC(&myox_imu_uuid.uuid,
			       BT_GATT_CHRC_NOTIFY,
			       BT_GATT_PERM_READ,
			       NULL, NULL, NULL),
	BT_GATT_CCC(ccc_changed_imu, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),

	/* LOG_NOTIFY — notify des chunks LOG_CHUNK (download). */
	BT_GATT_CHARACTERISTIC(&myox_log_uuid.uuid,
			       BT_GATT_CHRC_NOTIFY,
			       BT_GATT_PERM_READ,
			       NULL, NULL, NULL),
	BT_GATT_CCC(ccc_changed_log, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),

	/* CTRL — write (commandes §5) + indicate (accusés). */
	BT_GATT_CHARACTERISTIC(&myox_ctrl_uuid.uuid,
			       BT_GATT_CHRC_WRITE | BT_GATT_CHRC_INDICATE,
			       BT_GATT_PERM_WRITE,
			       NULL, ctrl_write, NULL),
	/* CCC indicate : R|W obligatoire — c'est le client qui écrit 0x0002
	 * pour armer l'indication (pile hôte gérée ; CONFIG_BT_GATT_
	 * ENFORCE_SUBSCRIPTION=y rejette toute indication non armée). */
	BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE),
);

/* -------------------------------------------------------------------------- */
/* Émission                                                                      */
/* -------------------------------------------------------------------------- */

/* Notifie avec reprise sur saturation de la pile BLE (tampons
 * d'événements pleins : bt_gatt_notify renvoie -ENOMEM). */
static int notify_retry(const struct bt_gatt_attr *attr, const uint8_t *data,
			uint16_t len)
{
	for (int i = 0; i < 20; i++) {
		int err = bt_gatt_notify(NULL, attr, data, len);

		if (err == 0 || err != -ENOMEM) {
			return err;
		}
		k_sleep(K_MSEC(1));
	}

	return -ENOMEM;
}

/* Mappe un type de trame data → (séquence, attribut de notification).
 * Retour : 0 ou -EINVAL (type inconnu). */
static int data_route(uint8_t type, wire_seq_t **seq, const struct bt_gatt_attr **attr)
{
	switch (type) {
	case WIRE_TYPE_EMG_RAW:
		*seq = &seq_emg;
		*attr = &myox_svc.attrs[ATTR_EMG_VALUE];
		return 0;
	case WIRE_TYPE_IMU_ACC:
		*seq = &seq_acc;
		*attr = &myox_svc.attrs[ATTR_IMU_VALUE];
		return 0;
	case WIRE_TYPE_IMU_GYRO:
		*seq = &seq_gyro;
		*attr = &myox_svc.attrs[ATTR_IMU_VALUE];
		return 0;
	case WIRE_TYPE_LOG_CHUNK:
		*seq = &seq_log;
		*attr = &myox_svc.attrs[ATTR_LOG_VALUE];
		return 0;
	default:
		return -EINVAL;
	}
}

/* Construit la trame wire (seq + ts attribués ici) pour un type data.
 * `out_seq` (facultatif) reçoit la valeur de séquence utilisée — le
 * thread TX l'utilise pour logger la trame identique à celle notifiée. */
static int myox_build_frame(uint8_t type, const uint8_t *payload, uint16_t len,
			    uint8_t *buf, size_t buf_size, size_t *out_len,
			    uint32_t *out_seq)
{
	wire_seq_t *seq;
	const struct bt_gatt_attr *attr;
	int err;

	if (len > WIRE_MAX_PAYLOAD) {
		return -EINVAL;
	}

	err = data_route(type, &seq, &attr);
	if (err != 0) {
		return err;
	}

	uint32_t s = wire_seq_next(seq);

	err = wire_frame_build(buf, buf_size, type, s, myox_gatt_now_us(),
			       payload, len, out_len);
	if (err != WIRE_OK) {
		return err;
	}

	if (out_seq != NULL) {
		*out_seq = s;
	}

	return 0;
}

/* Notifie une trame déjà construite (retry sur saturation BLE).
 * Sans abonné : pas de notification (le seq est déjà consommé — trou
 * assumé côté client, §4.2 ; le client se resynchronise par seq). */
static int myox_notify_frame(uint8_t type, const uint8_t *frame, uint16_t len)
{
	const struct bt_gatt_attr *attr;
	wire_seq_t *seq;

	if (data_route(type, &seq, &attr) != 0) {
		return -EINVAL;
	}

	return notify_retry(attr, frame, len);
}

int myox_gatt_send(uint8_t type, const uint8_t *payload, uint16_t len)
{
	uint8_t frame[WIRE_MAX_FRAME];
	size_t frame_len;
	int err = myox_build_frame(type, payload, len, frame, sizeof(frame),
				   &frame_len, NULL);

	if (err != 0) {
		return err;
	}

	return myox_notify_frame(type, frame, (uint16_t)frame_len);
}

/* Paramètres + tampon de l'indication CTRL : la procédure est
 * ASYNCHRONE (gatt.h — « the parameters need to remain valid while it
 * is active », jusqu'à l'acquittement), d'où le stockage statique. Les
 * données sont de toute façon recopiées dans le PDU par bt_gatt_indicate
 * (memcpy à l'appel) ; les accusés CTRL sont sérialisés par le client
 * (une commande à la fois). */
static struct bt_gatt_indicate_params ctrl_ind_params;
static uint8_t ctrl_ind_frame[WIRE_MAX_FRAME];

int myox_gatt_indicate(uint8_t type, const uint8_t *payload, uint16_t len)
{
	size_t frame_len;
	int err;

	if (len > WIRE_MAX_PAYLOAD) {
		return -EINVAL;
	}

	err = wire_frame_build(ctrl_ind_frame, sizeof(ctrl_ind_frame), type,
			       wire_seq_next(&seq_ctrl), myox_gatt_now_us(),
			       payload, len, &frame_len);
	if (err != WIRE_OK) {
		return err;
	}

	/* Initialisation complète : uuid/func/destroy/_ref à zéro — pas de
	 * suivi d'acquittement côté firmware (un accusé perdu est
	 * retentable par le client, timeout). */
	ctrl_ind_params = (struct bt_gatt_indicate_params) {
		.attr = &myox_svc.attrs[ATTR_CTRL_VALUE],
		.data = ctrl_ind_frame,
		.len = (uint16_t)frame_len,
	};

	/* Indicate (avec acquittement) : le client sait que la commande a
	 * été traitée. Pas de reprise sur -ENOMEM ici : un accusé perdu
	 * est retentable par le client (timeout). */
	return bt_gatt_indicate(NULL, &ctrl_ind_params);
}

int myox_gatt_send_ack(uint8_t cmd, const uint8_t *extra, uint16_t extra_len)
{
	uint8_t payload[1 + WIRE_MAX_PAYLOAD];
	int err;

	if (extra_len > WIRE_MAX_PAYLOAD - 1) {
		return -EINVAL;
	}

	payload[0] = WIRE_STATUS_OK;
	if (extra_len > 0) {
		memcpy(&payload[1], extra, extra_len);
	}

	err = myox_gatt_indicate(cmd, payload, (uint16_t)(extra_len + 1));

	return err;
}

/* -------------------------------------------------------------------------- */
/* Thread de transmission : file capteurs → notify BLE + logger                 */
/* -------------------------------------------------------------------------- */

#define STREAM_TX_STACK 2048
#define STREAM_TX_PRIO 6

static void stream_tx_thread(void *p1, void *p2, void *p3)
{
	ARG_UNUSED(p1);
	ARG_UNUSED(p2);
	ARG_UNUSED(p3);

	while (true) {
		struct stream_msg msg;
		uint8_t frame[WIRE_MAX_FRAME];
		size_t frame_len;
		uint32_t seq_used;
		int err;

		if (k_msgq_get(&myox_stream_q, &msg, K_FOREVER) != 0) {
			continue;
		}

		/* Construction unique de la trame : la même image binaire
		 * part en notification BLE et, le cas échéant, dans le
		 * fichier de log (SENSOR-WIRE §6 : « même encodage que le
		 * streaming »). */
		err = myox_build_frame(msg.type, msg.payload, msg.len, frame,
				       sizeof(frame), &frame_len, &seq_used);
		if (err != 0) {
			LOG_WRN("trame type 0x%02X non routable: %d", msg.type, err);
			continue;
		}

		/* 1. Notification BLE (silencieuse si pas d'abonné). */
		(void)myox_notify_frame(msg.type, frame, (uint16_t)frame_len);

		/* 2. Logging pendant l'état LOGGING. */
		if (logger_active()) {
			(void)logger_push(frame, (uint16_t)frame_len);
		}
	}
}

K_THREAD_DEFINE(stream_tx_tid, STREAM_TX_STACK, stream_tx_thread,
		NULL, NULL, NULL, STREAM_TX_PRIO, 0, 0);

/* -------------------------------------------------------------------------- */
/* Publicité                                                                     */
/* -------------------------------------------------------------------------- */

int myox_gatt_start_advertising(const char *gap_name)
{
	/* Nom GAP dynamique (MYOX-<6 hex>, CONFIG_BT_DEVICE_NAME_DYNAMIC=y) :
	 * les données d'advertising sont construites à l'exécution (pile) —
	 * bt_le_adv_start les recopie dans le contrôleur (HCI) avant de
	 * retourner. `gap_name` doit correspondre au nom posé via
	 * bt_set_name() par main() (SENSOR-WIRE §1.1). */
	if (gap_name == NULL || gap_name[0] == '\0') {
		return -EINVAL;
	}

	struct bt_data ad[] = {
		BT_DATA_BYTES(BT_DATA_FLAGS, (BT_LE_AD_GENERAL | BT_LE_AD_NO_BREDR)),
		BT_DATA(BT_DATA_NAME_COMPLETE, (const uint8_t *)gap_name,
			strlen(gap_name)),
	};
	/* Scan response : UUID du service custom. Tableau ALSO en pile —
	 * BT_DATA_BYTES produit un littéral composé (invalide en
	 * initialiseur statique de portée fichier) ; bt_le_adv_start
	 * recopie les données dans le contrôleur (HCI) avant de retourner,
	 * la pile est donc sécurisée (même raison que ad[]). */
	struct bt_data sd[] = {
		BT_DATA_BYTES(BT_DATA_UUID128_ALL,
			      /* Service custom — encodage little-endian via la
			       * même macro que MYOX_UUID_SERVICE (SENSOR-WIRE
			       * §1.1) : aucune copie d'octets à la main. */
			      BT_UUID_128_ENCODE(0x37129cba, 0xcf19, 0x43c7,
						  0xb9d3, 0x5e9447bec753)),
	};

	int err = bt_le_adv_start(BT_LE_ADV_CONN_FAST_1, ad, ARRAY_SIZE(ad),
				  sd, ARRAY_SIZE(sd));

	if (err != 0) {
		LOG_ERR("advertising impossible: %d", err);
	}

	return err;
}
