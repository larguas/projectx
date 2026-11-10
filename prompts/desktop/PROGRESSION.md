# Progression — séquence P03 → P15 (module PC sensor-relay)

Tenue par l'orchestrateur. Une feature = une session `opencode run`.
Hash de base de la séquence : `d7e7776` (docs(prompts): reorganize into backend/desktop/frontend).

## P03 — Interface capteur, Device Manager, capteur simulé/replay
- Statut : terminée (après 1 relance sur état rouge)
- Session(s) : `ses_e39ced334ffeAIHDUClgkIwW4p` (P03 — Adapters & replay), puis retry `ses_e39c2b392ffeEkw01ygYrWOVt5` ; continuation(s) : 0, relance échec : 1
- Commits : `d7e7776..HEAD` → `11d5a6e`, `61c3ee9`, `9903f26`, `a11294f`, `54803f4`
- Décisions notables : contrat capteur unique (profil + parser pur + transport, décision n°2) en `adapters/base.py`+`types.py` ; `DeviceManager` avec reconnexion auto backoff plafonné et horloge injectable ; `ReplayAdapter`/`SyntheticAdapter` déterministes (seed) avec injection de fautes ; suite de contrat réutilisable `tests/adapters/contract.py` pour P10/P11 ; CLI démo `emg-agent sensors scan --adapter synthetic|replay`.
- Points ouverts : branchement pipeline P04 et `make run-fake` (P08) à venir ; adaptateurs réels BLE/série (P10/P11) devront réutiliser la suite de contrat ; échantillon réel anonymisé du spike à intégrer dans `tests/data/` quand disponible.
- À corriger côté backend : aucun point nouveau. Rappels inchangés : idempotence/`client_sent_at` sur rejeu de bloc (risque faux 409, phase B P07) ; fin de séance hors ligne hors MVP.
- Note orchestrateur : la session initiale a livré 5/5 tâches cochées + 4 commits mais `make check` restait rouge (3 ruff UP037 non relancés après les derniers patches). Retry avec le même prompt : correction lint commitée (`54803f4`), `make check` vert (120 passed, 1 skipped).
