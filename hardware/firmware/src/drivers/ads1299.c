/*
 * ads1299.c — pilote SPI de l'AFE EMG ADS1299 (voir ads1299.h).
 *
 * Séquence d'initialisation (datasheet SBAS499C §10.1.2 + en-tête brainboard) :
 *   1. PWDN haut + RESET bas, attente tPOR (~10 ms — à valider)
 *   2. impulsion RESET hardware (RESET bas ≥ 1 µs, puis haut)
 *   3. SDATAC (le device démarre en RDATAC ; les registres sont
 *      inaccessibles en RDATAC — datasheet §9.3.1.4.2)
 *   4. écriture CONFIG1/2/3 + CHnSET
 *   5. attente de stabilisation du buffer de référence (~150 ms — à valider)
 *   6. RDATAC armé ; START par ads1299_start().
 *
 * SPI : mode 1 (CPOL=0, CPHA=1), jusqu'à 4 MHz. Les registres CONFIG1/2/3
 * et CHnSET sont écrits via la commande WREG (cmd + addr + valeur).
 */

#include "drivers/ads1299.h"

#include <zephyr/kernel.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/drivers/spi.h>
#include <zephyr/logging/log.h>

/* Instance unique « ti,ads1299 » (app.overlay) : sans ce define,
 * DT_INST_FOREACH_STATUS_OKAY ne développe rien et AUCUN device n'est
 * enregistré (binding DT non requis — les propriétés sont lues en brut
 * depuis le devicetree). */
#define DT_DRV_COMPAT ti_ads1299

LOG_MODULE_REGISTER(ads1299, CONFIG_LOG_DEFAULT_LEVEL);

/* Timings — valeurs « à valider » sur matériel (OC1). */
#define ADS1299_TPOR_MS 10 /* temps de démarrage alimentation (tPOR) */
#define ADS1299_RESET_PULSE_US 10 /* impulsion RESET hardware (≥ 1 µs, brainboard) */
#define ADS1299_REFBUF_SETTLE_MS 150 /* stabilisation buffer de référence */

/* Valeurs de registre — vérifiées contre le datasheet (SBAS499C). */
/* CONFIG1 @2000 SPS : reserved (1<<7)|(1<<4) = 0x90, DR=011 (fMOD/512),
 * DAISY_EN=0 (mode daisy — la procédure basique TI le laisse à 0 ;
 * lecture multi-registre = 0xD3, à valider). */
#define ADS1299_CONFIG1_VAL 0x93u
/* CONFIG2 : défaut (test signal off). */
#define ADS1299_CONFIG2_VAL 0xC0u
/* CONFIG3 : PD_REFBUF=1 (buffer référence interne ACTIVÉ — actif haut,
 * contre-intuitif, confirmé datasheet §9.3.1.3.4), reserved (3<<5),
 * BIASREF_INT=1 (source BIAS = référence interne), PD_BIAS=1 (buffer BIAS
 * activé). Procédure basique TI = 0xE0 ; MyoX garde 0xEC (BIAS actif). */
#define ADS1299_CONFIG3_VAL 0xECu
/* CHnSET : PD=0, gain bits 6:4, MUX=000 (électrode). GAIN_6X = (3<<4). */
#define ADS1299_CHSET_GAIN_6X (3u << 4)
#define ADS1299_CHSET_ON (0u << 7)
#define ADS1299_CH12_VAL (ADS1299_CHSET_ON | ADS1299_CHSET_GAIN_6X) /* 0x30 */
/* Voies 3–8 éteintes (PD=1) : sortie à 0, séquence RDATAC inchangée. */
#define ADS1299_CH_OFF_VAL (1u << 7) /* 0x80 */

/* ID : DEVICE_ID ADS1299 = 0b1110 dans ID[3:0]. L'en-tête brainboard note
 * « ID[4:0] should be 11110 » ; on checke ID[3:0] avec un warning souple
 * (bit 4 dépend du lot — à valider OC1). */
#define ADS1299_ID_DEVICEID_MASK 0x0Fu
#define ADS1299_ID_DEVICEID_VAL 0x0Eu

/* Gain ×6 pour la conversion code → µV (PGA câblé sur les voies 1/2). */
#define ADS1299_GAIN_X 6u

struct ads1299_data {
	struct spi_dt_spec spi;

	struct gpio_dt_spec drdy;
	struct gpio_dt_spec start;
	struct gpio_dt_spec reset;
	struct gpio_dt_spec pwdn;

	bool running;
};

/* -------------------------------------------------------------------------- */
/* Primitives bas niveau                                                        */
/* -------------------------------------------------------------------------- */

