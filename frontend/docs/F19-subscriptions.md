# F19 — Abonnements, tarifs et droits

## Objectif
Afficher les offres, gérer son abonnement et adapter l'interface aux droits, **après** un produit fonctionnel (spec §18).

## Pré-requis backend
Feature 13 : `plans` (public), `subscriptions/me`, `checkout`, `cancel`, entitlements et quotas.

## Périmètre
Tarifs publics, page d'abonnement, interface adaptée aux droits.

## Hors périmètre
Saisie de carte dans notre interface : le paiement passe par la page hébergée du prestataire (aucune donnée de paiement ne transite par le frontend).

## Écrans
- **Tarifs** (vitrine `#tarifs` et page `/pricing`) : offres lues depuis `GET /plans/` (repli statique si indisponible), comparatif sobre, bouton vers l'inscription ou la souscription.
- **Abonnement** (`/app/settings/billing`) : offre actuelle, statut (`trialing/active/past_due/canceled/expired`), période en cours, résiliation et reprise (avec confirmation), accès au paiement (redirection vers le prestataire), pages de retour `/billing/success` et `/billing/cancel`.
- **Droits** : composant `UpgradePrompt` quand une fonction n'est pas incluse, jauges de quotas (nombre de sportifs, séances du mois, stockage) avec avertissement avant dépassement.
- **Dégradation en douceur** : abonnement expiré ou impayé → bannière claire ; les données restent consultables ; seules les actions concernées sont limitées.

## Tâches
- [x] Hooks `useEntitlements()` et composant `RequireEntitlement`.
- [x] Gestion des réponses d'erreur de droits/quotas du backend (message explicatif + lien vers les offres).
- [x] Pages et composants ci-dessus, i18n, états vide/erreur.
- [x] Mise à jour de la section Tarifs de la vitrine (F04).
- [x] Captures Playwright.
- [x] Routes `/pricing`, `/billing/success`, `/billing/cancel` et `/app/settings/billing` (lazy, sous `MarketingLayout`/`AppLayout`).
- [x] Pages de retour `/billing/success` et `/billing/cancel` (copie honnête, sans fausse confirmation).
- [x] Jauges de quotas (sportifs, séances du mois, stockage) avec avertissement dès 80 %.
- [x] Bannière de dégradation (past_due / canceled / expired) dans `AppLayout` — données toujours lisibles.
- [x] Tests unitaires (statuts, fonction verrouillée, quota atteint, expiré/lecture conservée, repli tarifs, checkout 503/200, retours) et E2E `e2e/billing-f19.spec.ts` (axe clair/sombre).

## Tests
- Chaque statut d'abonnement ; fonction verrouillée ; quota atteint ; abonnement expiré (lecture conservée).
- Retour de paiement succès/annulation ; aucune donnée de paiement dans nos requêtes.
- Tarifs avec repli quand `plans` est indisponible.

## Critères d'acceptation
- Les limites d'une offre sont expliquées dans l'interface sans bloquer l'accès aux données existantes.
- `make check` passe.
