/*
 * wire.h — codec des trames binaires capteur ↔ client (« MyoX »)
 *
 * Contrat : `hardware/docs/SENSOR-WIRE.md` (brouillon v0.1 — à valider phase 2).
 * Ce fichier est volontairement **portable** (aucun en-tête Zephyr) pour pouvoir
 * être testé sur hôte (voir `tests/test_wire.c`) et réutilisé tel quel par
 * d'autres composants (relay, mobile) si besoin.
 *
 * Format de trame (tous les entiers en little-endian) :
 *
 *   offset  taille  champ        description
 *   0       2       sync         0xA5 0x5A
 *   2       1       type         type de trame (WIRE_TYPE_*)
 *   3       4       seq          compteur par type, u32 (débordement géré)
 *   7       4       ts           horloge capteur en µs, u32 (rebouclage ≈ 71,6 min)
 *   11      2       len          longueur du payload, u16
 *   13      len     payload      données brutes
 *   13+len  2       crc          CRC16/CCITT-FALSE sur `type` → fin de `payload`
 *
 * Overhead : 15 o/trame. Trame ≤ 175 o (compatible MTU 185 — SENSOR-WIRE §1.1).
 */

#ifndef MYOX_WIRE_H_
#define MYOX_WIRE_H_

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* -------------------------------------------------------------------------- */
/* Constantes de trame (SENSOR-WIRE.md §2, §3)                                 */
/* -------------------------------------------------------------------------- */

#define WIRE_SYNC0 0xA5u
#define WIRE_SYNC1 0x5Au

/* Types de trame (SENSOR-WIRE §3). Les types inconnus doivent être ignorés
 * (mais comptés) par les clients — extensibilité sans casser. */
#define WIRE_TYPE_EMG_RAW 0x01u  /* §3.1 : int16 LE entrelacés ch0/ch1 */
#define WIRE_TYPE_IMU_ACC 0x02u  /* §3.2 : [ax, ay, az] int16 LE × N échantillons */
#define WIRE_TYPE_IMU_GYRO 0x03u /* §3.2 : [gx, gy, gz] int16 LE × N échantillons */
#define WIRE_TYPE_LOG_CHUNK 0x10u /* §6 : chunk binaire du download */
#define WIRE_TYPE_STATUS 0x20u   /* §5 : réponse GET_STATUS */
#define WIRE_TYPE_EVENT 0xF0u    /* alertes capteur — codes à définir phase 4 */

/* Codes de commande CTRL (SENSOR-WIRE §5). Les accusés de commande réutilisent
 * le même format de trame avec `type` = code de la commande. */
#define WIRE_CTRL_START_ACQ 0x01u
#define WIRE_CTRL_STOP_ACQ 0x02u
#define WIRE_CTRL_SET_RATES 0x03u
#define WIRE_CTRL_SET_RANGE 0x04u
#define WIRE_CTRL_SET_TIME 0x05u
#define WIRE_CTRL_START_LOG 0x06u
#define WIRE_CTRL_STOP_LOG 0x07u
#define WIRE_CTRL_START_DOWNLOAD 0x08u
#define WIRE_CTRL_STOP_DOWNLOAD 0x09u
#define WIRE_CTRL_GET_STATUS 0x0Au

/* Statut des accusés (payload 1er octet — layout à figer phase 4, SENSOR-WIRE §5) */
#define WIRE_STATUS_OK 0x00u
#define WIRE_STATUS_ERR_PARAM 0x01u   /* paramètre hors plage / invalide */
#define WIRE_STATUS_ERR_STATE 0x02u   /* état incohérent (ex. STOP sans START) */
#define WIRE_STATUS_ERR_UNKNOWN_CMD 0x03u
#define WIRE_STATUS_ERR_STORAGE 0x04u /* logging indisponible / erreur NAND */

