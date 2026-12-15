/*
 * max17048.c — wrapper fuel_gauge (voir max17048.h).
 */

#include "drivers/max17048.h"

#include <zephyr/drivers/fuel_gauge.h>
#include <zephyr/logging/log.h>
#include <zephyr/sys/util.h>

LOG_MODULE_REGISTER(max17048, CONFIG_LOG_DEFAULT_LEVEL);

const struct device *max17048_get(void)
{
	/* Instance unique : le nœud `maxim,max17048` est déclaré dans
	 * app.overlay (i2c1). DEVICE_DT_GET échouerait à la compilation si
	 * le nœud était absent — non souhaité ici (le nœud est requis). */
	static const struct device *dev =
		DEVICE_DT_GET(DT_COMPAT_GET_ANY_STATUS_OKAY(maxim_max17048));

	if (dev == NULL || !device_is_ready(dev)) {
		return NULL;
	}

	return dev;
}

bool max17048_available(void)
{
	return max17048_get() != NULL;
}

int max17048_get_soc_pct(int *pct)
{
	const struct device *dev;
	union fuel_gauge_prop_val val;
	int err;

	if (pct == NULL) {
		return -EINVAL;
	}

	dev = max17048_get();
	if (dev == NULL) {
		return -ENODEV;
	}

	err = fuel_gauge_get_prop(dev, FUEL_GAUGE_RELATIVE_STATE_OF_CHARGE_PCT, &val);
	if (err != 0) {
		return err;
	}

	*pct = val.relative_state_of_charge_pct;

	return 0;
}

int max17048_get_voltage_uv(int32_t *uv)
{
	const struct device *dev;
	union fuel_gauge_prop_val val;
	int err;

	if (uv == NULL) {
		return -EINVAL;
	}

	dev = max17048_get();
	if (dev == NULL) {
		return -ENODEV;
	}

	err = fuel_gauge_get_prop(dev, FUEL_GAUGE_VOLTAGE_UV, &val);
	if (err != 0) {
		return err;
	}

	*uv = val.voltage_uv;

	return 0;
}
