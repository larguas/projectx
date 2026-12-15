/*
 * emg_pipeline.h — acquisition EMG ADS1299 → trames wire WIRE_TYPE_EMG_RAW
 *
 * Chaîne :
 *   1. thread `emg_thread` : attend le front DRDY (interruption GPIO),
 *      lit la trame RDATAC 27 o, convertit les voies 1/2 en µV ;
 *   2. batch de 40 échantillons (20 ms à 2000 SPS) entrelacés
 *      ch0/ch1 int16 LE → 160 o = WIRE_MAX_PAYLOAD (SENSOR-WIRE §3.1) ;
 *   3. message `struct stream_msg` poussé sur la file de transmission.
 *
 * Dégradation gracieuse : ADS1299 absent → aucune trame EMG, pas de crash.
 */

#ifndef MYOX_EMG_PIPELINE_H_
#define MYOX_EMG_PIPELINE_H_

#include <stdbool.h>
#include <zephyr/kernel.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Initialisation : recherche du device ADS1299, configuration du GPIO
 * DRDY en interruption, lancement du thread d'acquisition (non armé :
 * l'acquisition démarre via emg_pipeline_start()).
 * `out_q` : file k_msgq de `struct stream_msg` (voir stream.h).
 * Retour : 0 (même en mode stub), errno négatif en cas d'erreur. */
int emg_pipeline_init(struct k_msgq *out_q);

/* Démarre / arrête la conversion ADS1299 + le thread. */
int emg_pipeline_start(void);
int emg_pipeline_stop(void);

/* Vrai si l'ADS1299 est opérationnel. */
bool emg_pipeline_active(void);

/* Nombre de trames EMG perdues (file saturée) — diagnostic GET_STATUS. */
uint32_t emg_pipeline_dropped(void);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_EMG_PIPELINE_H_ */
