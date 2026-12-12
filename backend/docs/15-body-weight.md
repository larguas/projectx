# Feature 15 — Suivi du poids de corps

## Objectif
Permettre à chaque sportif de suivre son poids de corps dans la durée, à la
manière d'openGym (« Body weight, with a goal line ») : pesées horodatées,
**objectif** atteignable, **fréquence de pesée** choisie (quotidienne /
hebdomadaire / bimensuelle / mensuelle / personnalisée) et **invitations
périodiques** à peser quand une pesée est due. Le poids est une donnée
sensible : accès strictement réservé au propriétaire du profil.

## Périmètre
- App `apps/bodyweight` : modèles `WeightEntry` (pesée) et `WeightPlan` (plan
  de suivi personnel), services, vues REST imbriquées sous le sportif.
- Progression calculée côté serveur (poids courant, écart à l'objectif,
  direction, tendance hebdomadaire, série de points, état du check-in) — le
  frontend affiche, il ne recalcule pas.
- Synchronisation de `AthleteProfile.weight_kg` (scalar de la feature 03)
  depuis la dernière pesée, **et inversement** : une saisie du champ poids du
  profil devient la pesée du jour (pas de double saisie).
- Rappels périodiques : première introduction de **celery-beat** dans la
  plateforme (une passe quotidienne à 08:00 UTC) + type de notification
  `weight_checkin` (feature 10).
- Intégrations RGPD (feature 14) : suppression sèche à la suppression de
  compte, inclusion dans l'export personnel.

