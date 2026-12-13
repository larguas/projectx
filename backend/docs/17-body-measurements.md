# Feature 17 — Mensurations corporelles

## Objectif
Permettre à chaque sportif de suivre ses **mensurations au mètre ruban** dans
la durée, en complément du poids (feature 15) : relevés horodatés de prise de
mesures sur un **catalogue de points standard** (pratique « couturier » /
évaluation sportive), avec courbes de suivi par point **et par côté** pour les
points bilatéraux (membres). La mensuration est une donnée SENSIBLE (comme le
poids) : accès strictement réservé au propriétaire du profil.

## Périmètre
- App `apps/bodymeasurements` : modèles `MeasurementEntry` (relevé) et
  `MeasurementValue` (une valeur par point ET côté), services, vues REST
  imbriquées sous le sportif.
- **Catalogue de points figé dans le code** (`sites.py`, 9 points) : code
  stable, libellés/repères fr/en, vue du mannequin (face/dos), indicateur
  `bilateral` (les membres se mesurent par côté), ordre d'affichage. Pas de
  table en base : ajouter un point est une évolution de code, jamais une
  migration de données.
- Progression calculée côté serveur (séries par point ET côté, dernière
  valeur, écart vs relevé précédent, compteur) — le frontend affiche, il ne
  recalcule pas.
- Intégration Coach IA (feature 16) : catégorie `measurements` dans la
  divulgation (`coach-ai-v2`), relevés récents transmis au modèle.
- Intégrations RGPD (feature 14) : suppression sèche à la suppression de
  compte, inclusion dans l'export personnel.

