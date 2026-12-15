/*
 * logger.h — enregistrement NAND littlefs des trames capteur
 *
 * Pendant l'état LOGGING (FSM), stream_tx_thread pousse chaque trame
 * construite (EMG_RAW / IMU_ACC / IMU_GYRO) sur une file k_msgq ; le
 * thread logger la vide par writes append-only dans un fichier unique
 * (CONFIG_MYOX_LOG_FILENAME, défaut /log/session.bin).
 *
 * Format du fichier : concaténation brute des trames wire telles
 * qu'émises sur le BLE (en-tête 13 o + payload + CRC 2 o). Le
 * téléchargement (WIRE_TYPE_LOG_CHUNK, SENSOR-WIRE §6) relit ce même
 * fichier par chunks — voir ctrl.c / gatt_server.c.
 *
 * Dégradation gracieuse : montage littlefs échoué ou NAND absente →
 * logger_start() échoue, l'état LOGGING refuse de démarrer
 * (WIRE_STATUS_ERR_STORAGE), le streaming BLE continue de fonctionner.
 */

#ifndef MYOX_LOGGER_H_
#define MYOX_LOGGER_H_

#include <stdbool.h>
#include <stdint.h>
#include <sys/types.h> /* ssize_t (logger_read) */
#include <zephyr/kernel.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Initialisation : recherche du système de fichiers (montage
 * automatique littlefs via fstab), création/ouverture du fichier de
 * log en mode append (ou troncature si --fresh).
 * Retour : 0 si le logging est possible, errno négatif sinon. */
int logger_init(void);

/* Démarre le thread d'écriture (appelé au START_LOG). */
int logger_start(void);

/* Arrête le thread et referme le fichier (STOP_LOG). */
int logger_stop(void);

/* Pousse une trame complète (tête compris) dans la file d'écriture.
 * Retour : 0 si acceptée, -ENOMSG si file pleine (trame perdue,
 * comptée). */
int logger_push(const uint8_t *frame, uint16_t len);

/* Vrai si le logging est opérationnel (fichier ouvert). */
bool logger_active(void);

/* Statistiques pour GET_STATUS : octets écrits depuis l'ouverture et
 * octets libres estimés sur la partition. */
uint64_t logger_bytes_written(void);
uint32_t logger_free_bytes(void);

/* Trames perdues (file saturée) — diagnostic. */
uint32_t logger_dropped(void);

/* --- Lecture (download LOG_CHUNK, SENSOR-WIRE §6) --- */

/* Taille du fichier de log en octets. 0 si indisponible. */
uint64_t logger_file_size(void);

/* Lecture depuis `offset` (≤ taille fichier) jusqu'à `len` octets
 * (ou fin de fichier). Retour : octets lus (≥ 0) ou errno négatif.
 * Nécessite que le fichier soit ouvert (logger_init effectué) ;
 * utilisable pendant l'acquisition (littlefs gère la cohérence
 * lecture/écriture — à valider phase 5). */
ssize_t logger_read(uint8_t *buf, uint64_t offset, uint32_t len);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_LOGGER_H_ */