## Hors périmètre
- Partage du poids avec un coach/une équipe (pas de scope `bodyweight:*` —
  décision documentée ci-dessous ; un grant futur suffirait à l'ouvrir).
- IMC / masse grasse / autres mesures corporelles (le profil garde
  `height_cm` ; une mesure dérivée appartirait à l'analytics).
- Notification push mobile (comme la feature 10 : websocket + centre
  in-app uniquement).
- Import historique de pesées (CSV) — conceivable plus tard via le
  format d'import de la feature 11.

## Décisions
1. **Accès propriétaire uniquement.** Le poids est la donnée la plus sensible
   du domaine « corps » : aucun scope n'est enregistré, toute URL sur le
   profil d'un autre utilisateur renvoie **404** (l'existence n'est jamais
   révélée — même motif que le centre de notifications). Ouvrir l'accès coach
   un jour = enregistrer un scope `bodyweight:read` + passer les vues par
   `core.access` ; rien d'autre ne change.
2. **Une pesée par jour** (contrainte d'unicité `(athlete, measured_on)`) :
   la journée la plus récente fait foi ; une correction se fait par
   `PATCH`, jamais par doublon. Un doublon de création renvoie **409**
   `entry_exists`.
3. **Pas de date future** (400 `validation_error`) — le poids se mesure, il
   ne se projette pas.
4. **`monthly` ≈ 30 jours** : approximation assumée (pas de calendrier civil
   dans les intervalles). Fréquences : `daily` 1 j, `weekly` 7 j, `biweekly`
   14 j, `monthly` 30 j, `custom` 1–180 j (champ dédié — la borne basse suit
   `daily`).
5. **Check-in « dû »** dès `dernière_pesée + intervalle` ; sans aucune
   pesée, le premier enregistrement est immédiatement dû (pas de pénalité
   pour un nouveau suivi). L'état est calculé par le serveur et exposé dans
   la progression — l'invite frontend n'invente aucune règle.
6. **`AthleteProfile.weight_kg` synchronisé** depuis la dernière pesée
   (arrondi-half-up vers l'entier, champ `PositiveIntegerField` existant).
   Sans pesée, la valeur du profil est conservée (saisie manuelle historique
   éventuelle — on n'efface jamais une donnée par omission). **Sens
   inverse** : une saisie du champ poids du profil (création ou mise à jour)
   devient la pesée du jour via `bodyweight.services.record_profile_weight`
   — pesée du jour créée si absente, mise à jour si présente ; aucune pesée
   si le poids est inchangé, vide ou hors bornes (20–400 kg). Les deux sens
   laissent le profil à jour sans double saisie (cf. feature 03).
7. **Idempotence des rappels** : `WeightPlan.last_reminder_at` borne la
   fréquence (jamais deux rappels en dessous de l'intervalle du plan, même
   si la tâche beat tourne plusieurs fois). Les comptes désactivés et les
   rappels désactivés sont exclus.
8. **Celery-beat introduit ici** (aucun beat n'existait) : schedule
   `CELERY_BEAT_SCHEDULE` (une passe quotidienne), processus `make beat`
   côté opérateur et pile de dev. La tâche ne fait rien d'autre que déléguer
   au service testable `send_due_checkin_reminders`.

## Modèles
- `WeightEntry` — `athlete` (FK `AthleteProfile`, CASCADE,
  `related_name="weight_entries"`), `measured_on` (DateField),
  `weight_kg` (Decimal 5,2 — bornes 20–400 kg), `notes` (≤ 500).
  Indice `(athlete, -measured_on)`, unicité `(athlete, measured_on)`.
- `WeightPlan` — `athlete` (OneToOne, CASCADE, `related_name="weight_plan"`),
  `target_weight_kg` (Decimal nullable, mêmes bornes), `frequency`
  (`daily`/`weekly`/`biweekly`/`monthly`/`custom`, défaut `weekly`),
  `custom_interval_days` (nullable, requis si `custom`),
  `reminders_enabled` (défaut `True`), `last_reminder_at` (nullable).
  Propriété `interval_days` (valeur calculée de la fréquence).

## Endpoints (montés dans `apps/athletes/urls.py`, vues de l'app `bodyweight`)
- `GET/POST /api/v1/athletes/{athlete_pk}/body-weight/` — liste paginée
  (filtres `from` / `to` sur `measured_on`, ordre antéchronologique) +
  création (`measured_on` optionnel, défaut aujourd'hui ; 409 `entry_exists`
  sur doublon de jour ; 400 sur date future / masse hors bornes).
- `GET/PATCH/DELETE /api/v1/athletes/{athlete_pk}/body-weight/{pk}/` —
  détail / modification partielle / suppression (404 indistinct).
- `GET/PUT /api/v1/athletes/{athlete_pk}/body-weight/plan/` — plan effectif
  (défauts si jamais personnalisé) ; PUT tolérant (champs optionnels,
  appliqués si présents) ; `custom_interval_days` requis pour `custom`
  (1–180) et remis à `None` pour les fréquences prédéfinies.
- `GET /api/v1/athletes/{athlete_pk}/body-weight/progress/` —
  `current_weight_kg`, `target_weight_kg`, `distance_to_goal_kg`
  (courant − objectif), `direction` (`lose`/`gain`/`maintain`/null),
  `trend_kg_per_week` + `trend_percent_per_week` (régression linéaire,
  null sous deux pesées), `entry_count`, `first_logged_on`, `last_logged_on`,
  `points` (série complète), `check_in` (`due`, `next_due_on`,
  `days_overdue`, `interval_days`, `reminders_enabled`).

Toutes les masses sont émises en **nombres JSON**
(`coerce_to_string=False`, même motif que `workouts.target_weight`).

## Notifications et rappels
- `Notification.Type.WEIGHT_CHECKIN` (`weight_checkin`) +
  `Notification.ObjectType.BODYWEIGHT` (`bodyweight`, `object_id` = profil
  sportif). `Notification.type` passe de `max_length=12` à `16`.
- Tâche `bodyweight.send_checkin_reminders` (beat, quotidienne 08:00 UTC) :
  pour chaque plan avec rappels activés, notifie les sportifs dont la pesée
  est due (service `send_due_checkin_reminders`, testable directement).

## Intégrations RGPD (feature 14)
- `delete_account` : suppression sèche des pesées et plans des sportifs de
  l'utilisateur (donnée personnelle sensible, aucune conservation légale).
- `build_export_zip` : entrée `body_weight.json` (plans + pesées) +
  compteur `body_weight_entries` au manifeste.

## Tâches
- [x] App `apps/bodyweight` (modèles, migrations, services, sérialiseurs, vues, tâches).
- [x] Routes imbriquées dans `apps/athletes/urls.py`.
- [x] Settings : `INSTALLED_APPS`, `CELERY_BEAT_SCHEDULE`, `ENUM_NAME_OVERRIDES`
      (`WeightFrequencyEnum`).
- [x] Notifications : type `weight_checkin` + objet `bodyweight` (+ migration).
- [x] Beat : cible `make beat` + processus dans la pile de dev.
- [x] Intégrations RGPD (suppression de compte + export).
- [x] Tests (API pesées/plan/progression, rappels, RGPD) — 58 tests.
- [x] Schéma OpenAPI régénéré (`make schema`).

## Tests
`apps/bodyweight/tests/` : `test_entries_api.py` (liste/filtres/isolation,
création + bornes + doublons + sync profil, modification + conflits de date,
suppression + resynchronisation), `test_plan_api.py` (défauts, PUT, validation
croisée `custom`, bornes), `test_progress_api.py` (état vide, valeurs +
tendance + check-in, directions lose/gain/maintain, intervalle personnalisé),
`test_reminders.py` (notification due, message + objectif, idempotence,
exclusions, wrapper de tâche, schedule beat), `test_privacy.py`
(suppression de compte, export). La synchronisation inversée champ poids du
profil → pesée du jour est testée dans `apps/athletes/tests/test_weight_sync.py`
(création/mise à jour du profil avec poids, inchangé/vide/hors bornes).

## Critères d'acceptation
- Un sportif peut enregistrer, modifier et supprimer ses pesées ; seul le
  propriétaire y accède (404 sinon) ; une pesée par jour, jamais de date
  future.
- Le plan (objectif + fréquence + rappels) se configure par PUT ; les règles
  croisées (`custom` ↔ intervalle) sont appliquées côté serveur.
- La progression expose poids courant, écart à l'objectif, direction,
  tendance hebdomadaire et état du check-in — calculés côté serveur.
- `AthleteProfile.weight_kg` reflète la dernière pesée, et une saisie du
  champ poids du profil alimente le suivi pondéral (pesée du jour) — sans
  double saisie, dans les deux sens.
- Une passe beat quotidienne notifie les sportifs dont la pesée est due,
  sans doublon en dessous de l'intervalle du plan.
- La suppression de compte efface pesées et plans ; l'export personnel les
  contient.
- `make check` passe (lint, format, schéma, suite complète).
