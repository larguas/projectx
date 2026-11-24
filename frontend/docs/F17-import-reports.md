# F17 — Import de fichiers, rapports et exports

## Objectif
Alimenter la plateforme sans capteur (import CSV) et produire des rapports et exports téléchargeables.

## Pré-requis backend
Feature 11 : `POST /imports/` (multipart), `GET /imports/{id}/`, rapports (`POST sessions/{id}/reports/`, `GET reports/{id}/`, `download`), exports.

## Périmètre
Assistant d'import, suivi, rapports et exports.

## Hors périmètre
Création du format PDF (backend).

## Import CSV
1. **Dépôt du fichier** (glisser-déposer + sélecteur), taille et extension contrôlées ; l'application lit **localement** les premières lignes pour l'aperçu (jamais le fichier entier en mémoire).
2. **Correspondance des colonnes** : pour chaque colonne, canal, type de signal, unités ; fréquence d'échantillonnage ; sportif, appareil (optionnel), placement (au minimum simple ; sinon « placement non déclaré » expliqué).
3. **Envoi** (multipart) avec progression, puis **suivi du traitement** (`GET imports/{id}`) : état, rapport d'erreurs par ligne téléchargeable.
4. Lien vers la séance créée dès qu'elle existe.
La documentation du format attendu est accessible depuis l'assistant.

## Rapports et exports
- Par séance : générer un rapport (JSON/CSV/PDF), suivre son état, télécharger (téléchargement authentifié par blob, nom de fichier lisible).
- Exports : indicateurs (CSV), signaux filtrés/bruts selon ce que propose le backend, avec rappel que l'en-tête contient la version d'algorithme et les paramètres.
- Liste des rapports de l'athlète actif (date, séance, format, état).

## Tâches
- [x] Assistant d'import en étapes (accessible au clavier), validations Zod, erreurs serveur lisibles.
- [x] Composant de téléchargement authentifié et de suivi d'état réutilisable.
- [x] Pages liste/détail des rapports ; boutons de génération dans le détail d'une séance et dans l'espace coach.
- [x] Droits (`reports:read`), états vide/erreur, annulation d'un suivi.
- [x] Captures Playwright.

## Tests
- Import valide, invalide (colonnes manquantes, encodage), gros fichier, rapport d'erreurs.
- Génération et téléchargement d'un rapport ; accès refusé sans scope.
- **E2E contre le vrai backend** : importer un CSV d'exemple, retrouver la séance et ses indicateurs.

## Critères d'acceptation
- Un CSV d'exemple importé apparaît comme séance analysée ; un rapport se télécharge.
- `make check` passe.
