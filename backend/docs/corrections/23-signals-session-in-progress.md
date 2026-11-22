# 23 — Signaux : aperçu des séances en cours (relecture des segments d'ingestion)

Écart signalé côté frontend (F12, « À corriger côté backend ») : l'endpoint de
signaux décimés exigeait le statut ``completed`` (409 ``session_not_completed``
sinon). L'UI gère proprement ce 409 (état dédié), mais il était **impossible
d'apercevoir les signaux d'une séance en cours** — alors que ses blocs sont
déjà stockés dans les segments d'ingestion (feature 07) ; seuls les fichiers
consolidés ``RawFile`` (produits par la finalisation, feature 09/07) étaient
lus.

## Correction

- `apps/analytics/pipeline_adapter.py` :

  - ``load_live_streams(session)`` — reconstruit les streams d'une séance NON
    finalisée depuis les segments d'ingestion : même relecture que la
    consolidation (``finalize_session``, feature 07) SANS écriture de fichier —
    blocs lus par ordre de séquence, lignes alignées sur les canaux DÉCLARÉS
    (``NaN`` si un canal est absent d'un bloc), matrices concaténées. L'axe
    temps reste ``i / rate`` (pas d'horodatages absolus) : MÊME base que le
    fichier consolidé, l'aperçu et les données finales sont strictement
    comparables ;
  - ``_live_row_ids(data_type, declared)`` — identifiants de lignes avec la
    MÊME convention que le fichier consolidé (``_consolidated_ids``, feature
    07) : ``x``/``y``/``z`` par ordre de déclaration pour un flux IMU à 3 axes,
    sinon ``ch_<n>`` — les libellés restent stables entre l'aperçu et la séance
    terminée ;
  - ``load_streams_for(session)`` — sélecteur de source : fichiers consolidés
    (``completed``) ou relecture des segments (``recording``).

- `apps/analytics/services.py` : ``get_session_signals`` accepte désormais les
  statuts ``completed`` ET ``recording``. Tout autre statut (``created``,
  ``cancelled``, ``failed``) renvoie toujours 409 — le code stable
  ``session_not_completed`` est **inchangé** (l'état dédié du frontend en
  dépend), seul le message précise « en cours ou terminée ». Une séance
  ``recording`` encore vierge renvoie 200 avec ``streams: []`` (pas d'erreur —
  l'aperçu est honnête à chaque instant).

Lecture sûre pendant l'ingestion : les octets d'un bloc sont écrits dans le
segment AVANT le commit de sa ligne ``DataBlock`` (même transaction) et un
append ne tronque jamais le fichier — tout bloc dont la ligne est visible est
intégralement lisible, sans verrou supplémentaire.

## Contrat API (ce que le frontend peut désormais s'attendre)

``GET /sessions/{id}/signals/`` :

- séance ``completed`` : inchangé (fichiers consolidés de finalisation) ;
- séance ``recording`` : **200** — aperçu des blocs reçus à l'instant T, même
  forme de réponse, mêmes libellés et même base temps que les données finales ;
  aucun bloc reçu → ``streams: []`` ;
- tout autre statut : 409 ``session_not_completed`` (message mis à jour).

Aucun changement du schéma OpenAPI (la forme de la réponse 200 est identique —
``make schema-check`` passe sans régénération).

## Tests

- `apps/analytics/tests/test_api_permissions.py` :

  - ``test_uncompleted_session_rejected`` adapté : le refus 409 est couvert par
    une séance ``created`` (sans données lisibles) — une séance ``recording``
    n'est plus un cas de refus ;
  - ``TestSignalsLiveSession`` (nouveau) :

    - séance ``recording`` vierge → 200 ``streams: []`` ;
    - **mêmes blocs ingérés** : le payload de l'aperçu en cours est IDENTIQUE
      (égalité profonde) à celui de la séance une fois terminée — garantit que
      l'aperçu et les données finales sont strictement comparables ;
    - ``channel`` et ``start``/``end`` s'appliquent aussi à l'aperçu ;
    - flux IMU en cours : lignes labellisées ``x``/``y``/``z``, numéros de
      canaux déclarés (même convention que le fichier consolidé).

## Fichiers touchés

- `apps/analytics/pipeline_adapter.py` (``load_live_streams``,
  ``_live_row_ids``, ``load_streams_for``) ;
- `apps/analytics/services.py` (``get_session_signals`` : statuts éligibles,
  source de lecture, message d'erreur) ;
- `apps/analytics/tests/test_api_permissions.py`.

## Points ouverts

- Coût de relecture proportionnel à la durée de la séance : chaque requête
  rejoue TOUS les blocs reçus (comme le chargement du ``.npz`` consolidé pour
  une séance terminée). Pour de longues séances, un saut de blocs hors fenêtre
  ``start``/``end`` (offsets cumulés de ``DataBlock.n_samples``, sans lecture
  fichier) serait l'optimisation naturelle — à trancher si ça devient sensible.
