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

## P04 — Pipeline : Collector, Validator, Buffer, Formatter
- Statut : terminée
- Session(s) : `ses_e39c0f623ffe7BcU2k25bmvbFJ` (P04 — Pipeline collector→formatter) ; continuation(s) : 0
- Commits : `5852378..HEAD` → `637b1de`, `503a29b`
- Décisions notables : chaîne complète capteur→collector (file bornée, overflow compté + événement critique, jamais silencieux)→validator (trous/doublons/désordre/wrap compteur, pertes par écart de temps en fallback, NaN/Inf, saturation, signal plat, fréquence mesurée)→buffer (multi-flux EMG/IMU, fermeture sur trou, vidage final)→formatter (`Block` P02, mappage canaux configurable, `dropped_samples`, validation schéma) ; `QualityReport` thread-safe consultable en direct ; sorties `MemorySink`/`JsonlFileSink` (outbox = P05).
- Points ouverts : raccordement outbox SQLite + uploader en P05/P07 ; réglages fins à exposer en config/CLI (durée bloc, modulo compteur, seuils, taille de file) et politique de mappage de canaux par profil capteur ; validation stricte de la propriété « concaténation = entrée − pertes » sur réordonnancement/duplication injectés.
- À corriger côté backend : RAS spécifique P04. Rappels existants : idempotence/`client_sent_at` sur rejeu (phase B P07) ; pas de démarrage de séance hors ligne (hors MVP).
- Note orchestrateur : incident `index.lock` transitoire en cours de session, géré par la session elle-même — les tests P04 ont été commités avec le doc dans `503a29b` (déclaré dans le compte rendu) ; tous les fichiers P04 sont bien versionnés, working tree propre.

## P06 — Authentification : flux « device code » et trousseau
- Statut : terminée
- Session(s) : `ses_e318e5c18ffeh2OKUQvnVfchay` (continuation de la séquence après P04, session dédiée P06) ; continuation(s) : 0
- Commits : `da8befe..HEAD` → `4866eaf`, `185717a`, `7556ad5`, `c118f8f`, `09dddd2`, `b1de77a`, `1b91977`
- Décisions notables : construit directement sur le contrat device code existant du backend, aucun changement backend requis ; faux backend FastAPI dans `tests/fake_backend/` (in-process via `httpx.ASGITransport`, standalone port 8100 via `make fake-backend`) avec JWT HS256 faits maison (sans PyJWT) et horloge injectable (`FakeClock`) pour les pannes (révocation, expiration, `slow_down`) ; jetons dans le keyring clé par `api_base_url`, fallback fichier 0600 réservé au dev (`--insecure-file-store`, avertissement visible) ; `AuthSession` : refresh avant expiration d'après la claim `exp` (marge 30 s, pas de vérification de signature locale), rotation atomique du refresh persistée immédiatement, verrou single-flight + double-check (10 requêtes parallèles → 1 refresh), un seul nouvel essai sur 401 puis état `reauth_required` (événement, jamais de boucle) ; CLI typer `login`/`logout`/`whoami` avec `--api-base-url`, logout = blacklist serveur puis suppression locale (conservée en cas d'échec réseau) ; `AuthSession.restore()` ajouté hors périmètre du doc pour whoami/logout (réinstalle une paire lue du stockage sans réécriture, événement `session_restaurée`) ; `GenericPlatform.open_url` no-op synchrone sous Linux/CI pour que l'ouverture du navigateur ne casse jamais le login ; masquage des logs prouvé par test sur flux réel : ni `device_code` ni jeton (initiaux + rotatifs) dans les logs JSON, `user_code` volontairement conservé (non sensible).
- Points ouverts : P07 branche `SessionAuth` sur le client métier et étend le faux backend aux endpoints métier ; Trousseau macOS réel couvert par un test marquer `macos` (auto-skip sous Linux) ; parcours navigateur réel non exercé en CI (`open_url` no-op, approbation simulée via `state.approve()`).
- À corriger côté backend : aucun.
