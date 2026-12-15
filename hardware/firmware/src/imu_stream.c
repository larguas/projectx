/*
 * imu_stream.c — voir imu_stream.h.
 *
 * NOTE DE COMPILATION : le driver mainline `st,lsm6dso` exige le module
 * `ZEPHYR_HAL_ST_MODULE` (en-têtes stmemsc.h / lsm6dso_reg.h), présent
 * dans le manifeste west du workspace (voir README § « Dépendance ST »).
 * CONFIG_LSM6DSO=y (prj.conf) → le device est résolu à la compilation
 * (DEVICE_DT_GET), gardé par DT_NODE_EXISTS(DT_NODELABEL(lsm6dso)) :
 * nœud absent du devicetree → imu_stream_active() == false, aucune
 * trame IMU (dégradation gracieuse, pas de crash).
 *
 * Le trigger « data ready » accéléromètre est utilisé (une seule fetch
 * par tick récupère accel ET gyro — horloge interne commune au LSM6DSO,
 * même ODR configuré pour les deux).
 */

#include "imu_stream.h"

#include <zephyr/device.h>
#include <zephyr/drivers/sensor.h>
#include <zephyr/logging/log.h>

#include "stream.h"
#include "wire.h"

LOG_MODULE_REGISTER(imu_stream, CONFIG_LOG_DEFAULT_LEVEL);

/* Batch : 4 échantillons ≈ 9,6 ms à 417 Hz (spec : ~10 ms — OC2). */
#define IMU_BATCH_SAMPLES 4

static const struct device *imu_dev;
static struct k_msgq *out_q;
static bool active;

/* Tampons de batch en attente (acc et gyro séparés). */
static int16_t pending_acc[IMU_BATCH_SAMPLES][3];
static int16_t pending_gyro[IMU_BATCH_SAMPLES][3];
static uint8_t pending_count;

/* Trigger statique (sensor_trigger_set copie la structure). */
static const struct sensor_trigger data_ready_trig = {
	.type = SENSOR_TRIG_DATA_READY,
	.chan = SENSOR_CHAN_ACCEL_XYZ,
};

/* Conversion sensor_value → int16 « bruts » : le driver LSM6DSO renvoie
 * des val1/val2 dans l'unité pleine échelle configurée (±4 g / ±500 dps).
 * On transmet val1×1000 + val2/1000 (milli-unités, sans perte pour un
 * client qui connaît l'échelle). Encodage payload à figer avec le client
 * (phase 4) — voir README ouvertures. */
static int16_t to_raw(const struct sensor_value *v)
{
	int32_t raw = v->val1 * 1000 + v->val2 / 1000;

	if (raw > 32767) {
		raw = 32767;
	}
	if (raw < -32768) {
		raw = -32768;
	}

	return (int16_t)raw;
}

static void emit_batch(void)
{
	struct stream_msg acc_msg = { .type = WIRE_TYPE_IMU_ACC };
	struct stream_msg gyro_msg = { .type = WIRE_TYPE_IMU_GYRO };
	size_t off = 0;

	for (uint8_t i = 0; i < pending_count; i++) {
		for (uint8_t a = 0; a < 3; a++) {
			wire_put_u16_le(&acc_msg.payload[off], (uint16_t)pending_acc[i][a]);
			wire_put_u16_le(&gyro_msg.payload[off], (uint16_t)pending_gyro[i][a]);
			off += 2;
		}
	}

	acc_msg.len = (uint16_t)off;
	gyro_msg.len = (uint16_t)off;

	/* K_NO_WAIT : la file est dimensionnée (STREAM_MSGQ_DEPTH) pour
	 * absorber les rafales ; un rejet signifie que stream_tx est en
	 * retard (le client resynchronisera par seq). */
	(void)k_msgq_put(out_q, &acc_msg, K_NO_WAIT);
	(void)k_msgq_put(out_q, &gyro_msg, K_NO_WAIT);
}

static void imu_trigger_handler(const struct device *dev,
				const struct sensor_trigger *trig)
{
	ARG_UNUSED(dev);
	ARG_UNUSED(trig);

	struct sensor_value ax, ay, az, gx, gy, gz;

	if (sensor_sample_fetch(imu_dev) != 0) {
		return; /* perte d'un tick : resynchronisation par seq côté client */
	}

	if (sensor_channel_get(imu_dev, SENSOR_CHAN_ACCEL_X, &ax) != 0 ||
	    sensor_channel_get(imu_dev, SENSOR_CHAN_ACCEL_Y, &ay) != 0 ||
	    sensor_channel_get(imu_dev, SENSOR_CHAN_ACCEL_Z, &az) != 0 ||
	    sensor_channel_get(imu_dev, SENSOR_CHAN_GYRO_X, &gx) != 0 ||
	    sensor_channel_get(imu_dev, SENSOR_CHAN_GYRO_Y, &gy) != 0 ||
	    sensor_channel_get(imu_dev, SENSOR_CHAN_GYRO_Z, &gz) != 0) {
		return;
	}

	pending_acc[pending_count][0] = to_raw(&ax);
	pending_acc[pending_count][1] = to_raw(&ay);
	pending_acc[pending_count][2] = to_raw(&az);
	pending_gyro[pending_count][0] = to_raw(&gx);
	pending_gyro[pending_count][1] = to_raw(&gy);
	pending_gyro[pending_count][2] = to_raw(&gz);

	pending_count++;

	if (pending_count >= IMU_BATCH_SAMPLES) {
		pending_count = 0;
		emit_batch();
	}
}

static const struct device *find_imu(void)
{
#if DT_NODE_EXISTS(DT_NODELABEL(lsm6dso))
	/* Device résolu à la compilation (SENSOR_DEVICE_DT_INST_DEFINE côté
	 * driver mainline ; DT_LABEL n'existe plus en Zephyr 4.x). */
	const struct device *dev = DEVICE_DT_GET(DT_NODELABEL(lsm6dso));

	if (dev == NULL || !device_is_ready(dev)) {
		return NULL;
	}

	return dev;
#else
	return NULL;
#endif
}

int imu_stream_init(struct k_msgq *q)
{
	int err;

	if (q == NULL) {
		return -EINVAL;
	}
	out_q = q;

	imu_dev = find_imu();
	if (imu_dev == NULL) {
		LOG_WRN("LSM6DSO indisponible : flux IMU desactive (voir README)");
		active = false;
		return 0; /* dégradation gracieuse, pas une erreur bloquante */
	}

	err = sensor_trigger_set(imu_dev, &data_ready_trig, imu_trigger_handler);
	if (err != 0) {
		LOG_ERR("trigger data-ready IMU impossible: %d", err);
		imu_dev = NULL;
		active = false;
		return err;
	}

	active = true;
	LOG_INF("flux IMU pret : %s (trigger data-ready accel)", imu_dev->name);

	return 0;
}

int imu_stream_start(void)
{
	if (imu_dev == NULL) {
		return -ENODEV;
	}

	return sensor_trigger_set(imu_dev, &data_ready_trig, imu_trigger_handler);
}

int imu_stream_stop(void)
{
	if (imu_dev == NULL) {
		return -ENODEV;
	}

	/* Handler NULL : désarme le trigger (API sensor_trigger_set). */
	return sensor_trigger_set(imu_dev, &data_ready_trig, NULL);
}

bool imu_stream_active(void)
{
	return active;
}
