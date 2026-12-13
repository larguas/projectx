# F23 — Coach IA génératif

## Objectif
Un coach IA à la openGym, **100 % local** : poser des questions sur ses
entraînements, débriefir une séance, faire générer un programme ou réviser un
plan — à partir des données réelles du sportif, par un modèle exécuté sur le
serveur de l'instance (API OpenAI-compatible). Aucune donnée ne quitte
l'instance ; aucune configuration n'est demandée aux utilisateurs (tout est
administré par l'admin de l'instance via `AI_COACH_*`).

## Pré-requis
F05, F07 (profil sportif, athlète actif), F10 (séances). Backend 16
(`apps/coach_ai` : `/api/v1/coach-ai/*`, contrats et garde-fous documentés
dans `backend/docs/16-coach-ai.md`).

## Périmètre
`/app/coach-ai` : page de discussion (chat), consentement versionné, actions
rapides (débrief / plan / revue), fil de propositions applicables, entrée de
navigation « Coach IA » (icône `Sparkles`).

## Hors périmètre (écarts assumés, détaillés dans `backend/docs/16-coach-ai.md`)
Adaptation automatique des plans (`adapt`), médianes de cohorte, recherche web,
serveur MCP, clés BYOK / multi-fournisseurs, revues planifiées (cron). Le LLM
est unique et administré ; `refine` n'est pas un kind à part : c'est `plan`
avec un `refine` (texte + `proposal_id`).

## Contenu
- **Coque de chat** (`CoachAiPanel`) : fil persisté (messages serveur) +
  saisie + actions rapides. Chaque action met un **travail** en file (202) ;
  le panneau **poll** `jobs/{id}/` (2,5 s tant que `queued`/`running` — pas de
  SSE ni de websocket : le client généré suffit). Reprise d'un travail en cours
  après rechargement via `status.job`.
- **Barre latérale de conversations** (desktop) / **sélecteur** (mobile) :
  liste, nouvelle conversation, suppression. La conversation la plus récente
  est sélectionnée automatiquement.
- **Consentement** (`ConsentDialog`) : divulgation **versionnée** listant les
  catégories de données transmises au modèle (même allowlist que le payload
  serveur), fournisseur annoncé, avertissement « pas d'avis médical ».
  Ouverture automatique si `consent_required` ; acceptation stockée côté
  serveur ; une nouvelle version de divulgation redemande le consentement.
  Sans acceptation, le backend refuse tout travail (403 `consent_required`) et
  la saisie est verrouillée.
  *Évolution (feature 17)* : la divulgation est passée en `coach-ai-v2` avec la
  catégorie `measurements` (mensurations corporelles) — le consentement v1 est
  périmé pour tout le monde et redemandé au premier usage ; le libellé de la
  catégorie vit dans `coachAi.disclosure.categories.measurements` (fr + en).
