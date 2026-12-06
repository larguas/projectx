# 24 — Analyse automatique : passe-bande dérivé du signal réel (Nyquist)

## Constat

La séance réelle du 2026-12-06 (MyoWare 2.0, ~331 Hz) a échoué en analyse
automatique avec :

> borne haute du passe-bande (200 Hz) ≥ Nyquist (165.5 Hz à fs=331 Hz) :
> fréquence d'échantillonnage trop basse pour cette bande

Cause : `create_auto_run()` crée le run avec `params={}` → défauts de
`ProcessingParams` → `bandpass_high_hz=200.0`, calibré pour le protocole v1.0
(échantillonnage 500 Hz, doc feature 09). Le capteur réel échantillonne à
~331 Hz (constaté le 2026-12-04, `SENSOR_FINDINGS.md`) → Nyquist 165,5 Hz →
la validation Nyquist du moteur (`preprocessing.py`) refuse le filtre, le run
passe `failed` avec le message explicite ci-dessus. Le chemin manuel
(retraitement à la demande, `params={calibration: …}`) a le même défaut.

## Correction

`apps/analytics/services.py` :

- `_derive_bandpass_defaults(params_data, streams)` — complète les paramètres
  de traitement NON explicités d'après le signal réel :

  - si `bandpass_high_hz` est fourni explicitement (ou `bandpass_enabled`
    explicitement faux) : RIEN n'est dérivé — la validation stricte du moteur
    reste inchangée (un paramètre utilisateur invalide échoue toujours) ;
  - sinon, borne haute dérivée = `min(200, 0.95 × Nyquist)` calculée sur le
    minimum des fréquences d'échantillonnage des flux EMG (marge de 5 % sous
    Nyquist plutôt que de coller à la limite) ;
  - si la borne dérivée ne dépasse pas la borne basse (signal très bas, ex.
    fs=40 Hz) : `bandpass_enabled=False` + caveat `bandpass_disabled`
    (journalisé dans `input_summary`, jamais deviné) ;
  - si le défaut respecte déjà Nyquist (ex. 500 Hz) : rien n'est dérivé.

- `execute_run()` : applique la dérivation AVANT validation, puis persiste les
  valeurs dérivées sur `run.params` (provenance : le drawer affiche les
  valeurs réellement appliquées, pas les défauts du moteur).

`apps/signal_processing/engine/types.py` : docstring de `bandpass_high_hz`
corrigée (le « 500 Hz » documenté est une hypothèse obsolète — renvoi vers la
dérivation).

Frontend : libellés du caveat `bandpass_disabled` ajoutés (`analytics.caveats`,
fr/en).

## Contrat API

`GET /sessions/{id}/analytics/` (et `/analytics/runs/`) : `run.params` peut
désormais contenir `bandpass_high_hz` (dérivé) ou `bandpass_enabled: false` +
caveat `bandpass_disabled` — forme inchangée (JSON), seulement plus honnête.
Aucun changement de schéma OpenAPI.

## Tests

`apps/analytics/tests/test_bandpass_defaults.py` (nouveau) :

- 331 Hz : run auto réussi, borne haute dérivée sous Nyquist et persistée ;
- borne haute EXPLICITE à 331 Hz : run échoué (validation stricte inchangée),
  aucune dérivation ;
- fs=40 Hz : passe-bande désactivé + caveat `bandpass_disabled`, run réussi ;
- `bandpass_enabled: false` explicite : aucune dérivation ;
- 500 Hz : le défaut respecte Nyquist → rien n'est dérivé.

## Points ouverts

- Le retraitement en masse (`reprocess`) hérite de la même dérivation (même
  chemin `execute_run`) — non testé ici, comportement identique.
