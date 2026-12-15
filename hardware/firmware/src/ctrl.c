/*
 * ctrl.c — voir ctrl.h.
 *
 * Layouts de payload (à figer phase 4 — SENSOR-WIRE §5) :
 *
 *   START_ACQ   (0x01) write : masque u8
 *               ack : [statut, fsm u8, masque u8]
 *   STOP_ACQ    (0x02) write : —
 *               ack : [statut, seq_emg u32, seq_acc u32, seq_gyro u32]
 *   SET_RATES   (0x03) write : emg_hz u16, imu_hz u16,
 *                              emg_batch_ms u16, imu_batch_ms u16
 *               ack : [statut]
 *   SET_RANGE   (0x04) write : plage_acc u8, plage_gyro u8
 *               ack : [statut]
 *   SET_TIME    (0x05) write : utc_seconds u32, utc_us u16
 *               ack : [statut, écho utc_seconds u32, écho utc_us u16,
 *                      ts capteur u32]
 *   START_LOG   (0x06) write : —
 *               ack : [statut, espace_libre u32]
 *   STOP_LOG    (0x07) write : —
 *               ack : [statut, octets_ecrits u32 (bas 32 bits),
 *                      trames_perdues u32]
 *   START_DOWNLOAD (0x08) write : offset u32, longueur u32
 *               ack : [statut]  (choix d'implémentation : un accusé est
 *                       envoyé malgré le flux LOG_CHUNK qui suit)
 *   STOP_DOWNLOAD  (0x09) write : —   ack : [statut]
 *   GET_STATUS   (0x0A) write : —
 *               réponse : trame STATUS (0x20) en indicate :
 *               [batterie u8, fsm u8, err_flags u8, masque u8,
 *                seq_emg u32, seq_acc u32, seq_gyro u32,
 *                log_libre u32, log_ecrit u32]
 */

#include "ctrl.h"

#include <string.h>
#include <zephyr/fs/fs.h>
#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>

#include "battery.h"
#include "emg_pipeline.h"
#include "gatt_server.h"
#include "imu_stream.h"
#include "logger.h"
#include "wire.h"

LOG_MODULE_REGISTER(ctrl, CONFIG_LOG_DEFAULT_LEVEL);

/* En-tête de chunk LOG_CHUNK (SENSOR-WIRE §6) : magic u16, flags u8,
 * seq_log u32, len u32 → 11 octets. Valeur du magic à figer phase 4. */
#define LOG_CHUNK_MAGIC 0x4C4Fu /* « OL » — à valider phase 4 */
#define LOG_CHUNK_HDR_LEN 11u
#define LOG_CHUNK_DATA_MAX (WIRE_MAX_PAYLOAD - LOG_CHUNK_HDR_LEN)
/* Flags de chunk. */
#define LOG_CHUNK_FLAG_FIRST (1u << 0)
#define LOG_CHUNK_FLAG_LAST (1u << 1)

static enum myox_fsm fsm = MYOX_FSM_IDLE;
static uint8_t acq_mask;
static uint32_t err_flags;

/* -------------------------------------------------------------------------- */
/* Helpers                                                                       */
/* -------------------------------------------------------------------------- */

static void ack(uint8_t cmd, const uint8_t *extra, uint16_t extra_len)
{
	(void)myox_gatt_send_ack(cmd, extra, extra_len);
}

static void ack_ok(uint8_t cmd)
{
	ack(cmd, NULL, 0);
}

/* Accusé avec statut arbitraire en 1er octet du payload (§5). */
static void ack_status(uint8_t cmd, uint8_t status, const uint8_t *extra,
		       uint16_t extra_len)
{
	uint8_t payload[1 + WIRE_MAX_PAYLOAD];

	if (extra_len > WIRE_MAX_PAYLOAD - 1) {
		extra_len = WIRE_MAX_PAYLOAD - 1;
	}

	payload[0] = status;
	if (extra_len > 0) {
		memcpy(&payload[1], extra, extra_len);
	}

	(void)myox_gatt_indicate(cmd, payload, (uint16_t)(extra_len + 1));
}