/* Échange SPI plein-duplex (transceive) sur `len` octets.
 * struct spi_buf.buf est `void *` (non-const) en Zephyr 4.x alors que le
 * transceive ne fait que LIRE le buffer tx (jamais d'écriture par le
 * contrôleur) : conversion explicite, sans perte de sécurité ici. */
static int xfer(const struct ads1299_data *ctx, const uint8_t *tx, uint8_t *rx, size_t len)
{
	const struct spi_buf tx_buf = { .buf = (void *)tx, .len = len };
	const struct spi_buf rx_buf = { .buf = rx, .len = len };
	const struct spi_buf_set tx_set = { .buffers = &tx_buf, .count = 1 };
	const struct spi_buf_set rx_set = { .buffers = &rx_buf, .count = 1 };

	return spi_transceive_dt(&ctx->spi, &tx_set, &rx_set);
}

/* Écriture WREG d'un registre. Trame (datasheet SBAS499C §9.5.3.11) :
 * [cmd 010r_rrrr][n−1 = 00h pour 1 registre][valeur] — 3 octets.
 * rx_echo (facultatif) : 3e octet reçu — la datasheet ne garantit pas
 * d'écho sur WREG, lecture « best effort » uniquement. */
static int write_reg(const struct ads1299_data *ctx, uint8_t reg, uint8_t val,
		     uint8_t *rx_echo)
{
	const uint8_t tx[3] = { ADS1299_CMD_WREG(reg), 0x00u, val };
	uint8_t rx[3];
	int err;

	if (rx_echo != NULL) {
		rx_echo[0] = 0;
	}

	err = xfer(ctx, tx, rx, sizeof(tx));
	if (err != 0) {
		return err;
	}

	if (rx_echo != NULL) {
		rx_echo[0] = rx[2];
	}

	return 0;
}

/* Lecture d'un registre via RREG : commande 2 octets ([cmd][n−1 = 0]),
 * puis la valeur est clockée à partir du 17e front montant SCLK —
 * c.-à-d. le 3e octet de la transaction (datasheet SBAS499C §9.5.3.10,
 * Figure 48). */
static int read_reg(const struct ads1299_data *ctx, uint8_t reg, uint8_t *val)
{
	const uint8_t tx[3] = { ADS1299_CMD_RREG(reg), 0x00u, 0x00u };
	uint8_t rx[3];
	int err;

	err = xfer(ctx, tx, rx, sizeof(tx));
	if (err != 0) {
		return err;
	}

	*val = rx[2];

	return 0;
}

/* Impulsion RESET hardware : RESET bas ≥ 1 µs puis haut (brainboard). */
static void reset_pulse(const struct ads1299_data *ctx)
{
	gpio_pin_set_dt(&ctx->reset, 1); /* actif : RESET bas */
	k_busy_wait(ADS1299_RESET_PULSE_US);
	gpio_pin_set_dt(&ctx->reset, 0);
	k_busy_wait(ADS1299_RESET_PULSE_US);
}

/* -------------------------------------------------------------------------- */
/* API publique                                                                  */
/* -------------------------------------------------------------------------- */

