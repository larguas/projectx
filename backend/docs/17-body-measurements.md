# Feature 17 — Mensurations corporelles

## Objectif
Permettre à chaque sportif de suivre ses **mensurations au mètre ruban** dans
la durée, en complément du poids (feature 15) : séances horodatées de prise de
mesures sur un **catalogue de points standard** (pratique « couturier » /
évaluation sportive), avec courbes de suivi par point. La mensuration est une
donnée SENSIBLE (comme le poids) : accès strictement réservé au propriétaire du
profil.

## Périmètre
- App `apps/bodymeasurements` : modèles `MeasurementEntry` (séance) et
  `MeasurementValue` (une valeur par point), services, vues REST imbriquées
  sous le sportif.
- **Catalogue de points figé dans le code** (`sites.py`, 9 points) : code
  stable, libellés/repères fr/en, vue du mannequin (face/dos), bornes
  physiologiquement plausibles par point, ordre d'affichage. Pas de table en
  base : ajouter un point est une évolution de code, jamais une migration de
  données.
- Progression calculée côté serveur (séries par point, dernière valeur, écart
  vs séance précédente, compteur) — le frontend affiche, il ne recalcule pas.
- Intégration Coach IA (feature 16) : catégorie `measurements` dans la
  divulgation (`coach-ai-v2`), séances récentes transmises au modèle.
- Intégrations RGPD (feature 14) : suppression sèche à la suppression de
  compte, inclusion dans l'export personnel.

