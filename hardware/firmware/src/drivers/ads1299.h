/*
 * ads1299.h — pilote SPI de l'AFE EMG Texas Instruments ADS1299
 *
 * Spécifications visées (SENSOR-WIRE / ARCHITECTURE D4) :
 *   - 2000 SPS (fMOD/512, fMOD = FCLK/2, FCLK interne 2,048 MHz)
 *   - PGA ×6 sur les voies 1 et 2 (CH1 = EMG-raw ch0, CH2 = EMG-raw ch1)
 *   - Buffer de référence interne allumé (VREF = 4,5 V — datasheet §9.3.1.3.4)
 *   - Buffer BIAS allumé (procédure basique TI, élargie de 0xE0 à 0xEC)
 *   - Lecture continue RDATAC : 27 o/trame (3 o statut + 8 voies × 3 o)
 *
 * Registre ID attendu : DEVICE_ID ADS1299 = 0b1110 dans ID[3:0]
 * (datasheet SBAS499C ; en-tête brainboard gskelly/eeg).
 */

#ifndef MYOX_DRIVER_ADS1299_H_
#define MYOX_DRIVER_ADS1299_H_

#include <stdbool.h>
#include <stdint.h>
#include <zephyr/device.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Commandes SPI (datasheet SBAS499C §9.3.1.4.1). */
#define ADS1299_CMD_WAKEUP 0x02u
#define ADS1299_CMD_STANDBY 0x04u
#define ADS1299_CMD_RESET 0x06u
#define ADS1299_CMD_START 0x08u
#define ADS1299_CMD_STOP 0x0Au
#define ADS1299_CMD_RDATAC 0x10u
#define ADS1299_CMD_SDATAC 0x11u
#define ADS1299_CMD_RDATA 0x12u
/* RREG/WREG : 0x20|addr / 0x40|addr. Trame WREG (1 registre) =
 * [cmd][0x00 (n−1)][valeur] — 3 octets (datasheet §9.5.3.11). */
#define ADS1299_CMD_RREG(reg) (0x20u | ((reg) & 0x1Fu))
#define ADS1299_CMD_WREG(reg) (0x40u | ((reg) & 0x1Fu))

/* Adresses de registres (datasheet §9.3.1.4.2). */
#define ADS1299_REG_ID 0x00u
#define ADS1299_REG_CONFIG1 0x01u
#define ADS1299_REG_CONFIG2 0x02u
#define ADS1299_REG_CONFIG3 0x03u
#define ADS1299_REG_CH1SET 0x05u
#define ADS1299_REG_CH2SET 0x06u

/* Gain PGA câblé sur les voies 1/2 (PGA ×6 — spec MyoX). */
#define ADS1299_PGA_GAIN 6u

/* Trame RDATAC : 3 o statut + 8 voies × 3 o = 27 o. */
#define ADS1299_RDATAC_FRAME_LEN 27u
/* Voie 1 (ch0 MyoX) : octets 3–5 ; voie 2 (ch1 MyoX) : octets 6–8. */
#define ADS1299_CH1_OFFSET 3u
#define ADS1299_CH2_OFFSET 6u
/*valeurs de clip (datasheet §9.3.5.4). */
#define ADS1299_CLIP_POS 0x7FFFFFu
#define ADS1299_CLIP_NEG 0x800000u

/* Échantillon ADC 24 bits signés (two's complement, MSB first). */
typedef struct {
	int32_t ch0; /* voie 1 (CH1SET) — EMG ch0 */
	int32_t ch1; /* voie 2 (CH2SET) — EMG ch1 */
} ads1299_sample_t;

/* Initialisation du pilote : reset matériel + configuration complete.
 * N'entame PAS la conversion (voir ads1299_start).
 * Retour : 0 ou errno négatif. */
int ads1299_init(const struct device *dev);

/* Lance la conversion (pin START haute, RDATAC armé). */
int ads1299_start(const struct device *dev);

/* Arrête la conversion (pin START basse) et repasse en SDATAC. */
int ads1299_stop(const struct device *dev);

/* Lit une trame RDATAC (27 o) et extrait les voies 1/2 en 24 bits bruts.
 * `sample` reçoit ch0/ch1 (non convertis). Retour : 0 ou errno. */
int ads1299_read_sample(const struct device *dev, ads1299_sample_t *sample);

/* Convertit un code 24 bits signé en µV :
 *   µV = code × 4 500 000 / (gain × 2^23)
 * VREF interne = 4,5 V (datasheet §9.3.1.3.4 ; ARCHITECTURE L133 indique
 * « 2,4 V » — contradiction documentée, on garde la valeur du datasheet).
 * Le résultat est borné à [-32768, 32767] : la plage int16 µV du wire
 * (±32,767 mV) ne couvre pas la pleine échelle ADC (±750 mV à gain ×6)
 * — ouverture O6, à valider. */
int32_t ads1299_code_to_uv(int32_t code, uint8_t gain_x);

/* Vrai si le register ID indique un ADS1299 (ID[3:0] = 0b1110). */
bool ads1299_id_ok(const struct device *dev);

#ifdef __cplusplus
}
#endif

#endif /* MYOX_DRIVER_ADS1299_H_ */
