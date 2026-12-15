/*
 * emg_pipeline.c — voir emg_pipeline.h.
 *
 * Batch EMG : 40 échantillons × 2 voies × 2 o (int16 µV LE entrelacés)
 * = 160 o = WIRE_MAX_PAYLOAD — une trame wire pleine, exactement
 * 20 ms de données à 2000 SPS (SENSOR-WIRE §3.1).
 */

#include "emg_pipeline.h"

#include <zephyr/drivers/gpio.h>
#include <zephyr/logging/log.h>

#include "drivers/ads1299.h"
#include "stream.h"
#include "wire.h"

LOG_MODULE_REGISTER(emg_pipeline, CONFIG_LOG_DEFAULT_LEVEL);

/* Batch : 20 ms à 2000 SPS. */
#define EMG_BATCH_SAMPLES 40
#define EMG_CHANNELS 2
/* 40 × 2 × 2 = 160 o — exactement WIRE_MAX_PAYLOAD. */
#define EMG_PAYLOAD_LEN (EMG_BATCH_SAMPLES * EMG_CHANNELS * 2)
BUILD_ASSERT(EMG_PAYLOAD_LEN <= WIRE_MAX_PAYLOAD, "batch EMG > payload wire max");

#define EMG_THREAD_STACK 1536
#define EMG_THREAD_PRIO 5 /* au-dessus de stream_tx (6) : ne pas perdre de DRDY */

static const struct device *ads_dev;
static struct k_msgq *out_q;
static bool active;
static uint32_t dropped;

/* Sémaphore donné par l'interruption DRDY (contexte ISR).
 * Défini statiquement : le thread d'acquisition démarre au boot, avant
 * emg_pipeline_init(). */
K_SEM_DEFINE(drdy_sem, 0, 1); /* binaire : un DRDY en attente maximum */

#if DT_NODE_EXISTS(DT_NODELABEL(ads1299))

static const struct gpio_dt_spec drdy =
	GPIO_DT_SPEC_GET(DT_NODELABEL(ads1299), drdy_gpios);

/* Signature du handler en Zephyr 4.5 : (port, cb, pins) — le port
 * GPIO passe en premier argument (gpio_callback_handler_t). */
static void drdy_callback(const struct device *port, struct gpio_callback *cb,
			  gpio_port_pins_t pins)
{
	ARG_UNUSED(port);
	ARG_UNUSED(cb);
	ARG_UNUSED(pins);

	/* ISR : uniquement sémaphoriser. La lecture SPI se fait en thread. */
	k_sem_give(&drdy_sem);
}

static struct gpio_callback drdy_cb;

static int drdy_irq_enable(void)
{
	/* Zephyr 4.5 : gpio_init_callback est void (aucune erreur possible). */
	gpio_init_callback(&drdy_cb, drdy_callback, BIT(drdy.pin));

	/* DRDY ADS1299 : front descendant = donnée prête (active-low via
	 * la propriété DT, mais le front est géré explicitement ici). */
	return gpio_pin_interrupt_configure_dt(&drdy, GPIO_INT_EDGE_FALLING);
}

static int drdy_irq_disable(void)
{
	return gpio_pin_interrupt_configure_dt(&drdy, GPIO_INT_DISABLE);
}

#else /* ADS1299 absent du devicetree : mode stub. */

static int drdy_irq_enable(void)
{
	return 0;
}

static int drdy_irq_disable(void)
{
	return 0;
}

#endif /* DT_NODE_EXISTS(DT_NODELABEL(ads1299)) */

