"""Faux backend d'authentification (P06) — double de test du backend réel.

FastAPI, état en mémoire : chaque ``create_app()`` repart de zéro.
Exécution in-process via ``httpx.ASGITransport`` (tests) ou uvicorn
(``python -m tests.fake_backend``, cible ``make fake-backend``).

Endpoints miroirs du contrat réel (feature 02) sous ``/api/v1/`` +
endpoints d'injection de pannes sous ``/admin/`` (hors contrat, réservés
aux tests). Sera étendu en P07/P08 (données, pannes réseau).
"""
