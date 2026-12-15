# Makefile — tests unitaires hôte du firmware MyoX
#
# Les tests du codec wire (src/wire.c) sont volontairement portables (stdlib C
# uniquement) : ils compilent et tournent sans Zephyr ni cible embarquée.
#
# Usage :
#   make -C tests        # compile et exécute
#   make -C tests clean
#
# (Alternative documentée dans README.md : ztest sur board_native via
#  `west build -t run` — non retenu ici car plus lourd à installer pour un
#  bénéfice nul sur ce codec qui n'a aucune dépendance Zephyr.)

CC ?= cc
CFLAGS ?= -std=c11 -Wall -Wextra -Werror -O2 -g
CFLAGS += -I../src

BUILD := build
TEST_BIN := $(BUILD)/test_wire

SRCS := test_wire.c ../src/wire.c

.PHONY: all run clean

all: $(TEST_BIN)

$(TEST_BIN): $(SRCS) ../src/wire.h
	@mkdir -p $(BUILD)
	$(CC) $(CFLAGS) $(SRCS) -o $@

run: $(TEST_BIN)
	./$(TEST_BIN)

clean:
	rm -rf $(BUILD)
