# F07 — Sportifs, coachs, équipes et partage de données

## Objectif
Les profils sportif/coach, les équipes, le partage de données par autorisations explicites, et le concept d'**athlète actif** qui conditionne toutes les pages de données.

## Pré-requis backend
Feature 03 : profils, équipes, membres, `access-grants` (créer, accepter, révoquer), scopes. Vérification d'e-mail requise pour partager (F05/F06).

## Périmètre
Profils, équipes, autorisations de partage, sélecteur d'athlète actif.

## Hors périmètre
Historique d'accès/audit (F20), tableau de bord coach (F16).

## Concept : athlète actif
Un état global (Zustand + URL) « je consulte les données de … ». Par défaut : moi. Un coach ou un membre d'équipe peut choisir un sportif qui lui a accordé l'accès. Le sélecteur (barre supérieure) liste uniquement les sportifs autorisés ; un badge indique le niveau d'accès (lecture, lecture/écriture). Toutes les pages de données (séances, analyses, placements…) lisent cet athlète actif.

## Écrans
- **Mon profil sportif** : création à la demande (« Activer mon profil sportif »), édition (date de naissance, taille, poids, côté dominant, sport, notes).
- **Profil coach** : activation et édition.
- **Mes autorisations** (côté sportif) : liste des partages (coach/équipe, scopes en langage clair, statut `pending/active/revoked/expired`, dates), création d'un partage (choix du destinataire, scopes cochés avec explications, durée optionnelle), révocation immédiate avec confirmation.
- **Invitations reçues** (côté coach/équipe) : accepter ou refuser.
- **Mes sportifs** (côté coach) : liste des sportifs ayant un partage actif, niveau d'accès, accès rapide.
- **Équipes** : liste, création, détail, membres (ajout/retrait, rôles, statut).

## Tâches
- [ ] Store `activeAthlete` (persisté pour confort, validé à chaque démarrage), sélecteur dans la barre supérieure, bannière lorsque l'on consulte les données de quelqu'un d'autre.
- [ ] Hook `useAthleteAccess()` : scopes effectifs pour l'athlète actif (confort d'interface ; le backend reste l'autorité, gestion propre des `403`).
- [ ] Pages ci-dessus avec RHF + Zod, états vide/chargement/erreur, confirmations pour les actions destructives.
- [ ] Traduction des scopes (`sessions:read`, `sessions:write`, `analytics:read`, `reports:read`, `devices:read`, `setups:read`, `setups:write`) en libellés compréhensibles, listés depuis une constante alignée sur le backend.
- [ ] Désignation du destinataire d'un partage : voir « à vérifier côté backend » (recherche/invitation d'un coach). Si l'endpoint manque, le signaler et limiter l'interface à ce qui est possible.
- [ ] Message clair si l'e-mail n'est pas vérifié (partage impossible).
- [ ] Captures Playwright des écrans.

## Tests
- Création de profil, édition, activation du profil coach.
- Création, acceptation et révocation d'un partage ; scopes affichés ; statut mis à jour.
- Sélecteur : n'affiche que les sportifs autorisés ; un partage révoqué disparaît.
- `403` géré sans erreur brute.
- **E2E contre le vrai backend** avec les comptes de démonstration (sportif + coach).

## Critères d'acceptation
- Un coach de démonstration voit uniquement le sportif qui l'a autorisé et peut basculer sur ses données ; la révocation est immédiate.
- `make check` passe.
