# Crédits photographiques — site vitrine (F04)

Les photos du site d'accueil sont auto-hébergées dans `public/photos/` (WebP,
rognées aux dimensions affichées, aucune requête tiers à l'exécution).

Source : **Pexels** (licence Pexels — utilisation commerciale autorisée,
aucune attribution requise ; crédit conservé ici par précaution et transparence).

| Fichier | Dimensions | Photo Pexels | Description |
|---|---|---|---|
| `hero-deadlift.webp` | 2400 × 1350 (16:9) | [#9602283](https://www.pexels.com/photo/9602283/) | Soulevé de terre en salle sombre — montage hero, plan 1. |
| `hero-race-start.webp` | 2400 × 1350 (16:9) | [#31381385](https://www.pexels.com/photo/31381385/) | Sprinter au bloc de départ, ciel dramatique — montage hero, plan 2. |
| `hero-run.webp` | 2400 × 1350 (16:9) | [#31633741](https://www.pexels.com/photo/31633741/) | Coureuse urbaine de nuit, noir et blanc, ombre portée dramatique — montage hero, plan 3. |
| `hero-pullup.webp` | 2400 × 1350 (16:9) | [#9644821](https://www.pexels.com/photo/9644821/) | Traction sur rig en salle sombre — montage hero, plan 4. |
| `athlete-session.webp` | 1200 × 1500 (4:5) | [#6739120](https://www.pexels.com/photo/6739120/) | Athlète en hoodie et legging, salle de boxe — panneau « Sportifs ». |
| `coach-review.webp` | 1200 × 1500 (4:5) | [#3912468](https://www.pexels.com/photo/3912468/) | Coach et athlètes regardant un téléphone — panneau « Coachs ». |
| `cta-grip.webp` | 2000 × 1125 (16:9) | [#37281143](https://www.pexels.com/photo/37281143/) | Poigne sur haltère en contre-jour — fond de l'appel final. |

Règle de remplacement : toute photo ajoutée par la suite doit être auto-hébergée
dans `public/photos/` (WebP, dimensions réservées dans le balisage) et listée
ici avec sa licence. Aucune marque ni logo tiers ne doit apparaître en évidence.

## Images d'exercices — bibliothèque F08

Les images d'exercices sont stockées **côté backend** (galerie de la bibliothèque
partagée, servie sous `/media/exercise-images/library/`), pas en `public/`
frontend : elles sont seedées par les migrations `0006`/`0007`/`0008` depuis
`backend/apps/exercises/library_manifest.json` (1 231 métadonnées : slug, label,
file, order) et servies par le backend, jamais inventées côté frontend. Le
fichier d'image lui-même **n'est pas embarqué dans le repo** (licence 3 du
Free tier — pas de redistribution du dataset) : il est téléchargé au déploiement
via `make library-images` (extraction du ZIP officiel RepDB dans
`backend/media/exercise-images/library/`). Le choix d'une image se fait depuis le
formulaire d'exercice (picker de la bibliothèque — parcours + recherche — ou
upload personnalisé, `media/exercise-images/upload/`).

Source : **RepDB Free Tier** (illustrations plates, 512×512 WebP) —
<https://repdb.co> / <https://github.com/RepDB/exercise-dataset>.
Licence : **Free tier v1.0** — utilisation libre (commerciale incluse) **avec
attribution requise** : lien visible « Exercise data by RepDB (repdb.co) »
(affiché dans le pied de page de l'application et dans `README.md`).
Usages exclus (termes 3 à 5 de la licence) : republication, revente ou
repaquettage des images ou de la dataset sous forme de dataset (usage in-app
uniquement) ; dérivations (upscale, sacrifice de fond) hors usage in-app ;
et utilisation des images comme entrée ou matériau de conditionnement d'un
modèle génératif. Aucune autre source n'est utilisée pour les images d'exercices.

La bibliothèque couvre les 708 exercices du free tier RepDB (poses `start`,
`peak`, `main`) — 1 231 illustrations au total, indexées par le manifest.

| Aspect | Valeur |
|---|---|
| Nombre de photos | 1 231 |
| Format | WebP 512×512 |
| Fichiers | téléchargés via `make library-images` (jamais commités) |
| Métadonnées | `backend/apps/exercises/library_manifest.json` (JSON par ligne, committé) |
| Rechargement d'un fichier | `make library-images` (les fichiers identiques sont laissés en place) |

Exercices non couverts par l'illustration par défaut : ceux sans photo dans le
manifest (pas d'illustration inventée) — le panneau affiche un placeholder neutre
(icône barre de charge). Le panneau affiche également des placeholders pour les
exercices personnels.

Les uploads personnalisés (champ `image_upload`, `media/exercise-images/upload/`)
sont des fichiers utilisateurs : aucune source externe, aucune licence connue.