static void refresh_err_flags(void)
{
	uint32_t f = 0;

	if (!emg_pipeline_active()) {
		f |= MYOX_ERR_EMG_ABSENT;
	}
	if (!imu_stream_active()) {
		f |= MYOX_ERR_IMU_ABSENT;
	}
	if (!logger_active()) {
		f |= MYOX_ERR_LOG_ABSENT;
	}
	if (battery_last_soc_pct() < 0) {
		f |= MYOX_ERR_BATT_ABSENT;
	}

	err_flags = f;
}

/* Lecture Little-endian sécurisée (len insuffisant → valeur 0). */
static uint32_t get_u32(const uint8_t *p, uint16_t avail)
{
	return avail >= 4 ? wire_get_u32_le(p) : 0;
}

static uint16_t get_u16(const uint8_t *p, uint16_t avail)
{
	return avail >= 2 ? wire_get_u16_le(p) : 0;
}

/* -------------------------------------------------------------------------- */
/* Commandes                                                                     */
/* -------------------------------------------------------------------------- */

static void cmd_start_acq(const uint8_t *p, uint16_t plen)
{
	uint8_t mask = plen >= 1 ? p[0] : 0;
	int err = 0;

	if (fsm != MYOX_FSM_IDLE) {
		ack_status(WIRE_CTRL_START_ACQ, WIRE_STATUS_ERR_STATE, NULL, 0);
		return;
	}

	/* EMG : au moins une voie demandée. */
	if ((mask & 0x03u) != 0) {
		err |= emg_pipeline_start();
	}
	/* IMU. */
	if ((mask & 0x04u) != 0) {
		err |= imu_stream_start();
	}

	if (err != 0) {
		ack_status(WIRE_CTRL_START_ACQ, WIRE_STATUS_ERR_STATE, NULL, 0);
		return;
	}

	acq_mask = mask;
	fsm = MYOX_FSM_ACQUIRING;

	uint8_t extra[2] = { (uint8_t)fsm, mask };

	ack_status(WIRE_CTRL_START_ACQ, WIRE_STATUS_OK, extra, sizeof(extra));
	LOG_INF("START_ACQ : masque 0x%02X", mask);
}

static void cmd_stop_acq(const uint8_t *p, uint16_t plen)
{
	ARG_UNUSED(p);
	ARG_UNUSED(plen);

	if (fsm == MYOX_FSM_IDLE) {
		ack_status(WIRE_CTRL_STOP_ACQ, WIRE_STATUS_ERR_STATE, NULL, 0);
		return;
	}

	/* Si logging en cours : l'arrêter d'abord (fermeture fichier). */
	if (fsm == MYOX_FSM_LOGGING) {
		(void)logger_stop();
	}

	(void)emg_pipeline_stop();
	(void)imu_stream_stop();

	uint32_t seq_emg, seq_acc, seq_gyro;

	myox_gatt_get_seqs(&seq_emg, &seq_acc, &seq_gyro);

	uint8_t extra[12];

	wire_put_u32_le(&extra[0], seq_emg);
	wire_put_u32_le(&extra[4], seq_acc);
	wire_put_u32_le(&extra[8], seq_gyro);

	fsm = MYOX_FSM_IDLE;
	acq_mask = 0;

	ack_status(WIRE_CTRL_STOP_ACQ, WIRE_STATUS_OK, extra, sizeof(extra));
	LOG_INF("STOP_ACQ : seq finaux emg=%u acc=%u gyro=%u", seq_emg, seq_acc,
		seq_gyro);
}

static void cmd_set_rates(const uint8_t *p, uint16_t plen)
{
	uint16_t emg_hz = get_u16(&p[0], plen);
	uint16_t imu_hz = get_u16(&p[2], plen >= 3 ? plen - 2 : 0);

	/* Cadencages actuels : EMG 2000 SPS (ADS1299, CONFIG1 figée),
	 * IMU 417 Hz (plus proche de 500 Hz disponible — OC2). Toute
	 * autre valeur est refusée tant que la reconfiguration
	 * dynamique n'est pas implémentée (phase 4). */
	if (emg_hz != 2000 || imu_hz != 417) {
		ack_status(WIRE_CTRL_SET_RATES, WIRE_STATUS_ERR_PARAM, NULL, 0);
		return;
	}

	ack_ok(WIRE_CTRL_SET_RATES);
}