int ads1299_init(const struct device *dev)
{
	struct ads1299_data *ctx = dev->data;
	uint8_t val;
	int err;

	if (!device_is_ready(ctx->spi.bus)) {
		LOG_ERR("SPI %s non pret", ctx->spi.bus->name);
		return -ENODEV;
	}

	/* Configuration des GPIO de contrôle. */
	const struct gpio_dt_spec *gpios[] = { &ctx->start, &ctx->reset, &ctx->pwdn };

	for (size_t i = 0; i < ARRAY_SIZE(gpios); i++) {
		if (!gpio_is_ready_dt(gpios[i])) {
			LOG_ERR("GPIO %s non pret", gpios[i]->port->name);
			return -ENODEV;
		}
		err = gpio_pin_configure_dt(gpios[i], GPIO_OUTPUT_INACTIVE);
		if (err != 0) {
			LOG_ERR("config GPIO %s: %d", gpios[i]->port->name, err);
			return err;
		}
	}

	if (!gpio_is_ready_dt(&ctx->drdy)) {
		LOG_ERR("GPIO DRDY non pret");
		return -ENODEV;
	}
	err = gpio_pin_configure_dt(&ctx->drdy, GPIO_INPUT);
	if (err != 0) {
		return err;
	}

	/* 1. PWDN actif (device éteint), RESET relâché, attente tPOR. */
	gpio_pin_set_dt(&ctx->pwdn, 1);
	gpio_pin_set_dt(&ctx->reset, 0);
	k_msleep(ADS1299_TPOR_MS);

	/* 2. Réveil : PWDN désactivé. */
	gpio_pin_set_dt(&ctx->pwdn, 0);
	k_msleep(ADS1299_TPOR_MS);

	/* 3. Reset hardware (le device sort en RDATAC). */
	reset_pulse(ctx);
	k_msleep(1);

	/* 4. SDATAC : obligatoire avant tout accès registre. */
	{
		const uint8_t cmd = ADS1299_CMD_SDATAC;
		uint8_t rx[1];

		err = xfer(ctx, &cmd, rx, 1);
		if (err != 0) {
			LOG_ERR("SDATAC echoue: %d", err);
			return err;
		}
	}

	/* 5. Vérification ID (souple : warning, pas d'échec dur). */
	if (read_reg(ctx, ADS1299_REG_ID, &val) == 0) {
		if ((val & ADS1299_ID_DEVICEID_MASK) != ADS1299_ID_DEVICEID_VAL) {
			LOG_WRN("ID ADS1299 inattendu: 0x%02X (attendu ID[3:0]=0x%02X)",
				val, ADS1299_ID_DEVICEID_VAL);
		} else {
			LOG_INF("ADS1299 detecte (ID=0x%02X)", val);
		}
	} else {
		LOG_WRN("lecture ID impossible (SPI ?)");
	}

	/* 6. Configuration : 2000 SPS, PGA ×6, ref + BIAS actifs. */
	const uint8_t cfg1 = ADS1299_CONFIG1_VAL;
	const uint8_t cfg2 = ADS1299_CONFIG2_VAL;
	const uint8_t cfg3 = ADS1299_CONFIG3_VAL;
	const uint8_t ch12 = ADS1299_CH12_VAL;
	const uint8_t ch_off = ADS1299_CH_OFF_VAL;

	struct {
		uint8_t reg;
		uint8_t val;
	} regs[] = {
		{ ADS1299_REG_CONFIG1, cfg1 },
		{ ADS1299_REG_CONFIG2, cfg2 },
		{ ADS1299_REG_CONFIG3, cfg3 },
		{ ADS1299_REG_CH1SET, ch12 },
		{ ADS1299_REG_CH2SET, ch12 },
		{ 0x07, ch_off }, /* CH3SET */
		{ 0x08, ch_off }, /* CH4SET */
		{ 0x09, ch_off }, /* CH5SET */
		{ 0x0A, ch_off }, /* CH6SET */
		{ 0x0B, ch_off }, /* CH7SET */
		{ 0x0C, ch_off }, /* CH8SET */
	};

	for (size_t i = 0; i < ARRAY_SIZE(regs); i++) {
		err = write_reg(ctx, regs[i].reg, regs[i].val, NULL);
		if (err != 0) {
			LOG_ERR("WREG 0x%02X echoue: %d", regs[i].reg, err);
			return err;
		}
	}

	/* 7. Stabilisation du buffer de référence (datasheet : ~100 ms typ.). */
	k_msleep(ADS1299_REFBUF_SETTLE_MS);

	/* 8. Armement RDATAC ; conversion non lancée (START à part). */
	{
		const uint8_t cmd = ADS1299_CMD_RDATAC;
		uint8_t rx[1];

		err = xfer(ctx, &cmd, rx, 1);
		if (err != 0) {
			LOG_ERR("RDATAC echoue: %d", err);
			return err;
		}
	}

	/* Reset du statut interne du pilote. */
	ctx->running = false;

	LOG_INF("ADS1299 initialise : 2000 SPS, PGA x6, VREF 4.5V interne");

	return 0;
}

int ads1299_start(const struct device *dev)
{
	struct ads1299_data *ctx = dev->data;
	int err;

	err = gpio_pin_set_dt(&ctx->start, 1);
	if (err != 0) {
		return err;
	}
	ctx->running = true;

	return 0;
}

int ads1299_stop(const struct device *dev)
{
	struct ads1299_data *ctx = dev->data;
	int err;

	err = gpio_pin_set_dt(&ctx->start, 0);
	if (err != 0) {
		return err;
	}
	ctx->running = false;

	/* Repasse en SDATAC : pratique pour la reconfiguration ultérieure. */
	{
		const uint8_t cmd = ADS1299_CMD_SDATAC;
		uint8_t rx[1];

		(void)xfer(ctx, &cmd, rx, 1); /* meilleur effort */
	}

	return 0;
}

