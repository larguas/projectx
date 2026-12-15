/*
 * test_wire.c — tests unitaires du codec wire (hôte, sans Zephyr)
 *
 * Compilation et exécution (voir tests/Makefile) :
 *   make -C tests run
 *
 * Couvre : CRC16-CCITT-FALSE (vecteur de contrôle standard), encodage
 * little-endian, construction/analyse aller-retour, rejet sync/CRC/longueur,
 * limite 175 o/trame, débordement du compteur de séquence.
 */

#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "wire.h"

static int tests_run = 0;
static int tests_failed = 0;

#define CHECK(cond)                                                                 \
	do {                                                                   \
		tests_run++;                                                     \
		if (!(cond)) {                                                     \
			tests_failed++;                                              \
			printf("  ÉCHEC %s:%d : %s\n", __FILE__, __LINE__, #cond); \
		}                                                                  \
	} while (0)

/* -------------------------------------------------------------------------- */
/* CRC16-CCITT-FALSE                                                            */
/* -------------------------------------------------------------------------- */

static void test_crc_check_vector(void)
{
	/* Vecteur de contrôle standard CRC16/CCITT-FALSE : « 123456789 » → 0x29B1 */
	static const uint8_t msg[] = "123456789";

	CHECK(wire_crc16_ccitt_false(msg, sizeof(msg) - 1u) == 0x29B1u);
}

static void test_crc_empty(void)
{
	/* Entrée vide : CRC = valeur d'initialisation */
	CHECK(wire_crc16_ccitt_false((const uint8_t *)"", 0u) == 0xFFFFu);
}

static void test_crc_single_byte(void)
{
	/* Sensibilité : un bit different doit changer le CRC. */
	uint8_t a = 0x00u;
	uint8_t b = 0x01u;

	CHECK(wire_crc16_ccitt_false(&a, 1u) != wire_crc16_ccitt_false(&b, 1u));
}

/* Implémentation CRC de référence IndéPENDANTE : forme « XOR externe »
 * (bit de message XORé avec le MSB courant avant décalage) — même algorithme
 * que wire.c mais écriture structurellement différente, ancrée par le vecteur
 * standard 0x29B1. Sert à vérifier wire_crc16_ccitt_false sans dépendre du
 * codec lui-même (évite les bugs « auto-cohérents mais faux »). */
static uint16_t crc_ref(const uint8_t *data, size_t len)
{
	uint16_t crc = 0xFFFFu;

	for (size_t i = 0; i < len; i++) {
		uint8_t b = data[i];

		for (int bit = 7; bit >= 0; bit--) {
			uint8_t feedback = (uint8_t)(((crc >> 15) ^ ((b >> bit) & 1u)) & 1u);

			crc = (uint16_t)(crc << 1);
			if (feedback != 0u) {
				crc = (uint16_t)(crc ^ 0x1021u);
			}
		}
	}
	return crc;
}

static void test_crc_matches_reference(void)
{
	/* Les deux implémentations doivent concorder sur tout message. */
	static const char *msgs[] = {"", "A", "hello myox", "123456789",
				     "\xA5\x5A\x01\x02\x03"};

	for (size_t i = 0; i < sizeof(msgs) / sizeof(msgs[0]); i++) {
		CHECK(wire_crc16_ccitt_false((const uint8_t *)msgs[i], strlen(msgs[i])) ==
		      crc_ref((const uint8_t *)msgs[i], strlen(msgs[i])));
	}
	/* Vecteur standard en plus (round-trip contre la référence) */
	CHECK(crc_ref((const uint8_t *)"123456789", 9u) == 0x29B1u);
}

/* Trame construite à la main selon le layout SENSOR-WIRE §2 (indépendant du
 * wire_frame_build) : doit être acceptée par wire_frame_parse. */
static void test_parse_handmade_frame(void)
{
	/* trame STATUS, seq=1, ts=2, payload = {0xAA, 0x55} */
	uint8_t frame[WIRE_OVERHEAD + 2];
	uint8_t crc_bytes[2];
	size_t off = 0;

	frame[off++] = 0xA5u;
	frame[off++] = 0x5Au;
	frame[off++] = WIRE_TYPE_STATUS;
	wire_put_u32_le(&frame[off], 1u);
	off += 4;
	wire_put_u32_le(&frame[off], 2u);
	off += 4;
	wire_put_u16_le(&frame[off], 2u);
	off += 2;
	frame[off++] = 0xAAu;
	frame[off++] = 0x55u;

	/* CRC sur type → fin de payload : offsets 2 → off-1 */
	uint16_t crc = crc_ref(&frame[2], (size_t)off - 2u);
	crc_bytes[0] = (uint8_t)(crc & 0xFFu);
	crc_bytes[1] = (uint8_t)((crc >> 8) & 0xFFu);
	frame[off++] = crc_bytes[0];
	frame[off++] = crc_bytes[1];

	CHECK(off == sizeof(frame));

	wire_frame_t parsed;
	CHECK(wire_frame_parse(frame, sizeof(frame), &parsed) == WIRE_OK);
	CHECK(parsed.type == WIRE_TYPE_STATUS);
	CHECK(parsed.seq == 1u);
	CHECK(parsed.ts_us == 2u);
	CHECK(parsed.payload_len == 2u);
	CHECK(parsed.payload[0] == 0xAAu && parsed.payload[1] == 0x55u);
}

/* -------------------------------------------------------------------------- */
/* Helpers little-endian                                                        */
/* -------------------------------------------------------------------------- */

static void test_le_helpers(void)
{
	uint8_t buf[4] = {0};

	wire_put_u16_le(buf, 0xABCDu);
	CHECK(buf[0] == 0xCDu && buf[1] == 0xABu);
	CHECK(wire_get_u16_le(buf) == 0xABCDu);

	wire_put_u32_le(buf, 0x12345678u);
	CHECK(buf[0] == 0x78u && buf[1] == 0x56u && buf[2] == 0x34u && buf[3] == 0x12u);
	CHECK(wire_get_u32_le(buf) == 0x12345678u);
}

/* -------------------------------------------------------------------------- */
/* Construction / analyse                                                       */
/* -------------------------------------------------------------------------- */

static void test_roundtrip_emg(void)
{
	/* Trame EMG_RAW type : batch 20 ms → 40 échantillons × 2 ch × 2 o = 160 o
	 * (SENSOR-WIRE §3.1) → trame totale 175 o. */
	static uint8_t payload[160];
	static uint8_t frame[WIRE_MAX_FRAME];
	size_t frame_len = 0;
	wire_frame_t parsed;

	for (size_t i = 0; i < sizeof(payload); i++) {
		payload[i] = (uint8_t)(i * 7u + 3u);
	}

	int rc = wire_frame_build(frame, sizeof(frame), WIRE_TYPE_EMG_RAW, 42u, 123456789u,
				  payload, sizeof(payload), &frame_len);
	CHECK(rc == WIRE_OK);
	CHECK(frame_len == 175u); /* 13 en-tête + 160 payload + 2 CRC */
	CHECK(frame[0] == 0xA5u && frame[1] == 0x5Au);
	CHECK(frame[2] == WIRE_TYPE_EMG_RAW);
	CHECK(wire_get_u32_le(&frame[3]) == 42u);
	CHECK(wire_get_u32_le(&frame[7]) == 123456789u);
	CHECK(wire_get_u16_le(&frame[11]) == 160u);

	rc = wire_frame_parse(frame, frame_len, &parsed);
	CHECK(rc == WIRE_OK);
	CHECK(parsed.type == WIRE_TYPE_EMG_RAW);
	CHECK(parsed.seq == 42u);
	CHECK(parsed.ts_us == 123456789u);
	CHECK(parsed.payload_len == 160u);
	CHECK(parsed.payload != NULL && memcmp(parsed.payload, payload, 160) == 0);
}

static void test_roundtrip_all_types(void)
{
	static const uint8_t types[] = {
		WIRE_TYPE_EMG_RAW, WIRE_TYPE_IMU_ACC, WIRE_TYPE_IMU_GYRO,
		WIRE_TYPE_LOG_CHUNK, WIRE_TYPE_STATUS, WIRE_TYPE_EVENT,
		/* types réservés / inconnus : le codec ne doit pas les rejeter */
		0x7Fu,
	};
	static uint8_t payload[8] = {1, 2, 3, 4, 5, 6, 7, 8};
	uint8_t frame[WIRE_OVERHEAD + sizeof(payload)];
	wire_frame_t parsed;

	for (size_t t = 0; t < sizeof(types); t++) {
		size_t frame_len = 0;
		int rc = wire_frame_build(frame, sizeof(frame), types[t], 7u, 999u, payload,
					  sizeof(payload), &frame_len);
		CHECK(rc == WIRE_OK);
		rc = wire_frame_parse(frame, frame_len, &parsed);
		CHECK(rc == WIRE_OK);
		CHECK(parsed.type == types[t]);
		CHECK(parsed.payload_len == sizeof(payload));
		CHECK(memcmp(parsed.payload, payload, sizeof(payload)) == 0);
	}
}

static void test_empty_payload(void)
{
	uint8_t frame[WIRE_OVERHEAD];
	size_t frame_len = 0;
	wire_frame_t parsed;

	int rc = wire_frame_build(frame, sizeof(frame), WIRE_CTRL_STOP_ACQ, 3u, 123u, NULL, 0u,
				  &frame_len);
	CHECK(rc == WIRE_OK);
	CHECK(frame_len == WIRE_OVERHEAD);

	rc = wire_frame_parse(frame, frame_len, &parsed);
	CHECK(rc == WIRE_OK);
	CHECK(parsed.type == WIRE_CTRL_STOP_ACQ);
	CHECK(parsed.payload_len == 0u);
	CHECK(parsed.payload == NULL);
}

/* -------------------------------------------------------------------------- */
/* Rejets                                                                       */
/* -------------------------------------------------------------------------- */

static void test_reject_bad_sync(void)
{
	static uint8_t payload[4] = {0};
	uint8_t frame[WIRE_OVERHEAD + sizeof(payload)];
	size_t frame_len = 0;
	wire_frame_t parsed;

	CHECK(wire_frame_build(frame, sizeof(frame), WIRE_TYPE_STATUS, 0u, 0u, payload,
			       sizeof(payload), &frame_len) == WIRE_OK);
	frame[0] = 0xA6u; /* sync corrompu */
	CHECK(wire_frame_parse(frame, frame_len, &parsed) == WIRE_ERR_SYNC);
}

static void test_reject_bad_crc(void)
{
	static uint8_t payload[4] = {0xDE, 0xAD, 0xBE, 0xEF};
	uint8_t frame[WIRE_OVERHEAD + sizeof(payload)];
	size_t frame_len = 0;
	wire_frame_t parsed;

	CHECK(wire_frame_build(frame, sizeof(frame), WIRE_TYPE_STATUS, 0u, 0u, payload,
			       sizeof(payload), &frame_len) == WIRE_OK);
	frame[WIRE_HDR_LEN] ^= 0xFFu; /* payload corrompu sans recalcul du CRC */
	CHECK(wire_frame_parse(frame, frame_len, &parsed) == WIRE_ERR_CRC);
}

static void test_reject_truncated(void)
{
	static uint8_t payload[60] = {0};
	uint8_t frame[WIRE_OVERHEAD + sizeof(payload)];
	size_t frame_len = 0;
	wire_frame_t parsed;

	CHECK(wire_frame_build(frame, sizeof(frame), WIRE_TYPE_EMG_RAW, 0u, 0u, payload,
			       sizeof(payload), &frame_len) == WIRE_OK);
	/* trame tronquée : len declared > bytes disponibles */
	CHECK(wire_frame_parse(frame, frame_len - 3u, &parsed) == WIRE_ERR_LEN);
	/* trame avec octets en trop */
	CHECK(wire_frame_parse(frame, frame_len + 1u, &parsed) == WIRE_ERR_LEN);
}

static void test_reject_oversize(void)
{
	static uint8_t payload[WIRE_MAX_PAYLOAD + 1u];
	uint8_t frame[WIRE_OVERHEAD + sizeof(payload)];
	size_t frame_len = 0;

	/* au-delà de 160 o de payload, la trame dépasserait 175 o (interdit §1.1) */
	CHECK(wire_frame_build(frame, sizeof(frame), WIRE_TYPE_LOG_CHUNK, 0u, 0u, payload,
			       sizeof(payload), &frame_len) == WIRE_ERR_BUF);
}

static void test_build_buf_too_small(void)
{
	static uint8_t payload[10];
	uint8_t frame[WIRE_OVERHEAD + 9u]; /* un octet trop court */
	size_t frame_len = 0;

	CHECK(wire_frame_build(frame, sizeof(frame), WIRE_TYPE_STATUS, 0u, 0u, payload,
			       sizeof(payload), &frame_len) == WIRE_ERR_BUF);
}

/* -------------------------------------------------------------------------- */
/* Séquence                                                                     */
/* -------------------------------------------------------------------------- */

static void test_seq_wrap(void)
{
	wire_seq_t seq = {.next = 0xFFFFFFFEu};

	CHECK(wire_seq_next(&seq) == 0xFFFFFFFEu);
	CHECK(wire_seq_next(&seq) == 0xFFFFFFFFu);
	CHECK(wire_seq_next(&seq) == 0x00000000u); /* repli naturel u32 */
	CHECK(seq.next == 0x00000001u);
}

/* -------------------------------------------------------------------------- */

int main(void)
{
	printf("tests codec wire (SENSOR-WIRE.md)\n");

	test_crc_check_vector();
	test_crc_empty();
	test_crc_single_byte();
	test_crc_matches_reference();
	test_parse_handmade_frame();
	test_le_helpers();
	test_roundtrip_emg();
	test_roundtrip_all_types();
	test_empty_payload();
	test_reject_bad_sync();
	test_reject_bad_crc();
	test_reject_truncated();
	test_reject_oversize();
	test_build_buf_too_small();
	test_seq_wrap();

	printf("%d tests, %d échec(s)\n", tests_run, tests_failed);
	return tests_failed == 0 ? 0 : 1;
}
