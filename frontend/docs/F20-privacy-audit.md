# F20 — Confidentialité, historique d'accès et RGPD

## Objectif
Donner à l'utilisateur la maîtrise de ses données : voir qui y accède, exporter, supprimer, consentir (spec §13.3).

## Pré-requis backend
Feature 14 : `audit` (consultation), export de données, suppression de compte, consentements (`Consent`). Partages (feature 03).

## Périmètre
Pages de confidentialité de l'application, pages légales définitives, consentements.

## Hors périmètre
Rédaction juridique (à faire par un professionnel).

## Écrans (`/app/privacy/*`)
- **Qui peut voir mes données** : synthèse des partages actifs (qui, quels scopes en langage clair, expiration), révocation en un clic (réutilise F07).
- **Historique d'accès** : journal des accès à mes données (qui, quoi, quand, depuis quel contexte), filtres par acteur/action/date, pagination. Un administrateur a une vue globale séparée si le backend l'autorise.
- **Exporter mes données** : demande, suivi de la préparation (asynchrone, notification), téléchargement de l'archive.
- **Supprimer mon compte** : explication des conséquences (données, partages, fichiers de signaux), confirmation renforcée (mot de passe + saisie d'un mot de confirmation), état de la suppression.
- **Consentements** : acceptation des conditions et de la politique de confidentialité par version ; modale de nouvelle acceptation quand une version change ; liste de ses consentements.
- **Pages légales** : version finale des mentions, de la confidentialité et des CGU (contenu fourni par toi), politique de conservation des données.

## Cookies et traceurs
- Par défaut aucun traceur ; si un outil de mesure d'audience est ajouté un jour, il passe par une bannière de consentement avec refus aussi simple que l'acceptation.

## Tâches
- [ ] Pages ci-dessus avec états vide/chargement/erreur, i18n, confirmations renforcées.
- [ ] Modale de consentement versionnée, connectée à l'API.
- [ ] Téléchargement authentifié de l'archive d'export.
- [ ] Déconnexion et nettoyage local après suppression de compte.
- [ ] Captures Playwright.

## Tests
- Historique : filtres, pagination, isolation (un utilisateur ne voit que son journal).
- Export : demande, suivi, téléchargement. Suppression : confirmations, déconnexion, accès impossible ensuite.
- Consentement : nouvelle version → modale ; acceptation enregistrée.
- **E2E contre le vrai backend** : partager, constater l'entrée dans l'historique, révoquer.

## Critères d'acceptation
- Un sportif voit qui a accédé à ses données et peut exporter ou supprimer son compte depuis l'interface.
- `make check` passe.