- **Question libre** (`ask`) : multi-tours dans la conversation ; le résultat
  riche (réponse + suggestions de suivi) est superposé au fil via l'état du
  travail en cours — les suggestions sont **transitoires** (non persistées dans
  les messages, le backend ne les remonte qu'au résultat du job).
- **Bulles utilisateur sans texte libre** : les demandes structurées (intake de
  programme, débrief, revue sans note) sont persistées `content=""` — le fil
  affiche un libellé par kind (« Demande de programme », « Débrief de séance »…)
  plutôt qu'une bulle vide.
- **Débrief** (`DebriefDialog`) : choix parmi les 10 séances récentes (cache
  partagé avec la page Séances) ou « dernière séance » (défaut — le backend
  tranche). Le score rendu par le modèle s'affiche en badge.
- **Programme** (`IntakeDialog`) : questionnaire miroir des bornes backend
  (objectif ≤ 500, expérience bornée, 1–7 jours/semaine, 15–240 min/séance,
  limites/notes ≤ 500) ; erreurs de champs DRF rattachées (`attachFieldErrors`).
- **Revue de plan** (`NoteDialog`, note optionnelle) : la note est le canal
  d'**instructions explicites** (remplacements, charges, ordre, suppression…)
  — le modèle les exécute au plus fidèlement possible ; les changements
  suggérés par les données ne sont ajoutés que s'ils sont clairement justifiés.
  **Affinage** (`refine` : texte requis) : même mécanique, autre usage.
- **Carte de proposition** (`ProposalCard`) : seul artifact applicable.
  Payload affiché tel quel (le validateur backend est la frontière de
  sécurité) ; liste fermée de types de changement (remplacement, séries,
  répétitions, durée, charge, repos, ajout/retrait/réordonnancement,
  renommage, note, suppression) avec détails résolus (ordre `A → B`, nouveau
  nom) ; noms d'exercices/plans **résolus par id** via la bibliothèque
  (requêtes cachées) ; badges de statut (en attente / appliquée / écartée /
  périmée) ; apply / undo / dismiss / refine ; semaine type en grille 7 jours.
- **Propriété** : la page cible l'**athlète actif** (un coach peut interroger
  un sportif autorisé) ; apply/undo restent réservés au **propriétaire**
  (détection `findOwnProfile` → masquage des boutons + indice ; le backend
  reste l'autorité : 403 `owner_only`).
- **Gares** : service non configuré (503 `ai_not_configured`), absence de
  profil, consentement requis (bandeau), proposition en attente (rappel),
  quota quotidien (`cap.used/limit` affiché en permanence), mode fixture
  (badge « Mode démo » si `status.fixture`).
- **Erreurs** (`errors.ts`) : chaque code stable du backend a son message
  localisé (`busy`, `cap_reached`, `owner_only`, `stale`, `no_workouts`,
  `not_undoable`, `consent_version`, `message_too_long`, `payload_too_large`…)
  + messages dédiés aux échecs de job (`ai_truncated`, `validation_failed`,
  `ai_upstream_unavailable`, `ai_timeout`).
- **Refus médical** : rendu tel quel (titré « Demande médicale », texte figé) —
  le garde-fou serveur a tranché AVANT tout appel au modèle.
- **Avertissement permanent** : pied de chat « réponses indicatives, aucune
  interprétation médicale, aucune promesse de performance ».
- **i18n** : namespace `coachAi.*` (fr + en), aucune chaîne en dur.

## Tâches
- [x] Dossier `src/features/coach-ai/` : API typée sur le schéma généré
  (`make api-client` — 14 endpoints), hooks TanStack Query (clés
  `queryKeys.coachAi`, polling conditionnel du job, invalidation du domaine),
  composants (panneau, barre latérale, dialogues, carte de proposition,
  bulles de message).
- [x] Route paresseuse `/app/coach-ai`, entrée de navigation « Coach IA ».
- [x] i18n fr/en complet (aucune chaîne en dur), tokens uniquement.
- [x] Backend : filtre `?athlete=` de la liste des conversations déclaré dans
  le schéma (`OpenApiParameter`) — sinon le client généré ne typait pas le
  paramètre ; `make schema` + `make api-client` régénérés.
- [x] Tests unitaires (25) : couche API (MSW typé : statut, divulgation,
  consentement 201 sans corps + `Content-Length: 0` comme le vrai backend,
  mise en file 202, polling, codes d'erreur stables, apply/undo/dismiss,
  `stale` 409) ; panneau (gare non configuré, consentement auto-ouvert +
  acceptation, question → travail → réponse + suggestions, refus médical,
  validation Zod de l'intake, carte de proposition applicable, carte de revue
  avec les nouveaux types).
- [x] Parité de modification (backend 16) : dialogue de revue reformulé (canal
  d'instructions), libellés fr/en des nouveaux types de changement, détails
  résolus (ordre, nouveau nom) sur la carte ; 4 captures `review-dialog`.
- [x] E2E `f23-coach-ai.spec.ts` (22 tests, + axe) contre le vrai backend —
  parcours (affichage, dialogues intake/débrief/revue), captures
  desktop/mobile × clair/sombre (page, intake, débrief, revue), axe.
  **Écart assumé** : aucun travail LLM soumis en e2e (le pipeline complet est
  vérifié manuellement contre Qwen4 réel — voir `backend/docs/16-coach-ai.md`
  — et couvert en unitaire).
- [x] Vérification visuelle Playwright (captures regardées, corrections
  apportées).
- [x] Documentation : ce fichier + ligne dans `00-index.md`.

## Tests
- API : statut, divulgation (jamais la clé), consentement (201 sans corps,
  400 `consent_version`), conversations (filtre `?athlete=`, détail,
  suppression 204), mise en file (ask/debrief/plan+refine/review, 202),
  polling, erreurs (`cap_reached` 429, `busy` 409, `consent_required` 403,
  `stale` 409), propositions (détail, apply, undo, dismiss).
- Panneau : gares, consentement, fil + suggestions, refus médical, intake,
  proposition (résolution de nom, apply → badge « Appliquée »), carte de revue
  (renommage, réordonnancement, durée, suppression + détails résolus).
- **E2E** : connexion démo → page Coach IA → consentements auto-réparés →
  fil/actions/avertissement visibles → dialogues ouverts/annulés (aucune mise
  en file) ; captures 1440/390 × clair/sombre (page, intake, débrief, revue) ;
  axe clair/sombre.
- **Manuel (LLM local réel)** : ask ~10 s ancré sur les données réelles,
  refus médical immédiat (sans appel modèle), plan ~54 s → apply → workouts
  créés → undo → audits tracés ; `review` instructionné ~33 s → 3 changements
  conformes à la note → apply (effets réels) → undo (restauration) — détail
  dans `backend/docs/16-coach-ai.md`.

## Critères d'acceptation
- Aucune donnée n'est transmise au modèle sans consentement versionné accepté ;
  la divulgation liste exactement les catégories du payload serveur.
- Le frontend n'affiche que des résultats déjà validés côté backend ; il ne
  recalcule aucune règle (validateur = frontière de sécurité).
- Les utilisateurs ne configurent rien : le LLM est administré (`AI_COACH_*`),
  pas exposable ni modifiable depuis l'interface.
- `make check` passe (lint, format, typecheck, api-client-check, tests, build).

## Points ouverts
- Suggestions de suivi non persistées : après rechargement, elles disparaissent
  (le backend ne les stocke pas dans les messages) — comportement assumé.
- Revues planifiées (cron) et `adapt` : hors périmètre documenté (backend 16).
- Changements **pyramid / circuit** : non couverts par la parité de
  modification (écart documenté backend 16 — itération suivante).
- Specs e2e F09/F10 périmées (dette préexistante, hors session F23).