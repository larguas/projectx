/*
 * stream.h — message interne commun aux flux capteurs (EMG / IMU)
 *
 * Les producteurs (emg_pipeline, imu_stream) remplissent un `struct
 * stream_msg` et le déposent sur la file k_msgq unique lue par
 * stream_tx_thread, qui construit la trame wire (seq + horloge) et
 * notifie les caractéristiques BLE abonnées.
 *
 * Le payload est déjà encodé en little-endian au format du type de
 * trame (voir SENSOR-WIRE §3) :
 *   - WIRE_TYPE_EMG_RAW : int16 µV entrelacés ch0/ch1 ;
 *   - WIRE_TYPE_IMU_ACC / WIRE_TYPE_IMU_GYRO : [x, y, z] int16 × N.
 */

#ifndef MYOX_STREAM_H_
#define MYOX_STREAM_H_

#include <stdint.h>

#include "wire.h"

#ifdef __cplusplus
extern "C" {
#endif

struct stream_msg {
	uint8_t type; /* WIRE_TYPE_EMG_RAW / IMU_ACC / IMU_GYRO */
	uint8_t payload[WIRE_MAX_PAYLOAD];
	uint16_t len; /* taille utile du payload (≤ WIRE_MAX_PAYLOAD) */
};

/* Taille de file recommandée : 8 messages (rafales EMG+IMU concurrentes). */
#define STREAM_MSGQ_DEPTH 8

#ifdef __cplusplus
}
#endif

#endif /* MYOX_STREAM_H_ */
