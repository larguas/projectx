"""Lance le faux backend en standalone (cible ``make fake-backend``).

Port par défaut : 8100 (modifiable via la variable d'environnement
``FAKE_BACKEND_PORT``). Usage typique : ``make run-fake`` (P08) ou test manuel.
"""

from __future__ import annotations

import os


def main() -> None:
    import uvicorn

    port = int(os.environ.get("FAKE_BACKEND_PORT", "8100"))
    uvicorn.run(
        "tests.fake_backend.app:create_app",
        factory=True,
        host="127.0.0.1",
        port=port,
        log_level="warning",
    )


if __name__ == "__main__":
    main()
