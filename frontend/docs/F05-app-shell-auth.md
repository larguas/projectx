# F05 — Coque de l'application et authentification

## Objectif
Inscription, connexion, routes protégées, session fiable, et la structure de navigation de l'application (sidebar, barre supérieure).

## Pré-requis backend
Feature 02 : `register`, `login`, `refresh`, `logout`, mot de passe oublié/réinitialisation/changement, vérification d'e-mail, `users/me`. Backend lancé avec F02.

## Périmètre
Pages d'authentification, gestion des jetons, gardes de routes, `AppLayout`, gestion globale des erreurs.

## Hors périmètre
Profil et paramètres (F06), contenu des pages de l'app.

## Écrans
`/login`, `/register`, `/forgot-password`, `/reset-password?token=…`, `/verify-email?token=…`, puis `/app/*` (protégé).

## Session et jetons
- Jeton d'accès **en mémoire** (store Zustand non persisté). Jeton de rafraîchissement dans `localStorage` (accès protégé par `try/catch`, repli en mémoire si indisponible).
- Rafraîchissement **avant expiration** (lecture de `exp`) et sur `401` : un seul rafraîchissement à la fois, **y compris entre onglets** (Web Locks API + `BroadcastChannel` pour partager les nouveaux jetons). La rotation du backend invalide l'ancien refresh : le nouveau est enregistré immédiatement.
- Échec du rafraîchissement → déconnexion propre et redirection vers `/login?next=…`.
- Déconnexion : appel `logout` (blacklist) puis effacement local et diffusion aux autres onglets.
- Aucun jeton dans les logs, l'URL ou les rapports d'erreur.

## Tâches
- [x] Intercepteurs du client d'API (en-tête `Authorization`, un seul rafraîchissement, une seule relance de la requête), `ApiError` complet.
- [x] Store d'authentification, `useAuth`, restauration de session au démarrage (écran de chargement sobre).
- [x] Pages d'authentification avec React Hook Form + Zod ; erreurs serveur rattachées aux champs ; indications sur la politique de mot de passe (issues des erreurs serveur) ; états de chargement ; protection contre le double envoi.
- [x] Bandeau « e-mail non vérifié » avec renvoi (limité) et explication des fonctions restreintes (partage, export).
- [x] `RequireAuth` / `RedirectIfAuth` ; `next` validé (chemins internes uniquement, pas de redirection ouverte).
- [x] `AppLayout` : sidebar translucide repliable (Tableau de bord, Séances, Sportifs, Appareils, Exercices, Placements, Comparaisons, Rapports, Paramètres ; chaque entrée n'apparaît que lorsque sa route existe), barre supérieure (emplacement du sélecteur d'athlète — F07, cloche — F18, menu utilisateur avec thème — le choix de la langue vit dans « Préférences », F25), mobile : tiroir ou barre d'onglets.
- [x] Gestion globale des erreurs : `ErrorBoundary` par route, 404, bandeau hors-ligne, toasts pour les erreurs réseau, `403` expliqué — le motif serveur (ex. « Droit requis : « sessions:read » ») est repris du corps de la réponse ; les codes gérés par l'interface (`subscription_required`, `forbidden`) n'émettent pas de toast global (traitement dédié des composants).
- [x] Chargement différé par route (`lazy`).
- [x] Captures Playwright de toutes les pages d'authentification et de la coque (clair/sombre, desktop/mobile).

## Tests
- Inscription (succès, e-mail déjà utilisé, mot de passe faible), connexion (succès, erreurs), déconnexion.
- Rafraîchissement : un seul appel avec plusieurs requêtes en parallèle ; simulation de deux onglets ; échec → retour à `/login`.
- Gardes de routes, `next` sûr (refus d'une URL externe).
- Vérification d'e-mail et réinitialisation de mot de passe (liens lus dans les logs du backend en dev).
- **E2E Playwright contre le vrai backend** : inscription → vérification → connexion → arrivée sur `/app`.
- axe sur les pages d'authentification.

## Critères d'acceptation
- Du site vitrine, on se connecte avec un compte de démonstration et on arrive dans l'application ; l'actualisation de la page garde la session.
- Aucune requête protégée sans jeton ; aucune fuite de jeton dans l'URL ou les logs.
- `make check` passe.