int ads1299_read_sample(const struct device *dev, ads1299_sample_t *sample)
{
	struct ads1299_data *ctx = dev->data;
	uint8_t frame[ADS1299_RDATAC_FRAME_LEN];
	int err;

	if (sample == NULL) {
		return -EINVAL;
	}

	/* Trame RDATAC complète : 27 o en une transaction (DRDY déjà levé
	 * par l'appelant — voir emg_pipeline). */
	err = xfer(ctx, NULL, frame, sizeof(frame));
	if (err != 0) {
		return err;
	}

	/* Extraction des 3 octets signés MSB-first des voies 1 et 2.
	 * Les octets de statut (0–2) sont ignorés ici ; l'analyse des flags
	 * (lead-off, clip) est déléguée à emg_pipeline (phase 4). */
	int32_t raw0 = ((int32_t)(uint8_t)frame[ADS1299_CH1_OFFSET + 0] << 16) |
		       ((int32_t)(uint8_t)frame[ADS1299_CH1_OFFSET + 1] << 8) |
		       (int32_t)(uint8_t)frame[ADS1299_CH1_OFFSET + 2];
	int32_t raw1 = ((int32_t)(uint8_t)frame[ADS1299_CH2_OFFSET + 0] << 16) |
		       ((int32_t)(uint8_t)frame[ADS1299_CH2_OFFSET + 1] << 8) |
		       (int32_t)(uint8_t)frame[ADS1299_CH2_OFFSET + 2];

	/* Signe : bit 23 = MSB. */
	if (raw0 & 0x800000) {
		raw0 |= (int32_t)0xFF000000;
	}
	if (raw1 & 0x800000) {
		raw1 |= (int32_t)0xFF000000;
	}

	sample->ch0 = raw0;
	sample->ch1 = raw1;

	return 0;
}

int32_t ads1299_code_to_uv(int32_t code, uint8_t gain_x)
{
	/* µV = code × 4 500 000 / (gain × 2^23) — VREF interne 4,5 V.
	 * int64 intermédiaire pour éviter les débordements, arrondi au plus
	 * proche, puis clamp int16 (plage du payload wire — voir O6). */
	int64_t uv = ((int64_t)code * 4500000);
	int32_t denom = (int32_t)gain_x * (1 << 23);

	if (denom <= 0) {
		return 0;
	}

	/* Arrondi au plus proche : (a*2 + b) / (2b). */
	int64_t q = (uv >= 0) ? (uv * 2 + denom) / (2 * denom)
			      : -(((-uv) * 2 + denom) / (2 * denom));

	if (q > 32767) {
		q = 32767;
	}
	if (q < -32768) {
		q = -32768;
	}

	return (int32_t)q;
}

bool ads1299_id_ok(const struct device *dev)
{
	struct ads1299_data *ctx = dev->data;
	uint8_t val;

	if (read_reg(ctx, ADS1299_REG_ID, &val) != 0) {
		return false;
	}

	return (val & ADS1299_ID_DEVICEID_MASK) == ADS1299_ID_DEVICEID_VAL;
}

static int ads1299_init_device(const struct device *dev)
{
	return ads1299_init(dev);
}

/* Priorité d'init du device : 51 = CONFIG_SPI_INIT_PRIORITY (50) + 1,
 * pour que le bus SPI soit initialisé avant le ADS1299. Valeur
 * LITTÉRALE (et non l'expression) : Zephyr stringify le texte brut de
 * la priorité dans le nom de section (.z_init_POST_KERNEL_P_51_...) ;
 * une expression donnerait « P_50+1 » (4 caractères) que le script de
 * linkage n'accepte pas (wildcards P_?/P_??/P_??? = 1 à 3 chiffres) →
 * assert « Undefined initialization levels used » au link. */
#define ADS1299_DEFINE(n)                                                              \
	static struct ads1299_data ads1299_data_##n = {                              \
		.spi = SPI_DT_SPEC_INST_GET(n, SPI_WORD_SET(8) | SPI_MODE_CPHA), \
		.drdy = GPIO_DT_SPEC_INST_GET(n, drdy_gpios),                        \
		.start = GPIO_DT_SPEC_INST_GET(n, start_gpios),                      \
		.reset = GPIO_DT_SPEC_INST_GET(n, reset_gpios),                      \
		.pwdn = GPIO_DT_SPEC_INST_GET(n, pwdn_gpios),                        \
	};                                                                         \
										\
	DEVICE_DT_INST_DEFINE(n, ads1299_init_device, NULL, &ads1299_data_##n, NULL, \
			      POST_KERNEL, 51, NULL);

/* Instance unique (un seul ADS1299 par app). */
DT_INST_FOREACH_STATUS_OKAY(ADS1299_DEFINE)