static void cmd_set_range(const uint8_t *p, uint16_t plen)
{
	uint8_t acc_range = plen >= 1 ? p[0] : 0;
	uint8_t gyro_range = plen >= 2 ? p[1] : 0;

	/* Plages câblées : ±4 g / ±500 dps (app.overlay, DT figée). La
	 * reconfiguration dynamique du LSM6DSO n'est pas implémentée. */
	if (acc_range != 4 || gyro_range != 500) {
		ack_status(WIRE_CTRL_SET_RANGE, WIRE_STATUS_ERR_PARAM, NULL, 0);
		return;
	}

	ack_ok(WIRE_CTRL_SET_RANGE);
}

static void cmd_set_time(const uint8_t *p, uint16_t plen)
{
	uint32_t utc_s = get_u32(&p[0], plen);
	uint16_t utc_us = get_u16(&p[4], plen >= 5 ? plen - 4 : 0);

	if (plen < 6) {
		ack_status(WIRE_CTRL_SET_TIME, WIRE_STATUS_ERR_PARAM, NULL, 0);
		return;
	}

	if (utc_us >= 1000000u) {
		ack_status(WIRE_CTRL_SET_TIME, WIRE_STATUS_ERR_PARAM, NULL, 0);
		return;
	}

	myox_gatt_set_time(utc_s, utc_us);

	/* Accusé : écho + ts capteur courant (§5, commande 0x05). */
	uint8_t extra[10];

	wire_put_u32_le(&extra[0], utc_s);
	wire_put_u16_le(&extra[4], utc_us);
	wire_put_u32_le(&extra[6], myox_gatt_now_us());

	ack_status(WIRE_CTRL_SET_TIME, WIRE_STATUS_OK, extra, sizeof(extra));
}

static void cmd_start_log(const uint8_t *p, uint16_t plen)
{
	ARG_UNUSED(p);
	ARG_UNUSED(plen);

	if (fsm != MYOX_FSM_ACQUIRING) {
		ack_status(WIRE_CTRL_START_LOG, WIRE_STATUS_ERR_STATE, NULL, 0);
		return;
	}

	int err = logger_start();

	if (err != 0) {
		ack_status(WIRE_CTRL_START_LOG, WIRE_STATUS_ERR_STORAGE, NULL, 0);
		return;
	}

	fsm = MYOX_FSM_LOGGING;

	uint8_t extra[4];

	wire_put_u32_le(extra, logger_free_bytes());

	ack_status(WIRE_CTRL_START_LOG, WIRE_STATUS_OK, extra, sizeof(extra));
	LOG_INF("START_LOG : %u octets libres", logger_free_bytes());
}

static void cmd_stop_log(const uint8_t *p, uint16_t plen)
{
	ARG_UNUSED(p);
	ARG_UNUSED(plen);

	if (fsm != MYOX_FSM_LOGGING) {
		ack_status(WIRE_CTRL_STOP_LOG, WIRE_STATUS_ERR_STATE, NULL, 0);
		return;
	}

	(void)logger_stop();
	fsm = MYOX_FSM_ACQUIRING;

	uint8_t extra[8];

	wire_put_u32_le(&extra[0], (uint32_t)logger_bytes_written());
	wire_put_u32_le(&extra[4], logger_dropped());

	ack_status(WIRE_CTRL_STOP_LOG, WIRE_STATUS_OK, extra, sizeof(extra));
}

/* -------------------------------------------------------------------------- */
/* Download des logs (LOG_CHUNK, SENSOR-WIRE §6)                                 */
/* -------------------------------------------------------------------------- */