## Hors périmètre
- Partage des mensurations avec un coach/une équipe (pas de scope — même
  décision que le poids, feature 15 ; un grant futur suffirait à l'ouvrir).
- Mesures bilatérales (gauche/droite) et longueurs (bras, cuisse…) : le
  catalogue ne couvre que des tours de mètre — extensible par l'ajout de
  points au catalogue (code + rendu frontend), pas par migration.
- Objectifs / rappels périodiques (comme le poids : pas de check-in ni de
  notification — une séance se saisit quand on mesure).
- IMC / masse grasse / mesures dérivées (appartenu à l'analytics).
- Import historique (CSV) — conceivable via le format d'import de la
  feature 11.

## Décisions
1. **Accès propriétaire uniquement.** Comme le poids : aucun scope n'est
   enregistré, toute URL sur le profil d'un autre utilisateur renvoie **404**
   (l'existence n'est jamais révélée — `views._owned_profile`).
2. **Catalogue statique versionné dans le code** (`sites.py`) : les points sont
   des repères de mesure standards, stables entre les versions. Le `code` est
   un identifiant STABLE (snake_case) — jamais renommer un code existant ;
   ajouter un point = constante + rendu frontend. Les séances existantes
   gardent leurs valeurs : un point retiré du catalogue deviendrait invisible
   (cas non prévu — le catalogue ne fait que grossir).
3. **Valeurs normalisées (une ligne par point)** plutôt qu'un JSON : requêtes
   par point propres pour les courbes, séances partielles naturelles (on n'a
   pas mesuré tous les points), unicité `(séance, point)`, export RGPD simple.
4. **`site_code` sans `choices` au niveau modèle** : le catalogue évolue sans
   migration (les choices dynamiques figeraient un instantané dans la
   migration) — la validation des codes et des bornes PAR point se fait au
   sérialiseur (source : `sites.py`). Bornes GLOBALES de sécurité au modèle
   (10–300 cm, validateurs) ; les bornes par point (ex. cou 25–80) sont
   applicatives au sérialiseur.
5. **Une séance par jour** (unicité `(athlete, measured_on)`, même règle que la
   pesée) : une correction se fait par `PATCH`, jamais par doublon. Un doublon
   de création renvoie **409** `entry_exists`.
6. **Pas de date future** (400 `validation_error`) — on mesure, on ne projette
   pas.
7. **`values` en PATCH = REMPLACEMENT COMPLET** des valeurs de la séance (pas
   de fusion — simple et prévisible) ; la même validation que la création
   s'applique (non vide, codes uniques, bornes par point).
8. **Erreur plate côté sérialiseur** : `validate_values` lève une
   `ValidationError` à message PLAT (pas de dict) — DRF l'accroche directement
   au champ `values` (`{"values": [msg]}`), jamais d'imbrication
   `values.values`. Message explicite avec le nom du point et ses bornes.
9. **Tours de mètre en nombres JSON** (`coerce_to_string=False`, même motif que
   les masses de la feature 15).
10. **Progression : uniquement les points AYANT des données**, dans l'ordre du
    catalogue (`sorted_codes()`) ; `delta_cm` = dernière − avant-dernière
    (`None` sous deux séances). Le frontend affiche le sens de la variation
    sans l'interpréter (aucune couleur « bien/mal »).

## Modèles
- `MeasurementEntry` — `athlete` (FK `AthleteProfile`, CASCADE,
  `related_name="measurement_entries"`), `measured_on` (DateField),
  `notes` (≤ 500). Indice `(athlete, -measured_on)`, unicité
  `(athlete, measured_on)`. Ordering `("-measured_on", "-created_at")`.
- `MeasurementValue` — `entry` (FK `MeasurementEntry`, CASCADE,
  `related_name="values"`), `site_code` (CharField 32, validé au sérialiseur),
  `value_cm` (Decimal 5,1, validateurs 10–300 cm). Unicité
  `(entry, site_code)`.

## Endpoints (montés dans `apps/athletes/urls.py`, vues de l'app `bodymeasurements`)
- `GET /api/v1/athletes/{athlete_pk}/body-measurements/sites/` — catalogue des
  points : `code`, `label_fr`/`label_en`, `hint_fr`/`hint_en`, `view`
  (`front`/`back`), `min_cm`/`max_cm`, `order`. Les libellés/repères sont des
  DONNÉES : le frontend choisit la langue ; les coordonnées de rendu sur le
  mannequin sont la responsabilité du frontend.
- `GET/POST /api/v1/athletes/{athlete_pk}/body-measurements/` — liste paginée
  (filtres `from` / `to` sur `measured_on`, ordre antéchronologique ; valeurs
  triées par catalogue) + création (`measured_on` optionnel, défaut
  aujourd'hui ; `values` requis, non vide ; 409 `entry_exists` sur doublon de
  jour ; 400 sur date future / code inconnu / borne par point dépassée).
- `GET/PATCH/DELETE /api/v1/athletes/{athlete_pk}/body-measurements/{pk}/` —
  détail / modification partielle (`values` = remplacement complet) /
  suppression (404 indistinct ; 204).
- `GET /api/v1/athletes/{athlete_pk}/body-measurements/progress/` —
  `session_count`, `last_measured_on`, `sites` (séries : `site_code`,
  `points` (date + cm, du plus ancien au plus récent), `latest_cm`,
  `latest_on`, `delta_cm`, `sessions`).

## Catalogue (9 points, `sites.py`)
Face (ordre 1–7) : `neck` (cou), `chest` (poitrine), `waist` (taille),
`biceps`, `forearm` (avant-bras), `thigh` (cuisse), `wrist` (poignet) ;
dos (ordre 8–9) : `hip` (hanches), `calf` (mollet). Chaque point porte ses
bornes physiologiquement plausibles (ex. cou 25–80 cm, taille 50–200 cm) et un
repère de prise de mesure (« au point le plus étroit »…).

## Coach IA (feature 16)
- Catégorie `measurements` ajoutée à `DATA_CATEGORIES` ; `DISCLOSURE_VERSION`
  passe à `coach-ai-v2` → tout consentement v1 est périmé et redemandé au
  premier usage (intentionnel : nouvelle catégorie de données sensibles).
- `context._measurements_section` : séances récentes du PROPRE profil
  (fenêtre `MEASUREMENT_MAX_SESSIONS` = 5), format compact (date + mapping
  code → cm) ; le modèle déduit lui-même les écarts. `None` sans données (la
  catégorie n'est pas déclarée source).

## Intégrations RGPD (feature 14)
- `delete_account` : suppression sèche des séances et valeurs des sportifs de
  l'utilisateur (donnée personnelle sensible, aucune conservation légale).
- `build_export_zip` : entrée `body_measurements.json` (séances + valeurs par
  point) + compteur `body_measurement_entries` au manifeste.

## Tâches
- [x] App `apps/bodymeasurements` (catalogue `sites.py`, modèles, migration,
      services, sérialiseurs, vues).
- [x] Routes imbriquées dans `apps/athletes/urls.py`.
- [x] Settings : `INSTALLED_APPS`, `ENUM_NAME_OVERRIDES`
      (`ViewEnum`, `SiteCodeEnum`).
- [x] Coach IA : catégorie `measurements` + divulgation v2 + section de
      contexte.
- [x] Intégrations RGPD (suppression de compte + export).
- [x] Tests (catalogue, séances, progression, RGPD) — 40 tests.
- [x] Schéma OpenAPI régénéré (`make schema`) + client frontend
      (`make api-client`).
- [x] Seed démo (`seed_demo.py`, bloc « measurements » par sportif).

## Tests
`apps/bodymeasurements/tests/` : `test_sites_api.py` (catalogue : 9 points,
codes/vues/bornes, 404 sur profil étranger), `test_entries_api.py`
(liste/filtres/isolation, création + bornes par point + doublons + date
future, modification + remplacement des valeurs + conflits de date,
suppression), `test_progress_api.py` (état vide, séries par point dans l'ordre
du catalogue, dernière valeur, écart, compteur), `test_privacy.py`
(suppression de compte, export).

## Critères d'acceptation
- Un sportif peut enregistrer, modifier et supprimer ses séances de
  mensurations ; seul le propriétaire y accède (404 sinon) ; une séance par
  jour, jamais de date future, au moins une mensuration par séance.
- Le catalogue expose 9 points (codes stables, libellés/repères fr/en, vues,
  bornes par point) ; la validation applique les bornes PAR point avec un
  message explicite.
- La progression expose les séries par point (ordre du catalogue), dernière
  valeur, écart vs séance précédente et compteur — calculés côté serveur.
- Le Coach IA voit les mensurations du propre profil (divulgation v2) ; la
  suppression de compte efface les séances ; l'export personnel les contient.
- `make check` passe (lint, format, schéma, suite complète).