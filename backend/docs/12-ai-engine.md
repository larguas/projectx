# Feature 12 — Analyses avancées : insights structurés et assistant structuré

## Objectif
Exposer les « analyses avancées » d'une séance analysée sous forme de **cinq
insights structurés** (types toujours présents, ordre fixe) et un **assistant
structuré** qui répond à des questions en réutilisant UNIQUEMENT des résultats
déjà calculés — aucun recalcul, aucun texte libre, aucune conclusion médicale.

Règle scientifique : la fatigue est un **indicateur indirect**. La sortie API ne
contient jamais de texte libre ni de localisation, uniquement des codes de
caveat stables en snake_case (réutilisés quand ils existent déjà dans le
produit). L'assistant est derrière le réglage `AI_ASSISTANT_ENABLED` :
désactivé, les deux routes assistant renvoient 404 (la fonctionnalité est
absente, pas désactivée).

## Périmètre
Backend uniquement : service d'insights factorisé (`apps/analytics/insights.py`),
service d'assistant (`apps/analytics/assistant.py`), vues + URLs, sérialiseurs,
réglage, tests, schéma OpenAPI régénéré. Le frontend sera codé strictement sur
le schéma committé (contrat définitif).

## Hors périmètre
Frontend, modèles ML, rapports/exports (feature 11), notifications (feature 10).

## Endpoints
- `GET /api/v1/sessions/{id}/insights/` — operationId `sessions_insights`.
  Scope `analytics:read` ; séance inconnue OU non lisible → 404 sans révéler
  son existence. Lecture par un NON propriétaire tracée (`session.insights_viewed`,
  jamais bloquante). Run affiché = plus récent épinglé, sinon plus récent réussi
  (même règle que `/analytics/`). Erreurs : 409 `session_not_completed`,
  404 `no_run`.
- `GET /api/v1/assistant/` — operationId `assistant_status`. Flag désactivé →
  404. Renvoie `{enabled, suggested_questions}` : les identifiants
  d'intentions (le frontend les affine en libellés).
- `POST /api/v1/assistant/query/` — operationId `assistant_query`. Flag
  désactivé → 404. Corps : `athlete_id` (uuid requis), `question` (1–500
  caractères requis), optionnel `session_id` **OU** `period {from?, to?}` —
  mutuellement exclusifs (400 `invalid_context`) ; sans aucun des deux, période
  par défaut = 30 derniers jours. Sportif inconnu ou non lisible au scope
  `analytics:read` → 404. Lecture par un non propriétaire tracée
  (`assistant.query`).

## Formes de réponse

### Insights — `GET /sessions/{id}/insights/`
`{run_id, algorithm_version, insights: [… cinq éléments dans l'ordre fixe
muscle → movement → fatigue → balance → progress …]}`. Chaque insight :
`{type, sufficiency ("sufficient" | "limited" | "insufficient"), caveats, data}` ;
un insight `insufficient` a ses champs numériques à `null` (le frontend ne
formule alors aucune conclusion).

- **muscle** — top 3 canaux par rms moyen : `channels: [{channel_id,
  muscle_code, side, mean_rms, share_pct}]`. `share_pct` = part de la somme du
  top 3 (1 décimale) ; `muscle_code`/`side` viennent du placement déclaré
  (`null` si canal non déclaré). Suffisance : **sufficient** ≥ 1 canal mesuré
  avec placement ET `quality_score ≥ 80` (`MIN_QUALITY_SCORE`) ; **limited**
  mesuré sans placement (+ `setup_not_declared`) ; **insufficient** aucun
  résultat EMG. + `low_signal_quality` si un canal du top 3 a un score qualité
  < 80 ou non persisté.
- **movement** — `{repetition_count, angular_speed_mean, accel_norm_mean,
  duration_s}` (durée = max `window_end` des fenêtres). Sufficient si répétitions
  OU série IMU ; limited si l'un seulement ; insufficient sinon.
- **fatigue** — dérive de la fréquence médiane entre première et seconde moitié
  des fenêtres : `{drift_pct (1 décimale), direction ("increase" | "decrease" |
  "stable", stable si |dérive| < 5 %), windows_used}`. Sufficient ≥ 16 fenêtres à
  `median_freq` fini ; limited 8–15 ; insufficient < 8 — les deux derniers
  niveaux portent `insufficient_windows`.
- **balance** — paires gauche/droite du placement déclaré : `{pairs:
  [{muscle_code, left, right, diff_pct}], comparable}`. `diff_pct` relatif au
  côté le plus élevé ; `comparable` vrai seulement si chaque paire a les deux
  côtés. Sufficient ≥ 1 paire comparable ; limited paires mesurées mais aucune
  comparable (+ `one_side_only`) ; insufficient pas de placement déclaré
  (+ `setup_not_declared`). + `setup_not_detailed` si le setup n'est pas
  détaillé.
