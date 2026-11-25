# 26 — Référence sportif : `display_name` dans les listes de séances

Écart signalé côté frontend (F10/F11) : la séance affiche le SPORT (« cyclisme »)
au lieu du nom du sportif — `SessionsAthleteReferenceSerializer` n'exposait que
`id` + `sport`, et le frontend retombe sur le sport (puis sur l'ID tronqué).

## Correction

`apps/sessions/serializers.py` — `SessionsAthleteReferenceSerializer` :

- nouveau champ `display_name` (`SerializerMethodField`), dans l'ordre
  `("id", "sport", "display_name")`, en lecture seule ;
- `get_display_name` — « Prénom Nom » du propriétaire : strip de chaque partie,
  jointure par une espace, **None** si les deux sont vides — même règle que
  `AthleteProfileSerializer.get_display_name` (le frontend préfèrera
  `display_name` au sport dès que disponible).

Une référence porte ainsi ce que le frontend affiche partout : sélecteur d'athlète
actif, bannière « vous consultez… », colonne/carte sportif des listes de séances,
panneau de détail. Aucune donnée nouvelle : prénom et nom du compte, déjà
utilisés par `AthleteProfileSerializer`.

Fichiers touchés : `apps/sessions/serializers.py`,
`apps/athletes/tests/test_athlete_summary.py` (+ `openapi.yaml` régénéré).

## Contrat API

`SessionsAthleteReference` — objet resserré exposé dans
`GET /api/v1/sessions/`, `GET /api/v1/sessions/{id}/` et
`GET /api/v1/athletes/{id}/summary/` (champ `athlete`) :

- `id` (UUID) — même règle que précédemment ;
- `sport` (string) — inchangé ;
- `display_name` (string ou null) — « Prénom Nom » du propriétaire, `null` si
  les deux parties sont vides.

Décision doc 05 (`id` + `sport`) conservée — le champ est **ajouté**, aucun
champ existant n'est retiré ni renommé ; les clients existants (qui ignorent
les champs inconnus) restent compatibles.

## Tests

`apps/athletes/tests/test_athlete_summary.py` :

- les deux assertions d'exactitude de forme (`body["athlete"] == {...}`) sont
  étendues avec `display_name: "Test User"` (factory `UserFactory` :
  « Test » / « User ») ;
- nouvelle classe `TestSummaryAthleteReference` — `display_name` dérivé d'un
  compte « Camille Durand » (strip + jointure par espace : « Camille Durand »),
  et `None` lorsque prénom et nom sont vides.

Régénération du schéma : `make schema` (`openapi.yaml`) et
`pnpm api-client` côté frontend — le client généré porte
`SessionsAthleteReference.display_name`.

## À savoir côté frontend

- Relancer `pnpm api-client` (depuis `frontend/`).
- `athleteDisplayName` (`src/features/athletes/athleteDisplay.ts`) respecte déjà
  l'ordre `display_name` → sport → `#id` — aucune modification nécessaire ;
  les fixtures tests (`AnalyticsTab`, `SignalsTab`, tableau de bord) ont été
  ajustées (`display_name: null`).
