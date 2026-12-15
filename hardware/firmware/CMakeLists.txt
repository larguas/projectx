#
# CMakeLists.txt — application firmware capteur MyoX (Zephyr)
#
# Cible de développement : nrf52840dk/nrf52840 (voir app.overlay).
# Carte cible finale : module MyoX custom (boards/myox_nrf52840/, voir README).
#
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(myox_sensor)

target_sources(app PRIVATE
  src/main.c
  src/wire.c
  src/emg_pipeline.c
  src/imu_stream.c
  src/logger.c
  src/battery.c
  src/gatt_server.c
  src/ctrl.c
  src/drivers/ads1299.c
  src/drivers/max17048.c
)

# En-têtes applicatifs (wire.h, etc.) inclus en « <wire.h> » depuis src/.
target_include_directories(app PRIVATE src)
