# Parité mobile ↔ frontend — matrice de suivi

Document vivant : état d'avancement du portage des fonctionnalités frontend
vers l'app mobile (`src/app/`, `src/features/`), mis à jour à chaque phase.

Légende : ✅ fait · 🔶 partiel · ⬜ à faire · ➖ non-objectif (assumé).

Règle transverse (voir `AGENTS.md`) : aucune logique métier dupliquée —
comparabilité, réserves, plans et progressions viennent du backend ; le
mobile formate et affiche.

## Suivi corporel

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| F22 Poids (pesées) | ✅ | Synthèse serveur, check-in, courbe + ligne d'objectif, plan (GET/PUT), création/édition/suppression, validation 20–400 kg, 409 `entry_exists` dédié (`features/body-weight/`, `settings/body-weight.tsx`). |
| F24 Mensurations | ✅ | Formulaire complet (date, notes, SideChoice bilatéral, mannequin marqueur→champ), édition PATCH (valeurs en remplacement complet), 409 `entry_exists` dédié, deltas en ton neutre, Intl (dates/valeurs), pagination infinie de l'historique, invalidation `queryKeys` (`features/measurements/`, `settings/measurements.tsx`). |

## Séances & acquisition

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Séances — liste | 🔶 | Pagination + filtre « échouées » + annulation + création manuelle : phase 3. |
| Séances — chaînes | 🔶 | Édition des canaux (`ChannelRowsEditor` du frontend) : phase 3. |
| Acquisition live | ✅ | Détection capteur, muscles/côté explicites au démarrage (aucun défaut trompeur), outbox SQLite, upload par blocs. |
| Builder d'entraînements | ⬜ | Phase 7 (openGym, XL) — le frontend a le builder le plus riche. |
| Setups (édition) | ⬜ | Phase 6. |

## Coach & athlète

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Athlète actif (sélecteur/bannière) | ⬜ | Phase 4 — store Zustand `athleteActif` + bannière contexte. |
| Espace coach (détail athlète, comparaison) | 🔶 | Phase 5 — les comparaisons existent ; le détail athlète reste à aligner. |
| Assistant IA (coach) | ✅ | Cartes dépliables inline (UX native assumée, voir `AGENTS.md`). |

## Divers

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Upload photo | ⬜ | Phase 8. |
| Édition d'exercice | ⬜ | Phase 8. |
| Détail de rapport | ⬜ | Phase 8. |
| Onboarding (checklist) | ⬜ | Phase 8. |
| Profil / compte | ✅ | Y compris date de naissance (parse local, pas d'offset UTC). |
| Notifications (préférences) | ✅ | Centre de notifications + préférences. |

## Non-objectifs assumés (➖)

- Notifications push, WebSocket realtime (le mobile rafraîchit à la demande).
- Pages marketing/légales, retour de checkout.
- Onglet intégrité, visionneuse de signaux complète (enveloppes min/max
  SVG seulement — voir `AGENTS.md`).
- Cartes inline de l'assistant IA côté coach (UX native).
- Graphe multi-séries des mensurations : adaptation mobile = une courbe par
  série (tap sur une ligne de suivi → détail AreaChart), plutôt que le
  popover à cases à cocher du frontend. Les séries/deltas viennent du backend.
- Guide du module PC.

## Historique des phases

| Phase | Périmètre | Commits |
| --- | --- | --- |
| 0 | Hygiène (dead code, tokens, i18n `{{n}}`) + muscle/côté live explicites | `9e6d1d4`, `71b007b`, `2fa14da` |
| 1 | F22 poids : parité complète | `3795982`, `9dff3f9` |
| 2 | F24 mensurations : parité complète (+ `lib/isoForm` partagé) | `127826a` |
| 3+ | Séances, coach, setups, builder, divers | à venir |