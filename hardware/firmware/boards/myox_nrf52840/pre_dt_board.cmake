#
# pre_dt_board.cmake — carte custom MyoX
#
# Identique à boards/nordic/nrf52840dk/pre_dt_board.cmake : suppression
# des avertissements « unique_unit_address_if_enabled » pour les
# chevauchements d'adresses internes au nrf52840_qiaa.dtsi
# (power@40000000 & clock@40000000 & hfclk@40000000 & lfclk@40000000 &
# bprot@40000000 ; acl@4001e000 & flash-controller@4001e000).
#
list(APPEND EXTRA_DTC_FLAGS "-Wno-unique_unit_address_if_enabled")
