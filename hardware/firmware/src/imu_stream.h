/*
 * imu_stream.h — flux IMU LSM6DSO (accéléromètre + gyroscope)
 *
 * Contrats wire (SENSOR-WIRE §3.2) :
 *   - trame IMU_ACC : N échantillons × [ax, ay, az] int16 LE
 *   - trame IMU_GYRO : N échantillons × [gx, gy, gz] int16 LE
 *
 * Réglages visés : ODR 417 Hz (pas de 500 Hz exact sur le LSM6DSO —
 * ouverture OC2), ±4 g, ±500 dps. Batch = 4 échantillons ≈ 9,6 ms
 * (spec : ~10 ms), soit 24 o de payload par trame.
 *
 * Mécanisme : trigger « data ready » accéléromètre (seul — le gyroscope
 * est partagé à la même horloge interne, on récupère les deux axes en
 * une seule fetch par tick : évite le double callback). Chaque fetch
 * alimente un tampon de batch ; à 4 échantillons, deux trames sont
 * poussées sur la file de transmission (k_msgq fourni par main).
 *
 * Dégradation gracieuse : si le driver LSM6DSO n'est pas compilé
 * (module hal_st absent — voir README) ou que le capteur ne répond pas,
 * imu_stream_init() retourne une erreur et le reste du firmware
 * fonctionne sans IMU (trames IMU simplement absentes).
 */

#ifndef MYOX_IMU_STREAM_H_
#define MYOX_IMU_STREAM_H_

#include <stdbool.h>
#include <zephyr/kernel.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Initialisation : recherche du capteur, configuration du trigger.
 * `out_q` : file k_msgq de `struct stream_msg` (voir stream.h).
 * Retour : 0 si le flux peut démarrer (même en mode stub), errno
 * négatif en cas d'erreur de configuration du trigger. */
int imu_stream_init(struct k_msgq *out_q);

/* Démarre / arrête l'émission (trigger armé/désarmé). */
int imu_stream_start(void);
int imu_stream_stop(void);

/* Vrai si le capteur est opérationnel (sinon mode stub, pas de trame). */
bool imu_stream_active(void);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_IMU_STREAM_H_ */