/* Tailles */
#define WIRE_HDR_LEN 13u /* sync(2) + type(1) + seq(4) + ts(4) + len(2) */
#define WIRE_CRC_LEN 2u
#define WIRE_OVERHEAD (WIRE_HDR_LEN + WIRE_CRC_LEN)
/* Limite SENSOR-WIRE §1.1 : trame ≤ 175 o (compatible MTU 185 iOS). */
#define WIRE_MAX_FRAME 175u
#define WIRE_MAX_PAYLOAD (WIRE_MAX_FRAME - WIRE_OVERHEAD) /* 160 o */

/* Codes de retour (négatifs pour rester compatible errno sans l'inclure —
 * wire.c doit rester compilable sur hôte sans dépendance). */
#define WIRE_OK 0
#define WIRE_ERR_PARAM (-1) /* argument invalide (pointeur nul, taille incohérente) */
#define WIRE_ERR_BUF (-2)   /* tampon de destination trop petit */
#define WIRE_ERR_SYNC (-3)  /* sync 0xA5 0x5A absent */
#define WIRE_ERR_CRC (-4)   /* CRC16 invalide */
#define WIRE_ERR_LEN (-5)   /* champ len incohérent avec la taille reçue */

/* -------------------------------------------------------------------------- */
/* Structures                                                                   */
/* -------------------------------------------------------------------------- */

/* Trame décodée — `payload` n'est pas copié : il pointe dans le tampon source
 * (valide tant que celui-ci l'est). */
typedef struct {
	uint8_t type;
	uint32_t seq;
	uint32_t ts_us;
	const uint8_t *payload;
	uint16_t payload_len;
} wire_frame_t;

/* Compteur de séquence par type de trame (SENSOR-WIRE §4.1 : u32 monotone,
 * démarré à 0 à la mise sous tension, débordement géré par repli naturel). */
typedef struct {
	uint32_t next;
} wire_seq_t;

/* -------------------------------------------------------------------------- */
/* API                                                                          */
/* -------------------------------------------------------------------------- */

/* CRC16/CCITT-FALSE : poly 0x1021, init 0xFFFF, sans réflexion, sans xorout.
 * Calculé sur `type` → fin de `payload` (SENSOR-WIRE §2).
 * Vecteur de contrôle : « 123456789 » → 0x29B1. */
uint16_t wire_crc16_ccitt_false(const uint8_t *data, size_t len);

/* Séquence : retourne la valeur courante et incrémente (repli u32 naturel). */
uint32_t wire_seq_next(wire_seq_t *seq);

/* Construit une trame complète dans `buf`.
 *
 * `buf_size` doit être ≥ WIRE_HDR_LEN + payload_len + WIRE_CRC_LEN.
 * En cas de succès, `*out_len` reçoit la taille totale de la trame.
 * Retour : WIRE_OK ou code négatif. */
int wire_frame_build(uint8_t *buf, size_t buf_size, uint8_t type, uint32_t seq,
		     uint32_t ts_us, const uint8_t *payload, uint16_t payload_len,
		     size_t *out_len);

/* Valide et décode une trame depuis `buf` (taille `buf_size`).
 * Vérifie : sync, cohérence de `len` avec la taille reçue, CRC.
 * En cas de succès, `out` pointe sur les champs (payload non copié).
 * Retour : WIRE_OK ou code négatif (WIRE_ERR_SYNC / WIRE_ERR_CRC / WIRE_ERR_LEN). */
int wire_frame_parse(const uint8_t *buf, size_t buf_size, wire_frame_t *out);

/* Helpers little-endian (la spec impose LE ; le nRF52840 est LE mais le
 * codage explicite garde le codec portable et testable). */
void wire_put_u16_le(uint8_t *p, uint16_t v);
void wire_put_u32_le(uint8_t *p, uint32_t v);
uint16_t wire_get_u16_le(const uint8_t *p);
uint32_t wire_get_u32_le(const uint8_t *p);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_WIRE_H_ */