#define DL_THREAD_STACK 2048
#define DL_THREAD_PRIO 5
/* Cadence : 1 chunk / 2 ms ≈ 74 Ko/s — marge sur MTU 185. À affiner
 * phase 5 (mesure de débit réelle, Q9). */
#define DL_CHUNK_PERIOD_MS 2

K_SEM_DEFINE(dl_start_sem, 0, 1);
static volatile bool dl_active;
static volatile bool dl_stop_req;
static uint32_t dl_offset;
static uint32_t dl_length;

/* Envoi d'un chunk : en-tête §6 (magic, flags, seq_log, len) + données. */
static int dl_send_chunk(uint32_t seq_log, bool first, bool last,
			 const uint8_t *data, uint32_t len)
{
	uint8_t payload[LOG_CHUNK_HDR_LEN + LOG_CHUNK_DATA_MAX];

	if (len > LOG_CHUNK_DATA_MAX) {
		return -EINVAL;
	}

	wire_put_u16_le(&payload[0], LOG_CHUNK_MAGIC);
	payload[2] = (uint8_t)((first ? LOG_CHUNK_FLAG_FIRST : 0) |
			       (last ? LOG_CHUNK_FLAG_LAST : 0));
	wire_put_u32_le(&payload[3], seq_log);
	wire_put_u32_le(&payload[7], len);
	memcpy(&payload[LOG_CHUNK_HDR_LEN], data, len);

	return myox_gatt_send(WIRE_TYPE_LOG_CHUNK, payload,
			      (uint16_t)(LOG_CHUNK_HDR_LEN + len));
}

static void download_thread(void *p1, void *p2, void *p3)
{
	ARG_UNUSED(p1);
	ARG_UNUSED(p2);
	ARG_UNUSED(p3);

	static uint8_t buf[LOG_CHUNK_DATA_MAX];

	while (true) {
		k_sem_take(&dl_start_sem, K_FOREVER);

		if (!dl_active) {
			continue;
		}

		uint64_t file_size = logger_file_size();
		uint64_t pos = dl_offset;
		uint64_t end = dl_offset + (uint64_t)dl_length;

		if (end > file_size) {
			end = file_size; /* troncature sur la taille réelle */
		}

		uint32_t seq_log = 0;
		bool first = true;

		while (pos < end && !dl_stop_req && dl_active) {
			uint32_t want = (uint32_t)((end - pos) > LOG_CHUNK_DATA_MAX
							 ? LOG_CHUNK_DATA_MAX
							 : (end - pos));

			ssize_t rd = logger_read(buf, pos, want);

			if (rd <= 0) {
				break; /* fin de fichier ou erreur */
			}

			bool last = (pos + (uint64_t)rd >= end) || dl_stop_req;

			(void)dl_send_chunk(seq_log++, first, last, buf, (uint32_t)rd);
			first = false;
			pos += (uint64_t)rd;

			k_sleep(K_MSEC(DL_CHUNK_PERIOD_MS));
		}

		dl_active = false;
		dl_stop_req = false;

		LOG_INF("download termine : %lu octets", (unsigned long)(pos - dl_offset));
	}
}

K_THREAD_DEFINE(dl_tid, DL_THREAD_STACK, download_thread,
		NULL, NULL, NULL, DL_THREAD_PRIO, 0, 0);

int ctrl_start_download(uint32_t offset, uint32_t length)
{
	if (dl_active) {
		return -EBUSY; /* un download est déjà en cours */
	}

	if (length == 0) {
		return -EINVAL;
	}

	dl_offset = offset;
	dl_length = length;
	dl_stop_req = false;
	dl_active = true;

	k_sem_give(&dl_start_sem);

	return 0;
}

int ctrl_stop_download(void)
{
	if (!dl_active) {
		return -ECANCELED;
	}

	dl_stop_req = true;

	return 0;
}

/* -------------------------------------------------------------------------- */
/* GET_STATUS                                                                    */
/* -------------------------------------------------------------------------- */