## Hors périmètre
- Partage des mensurations avec un coach/une équipe (pas de scope — même
  décision que le poids, feature 15 ; un grant futur suffirait à l'ouvrir).
- Longueurs (bras, cuisse…) : le catalogue ne couvre que des tours de mètre —
  extensible par l'ajout de points au catalogue (code + rendu frontend), pas
  par migration.
- Objectifs / rappels périodiques (comme le poids : pas de check-in ni de
  notification — un relevé se saisit quand on mesure).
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
   ajouter un point = constante + rendu frontend. Les relevés existants
   gardent leurs valeurs : un point retiré du catalogue deviendrait invisible
   (cas non prévu — le catalogue ne fait que grossir).
3. **Valeurs normalisées (une ligne par point ET côté)** plutôt qu'un JSON :
   requêtes par point propres pour les courbes, relevés partiels naturels (on n'a
   pas mesuré tous les points), unicité `(relevé, point, côté)`, export RGPD
   simple.
4. **Points bilatéraux (membres)** : le catalogue porte un booléen
   `bilateral` (biceps, avant-bras, cuisse, poignet, mollet — le tronc est
   unique). `MeasurementValue.side` : `""` (tronc) ou `left`/`right` ;
   le sérialiseur exige un côté connu pour les points bilatéraux et refuse
   tout côté pour les points du tronc. Migration 0002 : les valeurs
   bilatérales existantes sont rétrogradées vers `right` (comportement
   d'avant l'introduction des côtés).
5. **Saisie libre — AUCUNE borne** : le sportif saisit ce qu'il mesure, la
   valeur est acceptée telle quelle (seule contrainte technique :
   `DecimalField(max_digits=5, decimal_places=1)`). Les `min_cm`/`max_cm`
   du catalogue sont supprimés et les validateurs de bornes retirés du
   modèle (décision utilisateur : « je saisis ce que je veux »).
6. **`site_code` sans `choices` au niveau modèle** : le catalogue évolue sans
   migration (les choices dynamiques figeraient un instantané dans la
   migration) — la validation des codes et des côtés PAR point se fait au
   sérialiseur (source : `sites.py`).
7. **Un relevé par jour** (unicité `(athlete, measured_on)`, même règle que la
   pesée) : une correction se fait par `PATCH`, jamais par doublon. Un doublon
   de création renvoie **409** `entry_exists`.
8. **Pas de date future** (400 `validation_error`) — on mesure, on ne projette
   pas.
9. **`values` en PATCH = REMPLACEMENT COMPLET** des valeurs du relevé (pas
   de fusion — simple et prévisible) ; la même validation que la création
   s'applique (non vide, unicité `(point, côté)`).
10. **Erreur plate côté sérialiseur** : `validate_values` lève une
   `ValidationError` à message PLAT (pas de dict) — DRF l'accroche directement
   au champ `values` (`{"values": [msg]}`), jamais d'imbrication
   `values.values`. Message explicite avec le nom du point (et du côté le cas échéant).
11. **Tours de mètre en nombres JSON** (`coerce_to_string=False`, même motif que
   les masses de la feature 15).
12. **Progression : uniquement les (point, côté) AYANT des données**, dans
    l'ordre du catalogue puis côté canonique (`left` avant `right`) ;
    `delta_cm` = dernière − avant-dernière
    (`None` sous deux relevés). Le frontend affiche le sens de la variation
    sans l'interpréter (aucune couleur « bien/mal »).

## Modèles
- `MeasurementEntry` — `athlete` (FK `AthleteProfile`, CASCADE,
  `related_name="measurement_entries"`), `measured_on` (DateField),
  `notes` (≤ 500). Indice `(athlete, -measured_on)`, unicité
  `(athlete, measured_on)`. Ordering `("-measured_on", "-created_at")`.
- `MeasurementValue` — `entry` (FK `MeasurementEntry`, CASCADE,
  `related_name="values"`), `site_code` (CharField 32, validé au sérialiseur),
  `side` (CharField 5, choices `left`/`right`, `blank=True`, défaut `""` —
  tronc), `value_cm` (Decimal 5,1, SANS borne). Unicité
  `(entry, site_code, side)` (`bodymeasurement_value_unique_per_site_side`).

## Endpoints (montés dans `apps/athletes/urls.py`, vues de l'app `bodymeasurements`)
- `GET /api/v1/athletes/{athlete_pk}/body-measurements/sites/` — catalogue des
  points : `code`, `label_fr`/`label_en`, `hint_fr`/`hint_en`, `view`
  (`front`/`back`), `bilateral`, `order`. Les libellés/repères sont des
  DONNÉES : le frontend choisit la langue ; les coordonnées de rendu sur le
  mannequin sont la responsabilité du frontend.
- `GET/POST /api/v1/athletes/{athlete_pk}/body-measurements/` — liste paginée
  (filtres `from` / `to` sur `measured_on`, ordre antéchronologique ; valeurs
  triées par catalogue) + création (`measured_on` optionnel, défaut
  aujourd'hui ; `values` requis, non vide ; 409 `entry_exists` sur doublon de
  jour ; 400 sur date future / code inconnu / côté inadapté au point (ou
  manquant pour un point bilatéral)).
- `GET/PATCH/DELETE /api/v1/athletes/{athlete_pk}/body-measurements/{pk}/` —
  détail / modification partielle (`values` = remplacement complet) /
  suppression (404 indistinct ; 204).
- `GET /api/v1/athletes/{athlete_pk}/body-measurements/progress/` —
  `session_count`, `last_measured_on`, `sites` (séries par point ET côté :
  `site_code`, `side`, `points` (date + cm, du plus ancien au plus
  récent), `latest_cm`, `latest_on`, `delta_cm`, `sessions`).

## Catalogue (9 points, `sites.py`)
Face (ordre 1–7) : `neck` (cou), `chest` (poitrine), `waist` (taille),
`biceps`, `forearm` (avant-bras), `thigh` (cuisse), `wrist` (poignet) ;
dos (ordre 8–9) : `hip` (hanches), `calf` (mollet). Chaque point porte un
repère de prise de mesure (« au point le plus étroit »…) et un booléen
`bilateral` : les MEMBRES (biceps, avant-bras, cuisse, poignet, mollet) se
mesurent par côté ; le tronc (cou, poitrine, taille, hanches) est unique.
Aucune borne : la saisie est libre (décision utilisateur).

## Coach IA (feature 16)
- Catégorie `measurements` ajoutée à `DATA_CATEGORIES` ; `DISCLOSURE_VERSION`
  passe à `coach-ai-v2` → tout consentement v1 est périmé et redemandé au
  premier usage (intentionnel : nouvelle catégorie de données sensibles).
- `context._measurements_section` : relevés récents du PROPRE profil
  (fenêtre `MEASUREMENT_MAX_SESSIONS` = 5), format compact (date + mapping
  `code` ou `code:side` → cm) ; le modèle déduit lui-même les écarts.
  `None` sans données (la catégorie n'est pas déclarée source).

## Intégrations RGPD (feature 14)
- `delete_account` : suppression sèche des relevés et valeurs des sportifs
  de l'utilisateur (donnée personnelle sensible, aucune conservation
  légale).
- `build_export_zip` : entrée `body_measurements.json` (relevés + valeurs
  par point et côté, champ `side`) + compteur `body_measurement_entries`
  au manifeste.

## Tâches
- [x] App `apps/bodymeasurements` (catalogue `sites.py`, modèles, migration,
      services, sérialiseurs, vues).
- [x] Routes imbriquées dans `apps/athletes/urls.py`.
- [x] Settings : `INSTALLED_APPS`, `ENUM_NAME_OVERRIDES`
      (`ViewEnum`, `SiteCodeEnum`).
- [x] Coach IA : catégorie `measurements` + divulgation v2 + section de
      contexte.
- [x] Intégrations RGPD (suppression de compte + export).
- [x] Tests (catalogue, relevés, progression par côté, RGPD) — 46 tests.
- [x] Schéma OpenAPI régénéré (`make schema`) + client frontend
      (`make api-client`).
- [x] Seed démo (`seed_demo.py`, bloc « measurements » par sportif).

## Tests
`apps/bodymeasurements/tests/` : `test_sites_api.py` (catalogue : 9 points,
codes/vues/`bilateral`, 404 sur profil étranger), `test_entries_api.py`
(liste/filtres/isolation, création + côtés bilatéraux + saisie libre sans
borne + doublons + date future, modification + remplacement des valeurs +
conflits de date, suppression), `test_progress_api.py` (état vide, séries
par (point, côté) dans l'ordre du catalogue puis gauche→droite, dernière
valeur, écart, compteur), `test_privacy.py` (suppression de compte, export
avec `side`).

## Critères d'acceptation
- Un sportif peut enregistrer, modifier et supprimer ses relevés de
  mensurations ; seul le propriétaire y accède (404 sinon) ; un relevé par
  jour, jamais de date future, au moins une mensuration par relevé.
- Le catalogue expose 9 points (codes stables, libellés/repères fr/en, vues,
  indicateur `bilateral`) ; les points des membres portent une valeur par
  côté (tronc : côté vide), la saisie est LIBRE (aucune borne).
- La progression expose les séries par (point, côté) — ordre du catalogue
  puis gauche→droite — dernière valeur, écart vs relevé précédent et
  compteur, calculés côté serveur.
- Le Coach IA voit les mensurations du propre profil (divulgation v2) ; la
  suppression de compte efface les relevés ; l'export personnel les contient
  (avec le côté).
- `make check` passe (lint, format, schéma, suite complète).