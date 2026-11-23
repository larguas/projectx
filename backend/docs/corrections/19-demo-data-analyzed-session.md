# 19 — Aucune séance de démonstration analysée dans les données seedées

## Problème constaté

La commande `seed_demo_data` (``make seed``) créait des séances terminées /
annulées avec annotations, mais **aucune** n'avait de run d'analyse : pas de
capteur attaché, pas de canaux déclarés, pas de blocs de données ingérés, pas
de finalisation, pas de `AnalysisRun`. Or le critère E2E de la feature 11
(`frontend/docs/F11-session-analytics.md`) exige « E2E contre le vrai backend
**sur une séance de démonstration analysée** » — sans celle-ci, les écrans
analytics (dernier run, liste des runs, signaux décimés) ne pouvaient être testés
que sur du vide : `GET /api/v1/sessions/{id}/analytics/` répondait 404
(`no_run`) pour toutes les séances démo.

## Correction

La séance **Bench Press** de Camille Dubois (spec dans `ANALYZED_SESSIONS` de
`apps/accounts/management/commands/seed_demo_data.py` — généralisée depuis en
15 séances analysées, 3 par sportif) est désormais rejouée sur le
**vrai pipeline d'acquisition et d'analyse**, en synchrones :

1. **Capteur + canaux déclarés** — modèle de catalogue `DeviceModel` « EMG
   Labs / FlexiPatch 8 » (capacités EMG : 8 canaux max, 16 bits, taux
   250/500/1000 Hz) et appareil `Device` au numéro de série stable
   `FP8-000142`, propriétaire Camille. Deux `SessionChannel` (rôle `primary`) :
   canal 1 = grand pectoral **droit**, canal 2 = grand pectoral **gauche**
   (muscle latéralisé de la bibliothèque seedée), `emg_raw`. L'invariant
   « appareils == canaux » est respecté.
2. **Ingestion des blocs du protocole v1.0** — 12 blocs × 5 000 échantillons à
   500 Hz (10 s chacun → 120 s d'acquisition, couvrant les annotations de la
   séance : séries 0–45 s et 60–105 s). Chaque bloc est validé par le
   `BlockSerializer` strict puis ingéré via **`ingest_block`** (le service réel
   : checksums SHA-256, détection de doublon, limites `INGEST_MAX_BLOCKS_PER_REQUEST`
   / `INGEST_MAX_SAMPLES_PER_BLOCK`). Le signal EMG est **déterministe**
   (bruit LCG filtré passe-bas du premier ordre, aligné sur l'enveloppe des
   séries : repos ~±120 unités brutes, bursts ~±4 800 — loin de la pleine
   échelle ADC ±32 768) : mêmes entrées → mêmes échantillons → même checksum.
   `acquisition_timestamp` suit `session.started_at` ; `client_sent_at` est
   l'instant du seed (estimation réaliste du décalage d'horloge).
3. **Finalisation** — **`finalize_session`** consolide les blocs en fichiers
   bruts `.npz` (`RawFile`), comme la tâche Celery de production.
4. **Run d'analyse** — création d'un `AnalysisRun` (PENDING, déclenchement
   AUTO, `ALGORITHM_VERSION`, paramètres vides) puis exécution via
   **`execute_run`** + **`record_run_completion`** : les mêmes services que la
   tâche Celery, appelés directement.

Les transitions de statut (`completed → recording` avant ingestion, retour à
`completed` après) passent par des mises à jour ciblées, car le seed ne passe
pas par les endpoints (l'ingestion exige le statut `recording`, même règle que
l'API).

### Pourquoi en synchrone et non via Celery ?

Les données de démo ne doivent **dépendre d'aucun worker** : `make seed` doit
fonctionner dans un environnement neuf sans infrastructure asynchrone. En
production, c'est le hook `on_session_completed` qui chaîne finalisation → run
automatique via Celery ; ici, on appelle les mêmes services à la main, avec les
mêmes règles de validation.

### Idempotence

- Si un run **SUCCEEDED** existe déjà pour la séance, rien n'est refait.
- Un seed **partiel** (blocs ingérés sans finalisation, run en échec…) est
  complété : l'ingestion est sautée si des blocs existent déjà, la
  finalisation et le run sont rejoués.
- En cas d'échec (bloc rejeté par `ingest_block`, run non réussi), la commande
  lève `CommandError` — le seed ne « passe » pas silencieusement une séance à
  moitié analysée.

La ligne de résumé affiche désormais le nombre de séances analysées
(`Séances analysées : N`).

## Comportement attendu côté API

Pour la séance Bench Press de Camille (et uniquement celle-ci) :

- `GET /api/v1/sessions/{id}/analytics/` → **200** avec les métriques par
  canal (`quality_score`, `rms`, `mav`, `iemg`, `peak`, fréquences,
  `envelope`, `activation`) et le dernier run réussi ;
- `GET /api/v1/sessions/{id}/analytics/runs/` → **200**, tableau simple d'un
  run SUCCEEDED (contrat de la correction 18) ;
- les caveats du run sont attendues et **normales** : `setup_not_declared`
  (la séance démo est créée sans setup déclaré) et `no_applicable_calibration`
  (aucune calibration MVC applicable) — les métriques sont donc des valeurs
  brutes, non normalisées. Ce n'est pas une erreur : c'est le comportement du
  pipeline documenté (doc 09).

Les autres séances démo restent sans données d'acquisition (leurs écrans
analytics affichent l'état « aucune analyse »).

## Tests

- La suite existante (`make check`) couvre le pipeline rejoué : `ingest_block`,
  `finalize_session`, `execute_run` / `record_run_completion` et les vues
  analytics sont testés indépendamment ; la commande elle-même est un
  orchestrateur de ces services.
- Vérification manuelle sur l'environnement de dev : `make seed` puis
  `GET /api/v1/sessions/{id}/analytics/` (200 + métriques) et
  `GET /api/v1/sessions/{id}/analytics/runs/` (tableau simple, un run SUCCEEDED).

## À savoir côté frontend

- Le critère E2E « sur une séance de démonstration analysée » est désormais
  satisfait : après `make seed`, la séance **Bench Press** de
  **camille.dubois@example.com** (mdp `larguas`) porte un run d'analyse réussi.
- Le coach **julien.martin@example.com** a un grant actif avec le scope
  `analytics:read` sur Camille : l'écran analytics est testable aussi depuis
  son compte (chemin de lecture déléguée).
- Les caveats `setup_not_declared` / `no_applicable_calibration` s'affichent
  dans l'UI : c'est attendu pour la séance démo, pas un défaut.