static void cmd_get_status(const uint8_t *p, uint16_t plen)
{
	ARG_UNUSED(p);
	ARG_UNUSED(plen);

	refresh_err_flags();

	uint32_t seq_emg, seq_acc, seq_gyro;

	myox_gatt_get_seqs(&seq_emg, &seq_acc, &seq_gyro);

	int soc = battery_last_soc_pct();

	/* Layout STATUS (à figer phase 4 — voir en-tête de fichier). */
	uint8_t payload[24];
	size_t o = 0;

	payload[o++] = soc >= 0 ? (uint8_t)soc : 0;
	payload[o++] = (uint8_t)fsm;
	payload[o++] = (uint8_t)(err_flags & 0xFFu);
	payload[o++] = acq_mask;
	wire_put_u32_le(&payload[o], seq_emg);
	o += 4;
	wire_put_u32_le(&payload[o], seq_acc);
	o += 4;
	wire_put_u32_le(&payload[o], seq_gyro);
	o += 4;
	wire_put_u32_le(&payload[o], logger_free_bytes());
	o += 4;
	wire_put_u32_le(&payload[o], (uint32_t)logger_bytes_written());
	o += 4;

	/* Réponse = trame STATUS (0x20) en indicate sur CTRL. */
	(void)myox_gatt_indicate(WIRE_TYPE_STATUS, payload, (uint16_t)o);
}

/* -------------------------------------------------------------------------- */
/* Point d'entrée                                                               */
/* -------------------------------------------------------------------------- */

void ctrl_handle_write(const uint8_t *data, uint16_t len)
{
	if (data == NULL || len < 1) {
		return;
	}

	uint8_t code = data[0];
	const uint8_t *p = &data[1];
	uint16_t plen = (uint16_t)(len - 1);

	switch (code) {
	case WIRE_CTRL_START_ACQ:
		cmd_start_acq(p, plen);
		break;
	case WIRE_CTRL_STOP_ACQ:
		cmd_stop_acq(p, plen);
		break;
	case WIRE_CTRL_SET_RATES:
		cmd_set_rates(p, plen);
		break;
	case WIRE_CTRL_SET_RANGE:
		cmd_set_range(p, plen);
		break;
	case WIRE_CTRL_SET_TIME:
		cmd_set_time(p, plen);
		break;
	case WIRE_CTRL_START_LOG:
		cmd_start_log(p, plen);
		break;
	case WIRE_CTRL_STOP_LOG:
		cmd_stop_log(p, plen);
		break;
	case WIRE_CTRL_START_DOWNLOAD: {
		uint32_t offset = get_u32(p, plen);
		uint32_t length = get_u32(&p[4], plen >= 5 ? plen - 4 : 0);

		if (plen < 8) {
			ack_status(code, WIRE_STATUS_ERR_PARAM, NULL, 0);
			break;
		}

		int err = ctrl_start_download(offset, length);

		if (err == 0) {
			ack_ok(code);
		} else if (err == -EBUSY) {
			ack_status(code, WIRE_STATUS_ERR_STATE, NULL, 0);
		} else {
			ack_status(code, WIRE_STATUS_ERR_PARAM, NULL, 0);
		}
		break;
	}
	case WIRE_CTRL_STOP_DOWNLOAD: {
		int err = ctrl_stop_download();

		ack_status(code, err == 0 ? WIRE_STATUS_OK : WIRE_STATUS_ERR_STATE,
			   NULL, 0);
		break;
	}
	case WIRE_CTRL_GET_STATUS:
		cmd_get_status(p, plen);
		break;
	default:
		LOG_WRN("commande CTRL inconnue : 0x%02X", code);
		ack_status(code, WIRE_STATUS_ERR_UNKNOWN_CMD, NULL, 0);
		break;
	}
}

/* -------------------------------------------------------------------------- */
/* Accesseurs                                                                    */
/* -------------------------------------------------------------------------- */

enum myox_fsm ctrl_fsm(void)
{
	return fsm;
}

uint8_t ctrl_acq_mask(void)
{
	return acq_mask;
}

uint32_t ctrl_err_flags(void)
{
	refresh_err_flags();

	return err_flags;
}