- **progress** — comparaison avec la séance analysée précédente du même sportif
  (même exercice s'il est déclaré) via `compare_sessions` : `{previous_session_id,
  level, reasons}`. Sufficient si `identical`/`equivalent` ; limited si
  `approximate`/`different` ; sinon insufficient (+ `no_previous_session`). Les
  caveats de comparabilité sont fusionnés dans l'insight.

Les caveats du run (`setup_not_declared`, `no_applicable_calibration`) sont
propagés sur les insights concernés ; si la séance porte une annotation
`kind="artifact"`, `artifact_sessions_present` est ajouté aux **cinq** insights
(signal qualité global).

### Assistant — `POST /assistant/query/`
Réponse : `{intent, refusal, answer, caveats, sources}`.

Ordre des contrôles : validation du corps → exclusion mutuelle
`session_id`/`period` (400 `invalid_context`) → lisibilité du sportif (404) →
**refus médical testé AVANT toute classification d'intention** : une question
contenant un mot-clé médical (FR/EN : douleur, blessure, maladie, diagnostic,
médical, santé, médecin, est-ce normal, pain, injury, disease, medical, doctor…)
renvoie `refusal = {"code": "medical"}` et `answer = null` — l'intention classée
est conservée, sinon `general`. Sans mot-clé médical mais hors domaine →
`intent = "unsupported"`, `answer = null`. Dans le domaine sans intention
précise → `general`.

Construction des réponses (réutilisation des services existants, **aucun
recalcul**) :

- **Contexte séance** (`session_id`) : insights factorisés ; `answer` = payload
  de l'insight correspondant à l'intention ; `sources: ["session", "insights"]`.
  Séance non terminée → 409 `session_not_completed` ; pas de run → 404 `no_run`.
- **Contexte sportif/période** (sinon 30 derniers jours) :
  - `activity_evolution` — résumé de `get_athlete_progress` (rms) : `{metric,
    points_count, first_value, last_value, delta_pct}`.
  - `left_right_balance` — payload de `get_athlete_balance` (même forme que
    l'endpoint balance).
  - `muscle_load` — bloc « muscles » du tableau de bord sportif : `{metric,
    muscles: [{muscle_code, value}]}`.
  - `fatigue_trend` — dérive agrégée de `median_freq` sur les séances analysées
    de la période (forme insight fatigue) ; < 2 séances → valeurs `null` +
    `insufficient_windows`.
- **`general` sans contexte** : insights de la DERNIÈRE séance analysée du
  sportif, sinon `answer = null` + caveat `no_analyzed_session`.

`caveats` = union des caveats des calculs sous-jacents.

## Codes de caveat émis
Existant dans le produit (déjà en i18n frontend) : `setup_not_declared`,
`no_applicable_calibration`, `low_signal_quality`, `artifact_sessions_present`,
`one_side_only`.

Nouveaux (feature 12, à ajouter à l'i18n frontend) : `insufficient_windows`
(fatigue), `no_previous_session` (progress), `no_analyzed_session`
(assistant/general).

Émis aussi selon le contexte : `setup_not_detailed` (balance/progress via les
services existants) et les codes de comparabilité de `compare_sessions` :
`setup_not_declared_a/b`, `no_applicable_calibration_a/b`,
`device_model_mismatch`.

## Décisions et écarts
- **Caveat artefact** : le cahier des charges référençait `Session.Status.ARTIFACT`
  (inexistant) ; `artifact` est une valeur de `SessionAnnotation.Kind` →
  `artifact_sessions_present` est émis si la séance porte une annotation
  `kind="artifact"`.
- **`MIN_QUALITY_SCORE = 80.0`** (constante dans `insights.py`) : seuil de
  « bonne qualité » d'un canal pour la suffisance muscle — aucun tel seuil
  n'existe dans le moteur ; documenté ici pour être ajustable.
- **Pas de `OneOfSerializer`** (drf-spectacular 0.30) : le champ `data` des
  insights est un dict libre ; les formes par type sont documentées dans le
  docstring du sérialiseur et dans ce fichier. Le `period` de la requête
  assistant est un dict simple `{from?, to?}` validé côté service.
- **`artifact_sessions_present` propagé aux cinq insights** (signal qualité
  global, pas par type).
- **Fatigue** : les moitiés sont découpées par index sur la série de fenêtres de
  chaque canal ; les positions non finies restent `null` ; `windows_used` = max
  `len(série)//2` sur les canaux ; la suffisance est pilotée par le nombre max
  de valeurs finies de `median_freq`.
- **Réglage** : `AI_ASSISTANT_ENABLED` (variable d'environnement, défaut `false`
  en base) ; `development.py` l'active par défaut via `os.environ.setdefault`
  avant l'import des réglages de base.
- Pas de pagination sur ces endpoints ; scopes uniquement depuis
  `core/scopes.py` ; erreurs métier via `core.exceptions.error_response`.

## Tâches
- [x] Service d'insights factorisé (`insights.get_session_insights`) : run affiché, lecture des résultats (inline ou fichiers), cinq builders.
- [x] Endpoint `GET /sessions/{id}/insights/` + permissions + audit non propriétaire.
- [x] Assistant : classification FR/EN, refus médical avant classification, réponses par réutilisation des services.
- [x] Endpoints `GET /assistant/` et `POST /assistant/query/` derrière `AI_ASSISTANT_ENABLED`.
- [x] Sérialiseurs + schéma OpenAPI régénéré (operationIds explicites).
- [x] Tests : insights (e2e moteur réel + cas seedés, suffisances, caveats, permissions) et assistant (flag, validation, refus, intentions, audit).

## Critères d'acceptation
- `make check` passe depuis `backend/`.
- Schéma OpenAPI committé ; contrat définitif pour le frontend.