static void emg_thread(void *p1, void *p2, void *p3)
{
	ARG_UNUSED(p1);
	ARG_UNUSED(p2);
	ARG_UNUSED(p3);

	/* Batch en attente : [échantillon][voie] en µV. */
	static int16_t batch[EMG_BATCH_SAMPLES][EMG_CHANNELS];
	static uint8_t batch_len;

	while (true) {
		/* Attente du front DRDY (ou arrêt demandé). */
		k_sem_take(&drdy_sem, K_FOREVER);

		if (!active) {
			continue;
		}

		ads1299_sample_t s;

		if (ads1299_read_sample(ads_dev, &s) != 0) {
			/* Erreur SPI : on ignore le tick (resync par seq). */
			continue;
		}

		batch[batch_len][0] = (int16_t)ads1299_code_to_uv(s.ch0, ADS1299_PGA_GAIN);
		batch[batch_len][1] = (int16_t)ads1299_code_to_uv(s.ch1, ADS1299_PGA_GAIN);
		batch_len++;

		if (batch_len < EMG_BATCH_SAMPLES) {
			continue;
		}

		/* Batch complet : encodage LE entrelacé ch0/ch1. */
		struct stream_msg msg = { .type = WIRE_TYPE_EMG_RAW };
		size_t off = 0;

		for (uint8_t i = 0; i < EMG_BATCH_SAMPLES; i++) {
			for (uint8_t c = 0; c < EMG_CHANNELS; c++) {
				wire_put_u16_le(&msg.payload[off], (uint16_t)batch[i][c]);
				off += 2;
			}
		}
		msg.len = (uint16_t)off;
		batch_len = 0;

		if (k_msgq_put(out_q, &msg, K_NO_WAIT) != 0) {
			dropped++;
		}
	}
}

K_THREAD_DEFINE(emg_tid, EMG_THREAD_STACK, emg_thread,
		NULL, NULL, NULL, EMG_THREAD_PRIO, 0, 0);

int emg_pipeline_init(struct k_msgq *q)
{
	if (q == NULL) {
		return -EINVAL;
	}
	out_q = q;

#if DT_NODE_EXISTS(DT_NODELABEL(ads1299))
	int err;

	/* Device résolu à la compilation (le pilote src/drivers/ads1299.c
	 * le déclare via DEVICE_DT_INST_DEFINE ; DT_LABEL n'existe plus en
	 * Zephyr 4.x — d'où DEVICE_DT_GET). */
	ads_dev = DEVICE_DT_GET(DT_NODELABEL(ads1299));
	if (ads_dev == NULL || !device_is_ready(ads_dev)) {
		LOG_WRN("ADS1299 indisponible : flux EMG desactive");
		ads_dev = NULL;
		active = false;
		return 0; /* dégradation gracieuse */
	}

	k_sem_reset(&drdy_sem); /* purge d'un éventuel front résiduel */

	err = drdy_irq_enable();
	if (err != 0) {
		LOG_ERR("interruption DRDY impossible: %d", err);
		ads_dev = NULL;
		active = false;
		return err;
	}

	active = true;
	LOG_INF("pipeline EMG pret : %s (2000 SPS, batch 20 ms)", ads_dev->name);
#else
	LOG_WRN("noeud ADS1299 absent du devicetree : flux EMG desactive");
	active = false;
#endif

	return 0;
}

int emg_pipeline_start(void)
{
	if (ads_dev == NULL) {
		return -ENODEV;
	}

	/* (Ré)arme l'interruption DRDY : emg_pipeline_stop la désarme. */
	int err = drdy_irq_enable();

	if (err != 0) {
		LOG_ERR("interruption DRDY impossible: %d", err);
		return err;
	}

	err = ads1299_start(ads_dev);

	if (err == 0) {
		active = true;
	}

	return err;
}

int emg_pipeline_stop(void)
{
	if (ads_dev == NULL) {
		return -ENODEV;
	}

	active = false;

	int err = ads1299_stop(ads_dev);

	/* Désarme l'interruption DRDY (AFE en standby : plus de front,
	 * évite toute wake-up parasite — conso batterie). */
	(void)drdy_irq_disable();

	return err;
}

bool emg_pipeline_active(void)
{
	return active;
}

uint32_t emg_pipeline_dropped(void)
{
	return dropped;
}
