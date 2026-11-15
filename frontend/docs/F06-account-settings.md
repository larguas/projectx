# F06 — Compte, sécurité et activation du module PC

## Objectif
Gérer son profil et sa sécurité, et permettre d'**approuver la connexion du module PC** (flux « device code »).

## Pré-requis backend
Feature 02 : `users/me` (GET/PATCH), `auth/password/change`, `auth/device/approve`, `auth/clients` (liste/révocation), vérification d'e-mail.

## Périmètre
Pages de paramètres, page d'activation, appareils/clients connectés.

## Hors périmètre
Facturation (F19), export et suppression de compte (F20).

## Écrans (`/app/settings/*` et `/activate`)
- **Profil** : prénom, nom, langue, fuseau horaire.
- **Sécurité** : changement de mot de passe, statut de vérification d'e-mail.
- **Préférences** : thème (système/clair/sombre), langue de l'interface.
- **Applications connectées** : liste des clients autorisés (module PC, mobile) avec nom, version, dernière activité ; bouton « Révoquer » avec confirmation.
- **`/activate`** : page où l'on saisit (ou arrive avec `?code=…` pré-rempli) le code affiché par le module PC, puis « Autoriser » ou « Refuser ». Si non connecté : connexion puis retour avec le code conservé.

## Tâches
- [ ] Pages de paramètres avec navigation latérale interne, formulaires RHF + Zod.
- [ ] Page `/activate` : saisie du code (format lisible, majuscules automatiques), affichage clair de ce que l'on autorise (nom et type du client si fournis), confirmation, succès, erreurs (code expiré, déjà utilisé, trop de tentatives).
- [ ] Liste et révocation des clients connectés ; après révocation le module doit se reconnecter (le message l'explique).
- [ ] Bandeau et action de renvoi de la vérification d'e-mail.
- [ ] Mise à jour du profil reflétée immédiatement dans le menu utilisateur et la langue.
- [ ] Captures Playwright de chaque écran.

## Tests
- Modification du profil, changement de mot de passe (ancien incorrect, nouveau faible).
- Activation : code valide/expiré/réutilisé, refus, code pré-rempli par l'URL, passage par la connexion.
- Révocation d'un client.
- **E2E avec le faux module PC** : demande de code côté API, approbation via l'interface, récupération du jeton (reproduit le flux de la feature P06 du module).

## Critères d'acceptation
- Le module PC peut être autorisé depuis cette page sans que l'utilisateur ne saisisse son mot de passe dans le module.
- `make check` passe.
