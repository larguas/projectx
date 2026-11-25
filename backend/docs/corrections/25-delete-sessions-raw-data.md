# 25 — Suppression de séance : ordre des lignes de données brutes

Écart signalé côté frontend (F17/F10) : `DELETE /api/v1/sessions/{id}/` échoue
(500 côté frontend, 409 générique `conflict` côté API) dès qu'une séance porte
des lignes de données brutes (feature 07) mais **aucun** run d'analyse —
`DataBlock.segment` est en PROTECT, et le CASCADE `session.delete()` lèverait
`ProtectedError: Cannot delete some instances of model 'Session' ...
'RawSegment.session'` au lieu du 204 attendu.

## Correction

Dans `delete_session` (`apps/sessions/services.py`, doc 16) : après le
précontrôle `has_analysis_runs` et **avant** `locked.delete()`, les lignes de
données brutes sont supprimées MANUELLEMENT, dans l'ordre des dépendances :

1. `DataBlock` (porte `segment` PROTECT → elle doit partir en premier) ;
2. `RawSegment` ;
3. `RawFile` ;
4. `IngestionStats`.

Puis `locked.delete()` — CASCADE inchangé sur canaux / appareils / annotations
(SET_NULL sur `Calibration.source_session`), et le nettoyage disque
(`RawStore.delete`) précède toujours les suppressions DB. Le code d'erreur 409
`has_analysis_runs` (doc 16) reste inchangé.

Fichiers touchés : `apps/sessions/services.py`,
`apps/sessions/tests/test_api_delete.py`. Aucun changement d'API.

## Contrat API

Inchangé — `DELETE /api/v1/sessions/{id}/` :

- **204** No Content — séance (et ses lignes de données brutes : blocs,
  segments, fichiers consolidés, stats d'ingestion) supprimée. Cette opération
  fonctionne désormais **aussi** lorsqu'il n'y a aucun run d'analyse (jusqu'ici
  409 générique).
- **403** `forbidden`, **404** `not_found`, **409** `has_analysis_runs` — comme
  documentés en doc 16.

## Tests

Nouvelle classe `TestSessionDeleteWithRawData` dans
`apps/sessions/tests/test_api_delete.py` : séance + segment + bloc + fichier
brut + stats d'ingestion → 204, et suppression de la ligne `Session` et de
chacune des lignes brutes. Le test a été vérifié pour échouer (409) sans la
correction.

## À savoir côté frontend

Aucune évolution du contrat : un 204 `DELETE /sessions/{id}/` est attendu même
sur une séance porteuse de données brutes (lecture, segments d'ingestion —
jamais d'analyse). Le nettoyage E2E F17 en bénéficie (doc 24).
