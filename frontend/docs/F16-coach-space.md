# F16 — Espace coach / B2B

## Objectif
Un espace pensé pour les coachs et structures : suivre plusieurs sportifs, comparer, utiliser le module PC (spec §12).

## Pré-requis
F07 (partages, équipes), F13 (tableau de bord). Backend 03, 06, 09, 11.

## Périmètre
Tableau de bord coach, gestion des sportifs et équipes dans l'interface, guide du module PC.

## Hors périmètre
Facturation B2B (F19).

## Écrans
- **Tableau de bord coach** (`/app/coach`) : grille/tableau des sportifs autorisés — dernière séance, nombre de séances sur la période, alertes (analyses en erreur, données manquantes), niveau d'accès (scopes), expiration éventuelle d'un partage ; recherche, tri, filtres, regroupement par équipe.
- **Fiche sportif (vue coach)** : raccourcis vers séances, progression, équilibre, rapports ; bannière rappelant qu'il s'agit des données d'un autre utilisateur et du niveau d'accès.
- **Comparaison de sportifs** : indicateurs choisis pour plusieurs sportifs (mêmes règles de comparabilité et de réserves qu'en F14 : pas de classement trompeur).
- **Équipes** : vue d'ensemble, membres, accès de l'équipe (ce que l'équipe peut voir).
- **Utiliser le module PC** (`/app/coach/module`) : guide pas à pas (installer, ouvrir, se connecter par code, choisir le sportif, démarrer la séance, revenir voir les résultats), lien de téléchargement (valeur provisoire tant que le packaging P14 n'existe pas), liste des applications connectées (F06) et état de la dernière séance reçue.
- **Rapports** : raccourcis de génération (F17).

## Tâches
- [ ] Navigation adaptée au rôle (l'entrée « Coach » n'apparaît que pour un utilisateur ayant un profil coach) ; un utilisateur cumulant sportif + coach bascule facilement.
- [ ] Pages ci-dessus, états vide (« Aucun sportif ne vous a encore autorisé » avec explication du processus d'invitation), invitations en attente.
- [ ] Affichage des limites d'accès : actions grisées quand le scope manque, explications claires, gestion des `403`.
- [ ] Données agrégées côté client seulement sur de petits volumes ; sinon signaler le besoin d'un endpoint (index).
- [ ] Captures Playwright (coach de démonstration avec plusieurs sportifs).

## Tests
- Coach avec/sans sportifs, partage révoqué, scopes partiels.
- Comparaison de sportifs : réserves affichées, pas de classement sans comparabilité.
- Utilisateur cumulant les deux rôles.
- **E2E contre le vrai backend** avec le coach de démonstration.

## Critères d'acceptation
- Le coach de démonstration suit ses sportifs, accède à leurs séances selon ses droits, et trouve le guide du module PC.
- `make check` passe.
