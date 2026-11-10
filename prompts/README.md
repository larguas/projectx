# Prompts opencode

Un dossier par catégorie de travail. Chaque prompt est le point d'entrée d'une
session sur un module donné : une session = une feature.

| Dossier | Module | Docs de référence |
|---|---|---|
| `backend/` | API Django EMG | `backend/docs/NN-*.md` |
| `frontend/` | Frontend web (à venir) | — |
| `desktop/` | Agent PC sensor-relay | `desktop/sensor-relay/docs/PNN-*.md` |

## Convention de nommage

`PROMPT_FEATURE_NN.md`, aligné sur le numéro du doc de la feature
(ex. `backend/PROMPT_FEATURE_07.md` ↔ `backend/docs/07-ingestion.md`).

Un prompt type contient : état du repo (features terminées), tâche (feature à
implémenter + doc de référence), ordre de lecture, points d'attention, règles
de travail (`make check`, commits Conventional, compte rendu court).

`desktop/PROMPT_ORCHESTRATE_P03-P15.md` fait exception : c'est un méta-prompt à
coller dans une session dédiée qui lance toute la séquence P03 → P15 — une
session `opencode run --auto` par feature, vérification des résultats, journal de
progression dans `desktop/PROGRESSION.md`.
