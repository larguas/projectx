/*
 * wire.c — codec des trames binaires capteur ↔ client (« MyoX »)
 *
 * Contrat : `hardware/docs/SENSOR-WIRE.md` §2 (trame), §3 (types), §5 (CTRL).
 * Code volontairement portable (stdlib C uniquement) — testé sur hôte via
 * `tests/test_wire.c` (voir tests/Makefile).
 */

#include "wire.h"

/* -------------------------------------------------------------------------- */
/* CRC16/CCITT-FALSE (poly 0x1021, init 0xFFFF, sans réflexion, sans xorout)    */
/* -------------------------------------------------------------------------- */

/* Calcul bitwise : petit, lisible, sans table en ROM (le nRF52840 a la place
 * pour la table, mais la version bitwise suffit au débit visé — le CRC est
 * calculé sur ≤ 175 o/trame, ~1400 itérations de boucle interne à 2 kHz EMG,
 * négligeable à 64 MHz). */
uint16_t wire_crc16_ccitt_false(const uint8_t *data, size_t len)
{
	uint16_t crc = 0xFFFFu;

	if (data == NULL) {
		return crc;
	}

	for (size_t i = 0; i < len; i++) {
		crc ^= (uint16_t)((uint16_t)data[i] << 8);
		for (int bit = 0; bit < 8; bit++) {
			if ((crc & 0x8000u) != 0u) {
				crc = (uint16_t)((crc << 1) ^ 0x1021u);
			} else {
				crc = (uint16_t)(crc << 1);
			}
		}
	}

	return crc;
}

/* -------------------------------------------------------------------------- */
/* Séquence                                                                     */
/* -------------------------------------------------------------------------- */

uint32_t wire_seq_next(wire_seq_t *seq)
{
	if (seq == NULL) {
		return 0u;
	}
	/* Incrémentation modulo 2^32 naturelle (débordement « géré » : le client
	 * détecte la reprise et rebase — SENSOR-WIRE §4.1/§4.2). */
	return seq->next++;
}

/* -------------------------------------------------------------------------- */
/* Helpers little-endian                                                        */
/* -------------------------------------------------------------------------- */

void wire_put_u16_le(uint8_t *p, uint16_t v)
{
	p[0] = (uint8_t)(v & 0xFFu);
	p[1] = (uint8_t)((v >> 8) & 0xFFu);
}

void wire_put_u32_le(uint8_t *p, uint32_t v)
{
	p[0] = (uint8_t)(v & 0xFFu);
	p[1] = (uint8_t)((v >> 8) & 0xFFu);
	p[2] = (uint8_t)((v >> 16) & 0xFFu);
	p[3] = (uint8_t)(v >> 24);
}

uint16_t wire_get_u16_le(const uint8_t *p)
{
	return (uint16_t)((uint16_t)p[0] | ((uint16_t)p[1] << 8));
}

uint32_t wire_get_u32_le(const uint8_t *p)
{
	return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) |
	       ((uint32_t)p[3] << 24);
}

/* -------------------------------------------------------------------------- */
/* Construction                                                                 */
/* -------------------------------------------------------------------------- */

int wire_frame_build(uint8_t *buf, size_t buf_size, uint8_t type, uint32_t seq,
		     uint32_t ts_us, const uint8_t *payload, uint16_t payload_len,
		     size_t *out_len)
{
	size_t total;

	if (buf == NULL || out_len == NULL) {
		return WIRE_ERR_PARAM;
	}
	if (payload_len > 0u && payload == NULL) {
		return WIRE_ERR_PARAM;
	}
	if ((size_t)payload_len > WIRE_MAX_PAYLOAD) {
		return WIRE_ERR_BUF; /* trame > 175 o : interdite par la spec (§1.1) */
	}

	total = (size_t)WIRE_HDR_LEN + (size_t)payload_len + WIRE_CRC_LEN;
	if (buf_size < total) {
		return WIRE_ERR_BUF;
	}

	buf[0] = WIRE_SYNC0;
	buf[1] = WIRE_SYNC1;
	buf[2] = type;
	wire_put_u32_le(&buf[3], seq);
	wire_put_u32_le(&buf[7], ts_us);
	wire_put_u16_le(&buf[11], payload_len);

	if (payload_len > 0u) {
		for (uint16_t i = 0; i < payload_len; i++) {
			buf[WIRE_HDR_LEN + i] = payload[i];
		}
	}

	/* CRC sur `type` → fin de `payload` (SENSOR-WIRE §2) :
	 * offsets 2 → 12+payload_len, soit WIRE_HDR_LEN - 2 (en-tête hors sync)
	 * + payload_len octets. */
	uint16_t crc = wire_crc16_ccitt_false(&buf[2], (size_t)WIRE_HDR_LEN - 2u +
						      (size_t)payload_len);
	wire_put_u16_le(&buf[WIRE_HDR_LEN + payload_len], crc);

	*out_len = total;
	return WIRE_OK;
}

/* -------------------------------------------------------------------------- */
/* Analyse                                                                      */
/* -------------------------------------------------------------------------- */

int wire_frame_parse(const uint8_t *buf, size_t buf_size, wire_frame_t *out)
{
	uint16_t len;
	uint16_t crc_rx;
	uint16_t crc_calc;

	if (buf == NULL || out == NULL) {
		return WIRE_ERR_PARAM;
	}
	if (buf_size < WIRE_OVERHEAD) {
		return WIRE_ERR_LEN;
	}
	if (buf[0] != WIRE_SYNC0 || buf[1] != WIRE_SYNC1) {
		return WIRE_ERR_SYNC;
	}

	len = wire_get_u16_le(&buf[11]);

	/* len doit correspondre exactement à ce qui reste après l'en-tête (le CRC
	 * est collé à la fin : toute trame tronquée/empilée est rejetée). */
	if ((size_t)len != buf_size - WIRE_HDR_LEN - WIRE_CRC_LEN) {
		return WIRE_ERR_LEN;
	}
	if (len > WIRE_MAX_PAYLOAD) {
		return WIRE_ERR_LEN;
	}

	crc_rx = wire_get_u16_le(&buf[WIRE_HDR_LEN + len]);
	crc_calc = wire_crc16_ccitt_false(&buf[2], (size_t)WIRE_HDR_LEN - 2u + (size_t)len);
	if (crc_rx != crc_calc) {
		return WIRE_ERR_CRC;
	}

	out->type = buf[2];
	out->seq = wire_get_u32_le(&buf[3]);
	out->ts_us = wire_get_u32_le(&buf[7]);
	out->payload = (len > 0u) ? &buf[WIRE_HDR_LEN] : NULL;
	out->payload_len = len;

	return WIRE_OK;
}
