"""Interfaces de sortie du pipeline (P04)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Protocol

from emg_agent.protocol.models import Block


class BlockSink(Protocol):
    async def write(self, block: Block) -> None:
        """Reçoit un bloc formaté."""


class MemorySink:
    """Sink en mémoire pour les tests."""

    def __init__(self) -> None:
        self.blocks: list[Block] = []

    async def write(self, block: Block) -> None:
        self.blocks.append(block)


class JsonlFileSink:
    """Sink fichier JSONL (un bloc fil par ligne)."""

    def __init__(self, path: str | Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)

    async def write(self, block: Block) -> None:
        line = json.dumps(block.to_wire(), ensure_ascii=False)
        # écriture synchrone courte acceptable en P04 (fichier test) — P05 gère la persistence async
        with self.path.open("a", encoding="utf-8") as f:
            f.write(line + "\n")
