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
| Séances — liste | 🔶 | Pagination Précédent/Suivant (miroir frontend), filtre statut en puces défilantes (dont « échouées »), dates Intl, source en libellé i18n, création manuelle + bouton « Nouvelle séance » (`app/sessions.tsx`). Restent à portér : filtres avancés (sportif, type, exercice, appareil, période, placement non déclaré) et tri — i18n déjà en place, phase 8. |
| Séances — détail | ✅ | Annulation (`POST .../cancel/`) dans l'onglet Résumé : gating `session.editable` && (créée \| enregistrement), confirmation native, 409/403 gérés, invalidation détail + liste. Start/complete/pause : voir non-objectifs. |
| Séances — canaux (création) | ✅ | Déclaration manuelle à la création (`ChannelRowsEditor`) : appareil (connectés), n° ≥ 1, muscle, côté, type, unités ; uniquement sans placement (règle croisée backend). Édition après création : non-objectif assumé (voir plus bas). |
| Acquisition live | ✅ | Détection capteur, muscles/côté explicites au démarrage (aucun défaut trompeur), outbox SQLite, upload par blocs. |
| Builder d'entraînements | ⬜ | Phase 7 (openGym, XL) — le frontend a le builder le plus riche. |
| Setups (édition) | ⬜ | Phase 6. |

## Coach & athlète

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Athlète actif (sélecteur/bannière) | ✅ | Store Zustand persisté (ID seul, validation au chargement → retour sur soi), feuille de sélection « Moi » + sportifs partagés avec badge d'accès, bannière « vous consultez les données de… », dashboard consommant l'athlète consulté (`features/athletes/`, `(tabs)/index.tsx`). Adaptation : sélecteur sur le tableau de bord (pas de barre supérieure globale côté mobile). |
| Espace coach (détail athlète, comparaison) | 🔶 | Phase 5 — les comparaisons existent ; le détail athlète reste à aligner. |
| Assistant IA (coach) | ✅ | Cartes dépliables inline (UX native assumée, voir `AGENTS.md`). |

## Divers

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Upload photo | ⬜ | Phase 8. |
| Édition d'exercice | ⬜ | Phase 8. |
| Détail de rapport | ⬜ | Phase 8. |
| Onboarding (checklist) | ⬜ | Phase 8. |
| Séances — filtres avancés + tri | ⬜ | Phase 8 — athlete/type/exercice/appareil/période/placement non déclaré + tri ; i18n `sessions.filters`/`sessions.sort` déjà portés. |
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
- Édition des canaux après création d'une séance (`PUT .../channels/`) : le
  frontend web ne câble cet endpoint dans AUCUNE interface — le mobile
  n'ajoute pas d'UI pour un endpoint non utilisé (parité assumée). La
  déclaration manuelle vit dans le formulaire de création uniquement.
- Démarrer/Terminer/Pause/Reprendre depuis le détail de séance : l'enregistrement
  passe par le flux live BLE mobile (`app/(tabs)/live.tsx`) — le mobile se
  connecte au capteur sans relais PC, ces commandes relay relèvent de ce flux.
- Sélecteur multi-athlètes à la création de séance : le sportif est figé sur
  son propre profil (`useMyAthlete`) ; l'espace coach (phase 5) apportera la
  sélection comme sur le frontend.
- Panneau « Mes sportifs » (accès rapide définir l'athlète actif depuis la
  liste des partageurs) : la gestion des partages vit dans l'écran Partages
  (`settings/account/sharing.tsx`) et le changement d'athlète dans le
  sélecteur du tableau de bord — pas de doublon.
- Consommation de l'athlète actif hors dashboard (assistant IA, setups,
  espace coach) : reportée aux phases 5/6 concernées — le sélecteur et la
  bannière existent déjà, seul le branchement écran par écran reste à faire.
- Guide du module PC.

## Historique des phases

| Phase | Périmètre | Commits |
| --- | --- | --- |
| 0 | Hygiène (dead code, tokens, i18n `{{n}}`) + muscle/côté live explicites | `9e6d1d4`, `71b007b`, `2fa14da` |
| 1 | F22 poids : parité complète | `3795982`, `9dff3f9` |
| 2 | F24 mensurations : parité complète (+ `lib/isoForm` partagé) | `127826a` |
| 3a | Séances — liste : pagination, filtre statut (puces), Intl, i18n source | `aa725f5` |
| 3b | Séances — création manuelle (`SessionCreateSheet`, `ChannelRowsEditor`, `sessionCreate.ts`) + annulation détail + `ChoiceChips` | `51ddba3` |
| 4 | Athlète actif (F07) : store persisté + validation, sélecteur (feuille), bannière, dashboard | `fe821dd`, `45e4b28` |
| 5+ | Coach, setups, builder, divers | à venir |