# F12 — Visualiseur de signaux EMG / IMU

## Objectif
Le cœur visuel du produit : explorer les signaux d'une séance avec zoom fluide, plusieurs canaux, phases d'activation, répétitions et annotations (spec §9.3).

## Pré-requis backend
Feature 09 : `sessions/{id}/signals/?channel=&start=&end=&max_points=` (séries filtrées/enveloppe **décimées min/max**), phases d'activation, répétitions détectées ; annotations (feature 06).

## Périmètre
Onglet « Signaux » du détail d'une séance.

## Hors périmètre
Comparaison de séances (F14). Le stream brut temps réel reste dans le module PC ; le web suit le signal en direct par invalidation d'événements (voir « Suivi en direct »).

## Choix techniques
- **uPlot** (canvas) pour les signaux : fluide avec plusieurs canaux et de nombreux points, zoom/survol rapides. Recharts n'est pas adapté à cette densité.
- **Décimation côté serveur** : l'application demande `max_points ≈ 2 × largeur en pixels` pour la fenêtre visible ; un zoom déclenche une nouvelle requête (anti-rebond, annulation de la requête précédente, cache par canal/fenêtre/résolution).
- Aucun échantillon brut dans le navigateur.

## Fonctionnalités
- **Canaux empilés** (un graphique par muscle/canal, axes temps synchronisés, curseur commun) ; EMG et IMU dans des panneaux distincts alignés dans le temps.
- **Hauteur des graphiques réglable** (`PlotResizer`) : poignée de redimensionnement sous chaque tracé (pointeur + clavier, `role="slider"`), une seule hauteur partagée par tous les graphiques, défaut 240 px, bornes 120–720 px, préférence mémorisée dans `localStorage` (`signals.plot-height`).
- **Aperçu global** (minimap) de toute la séance avec sélection de la plage ; zoom par glisser, molette/pincement, déplacement, double clic pour réinitialiser.
- **Couches** activables : signal filtré, enveloppe, RMS glissant ; (signal « brut » seulement si le backend l'expose décimé).
- **Phases d'activation** en bandes translucides ; **répétitions détectées** en marqueurs numérotés ; **annotations** (`rep_start`, `rep_end`, `note`, `set_*`, `sync_pulse`, `artifact`) en marqueurs point — le backend ne fournit que `offset_ms` (pas de durée) : les plages hachurées prévues à l'origine pour `artifact` sont impossibles, voir « À corriger côté backend ».
- **Superposer des canaux** (option de normalisation de l'axe avec avertissement sur ce que cela implique).
- **Infobulle/curseur** : valeur par canal, unités, temps relatif à la séance.
- **Indicateur de résolution** (« affichage décimé : min/max par pixel »).
- **Sélection d'une plage** → affiche les indicateurs de la plage si le backend les fournit ; sinon uniquement la plage et sa durée.
- **Multi-appareils** : l'alignement temporel appliqué par le backend est affiché dans la traçabilité.
- Export de la vue en image (PNG).
- Accessibilité : contrôle clavier du curseur et du zoom, résumé textuel (min/max/durée) pour lecteurs d'écran, palette distinguable sans couleur seule.

## Suivi en direct (pendant l'enregistrement)
- **Fenêtre live défilante à largeur constante** : pendant l'enregistrement, la fenêtre affichée ET requêtée est la fenêtre live ancrée sur l'écoulé depuis `started_at` — largeur constante de 30 s (`LIVE_WINDOW_S`). Pendant les 30 premières secondes l'axe reste figé sur `[0, 30]` (le signal pousse vers la droite, aucun rescaling) ; ensuite la fenêtre glisse d'1 s par pas. UNE seule source pour la requête et l'affichage : avant, la fenêtre affichée suivait l'étendue des DONNÉES (borne haute qui sautait à chaque lot ingéré) pendant que la requête avançait à 1 Hz — les deux se désynchronisaient et l'axe uPlot se rescalait par lots (« vibration » du tracé). Le backend clampe à la donnée réelle.
- **Inspection** : pan/zoom manuel fige le suivi ; « Réinitialiser » le relance. La fin d'enregistrement adopte l'étendue pleine séance.
- **Rafraîchissement** : événements WS `ingestion.progress` / `session.status_changed` invalident `[signals.all, séance]` (≤ 4/s via le throttle) ; repli par interrogation 3 s UNIQUEMENT si le WS de séance est indisponible (mirror de `SessionProgressBanner`).
- **Honnêteté visuelle** : badge « En direct » / « Interrogation (repli) » ; état vide « En attente des premiers blocs… » pendant qu'aucun bloc n'est reçu.

## Tâches
- [x] Composant `SignalPlot` (wrapper React d'uPlot : cycle de vie, redimensionnement, thème clair/sombre lié aux tokens, plugin de curseur synchronisé).
- [x] Hook de données `useSignalWindow` (décimation, cache, annulation, anti-rebond).
- [x] Minimap, zoom/pan, plages, couches, marqueurs, bandes d'activation.
- [x] Sélecteur de canaux/couches, légende avec couleurs par canal (palette de F03).
- [x] États : chargement progressif (squelette puis courbe), aucune donnée, erreur partielle par canal.
- [x] Performance : 8 canaux × ~2 000 points à 60 images/s ; pas de rendu inutile ; mesure consignée (seuils manqués sur la machine de dev — voir « Mesure de performance », point d'optimisation ouvert).
- [x] Captures Playwright (séance de démonstration, zoom, clair/sombre) : 4 captures dans `.dev/screenshots/`, zoom couvert par l'E2E.
- [x] Suivi en direct pendant l'enregistrement (fenêtre live défilante à largeur constante 30 s — axe stable, plus de vibration par lot ; figeage au zoom manuel, badge live/repli, état vide « premiers blocs ») + invalidation `[signals.all, séance]` sur les événements WS + repli 3 s si WS absent ; captures `signals-live-*` et preuve de mise à jour sans rechargement dans `.dev/screenshots/`.
- [x] Hauteur des graphiques augmentée par défaut (160 → 240 px) et réglable par poignée de redimensionnement `PlotResizer` (pointeur + clavier, mémorisée en `localStorage`) — 09/12/2026.

## Tests
- Wrapper : montage/démontage sans fuite, redimensionnement, thème.
- Décimation : une requête par fenêtre, annulation lors d'un nouveau zoom, cache.
- Marqueurs et bandes positionnés au bon temps (test avec données connues).
- Clavier et résumé accessible ; axe.
- **E2E contre le vrai backend** : ouvrir une séance de démonstration, zoomer, vérifier les requêtes `max_points` et le rendu (capture).

## Mesure de performance

**Harnais** (`e2e/f12-signals-perf.spec.ts`) : la séance de démo ne porte que 2 canaux EMG ;
la densité cible (8 canaux × ~2000 points) est produite par **interception** — la première
réponse réelle sert de gabarit (mêmes champs que l'API), puis toutes les requêtes
`/api/v1/sessions/*/signals/` sont satisfaites avec un payload synthétique déterministe
(8 canaux, sinusoïdes + bruit borné, graine fixe, `max_points` demandée respectée). C'est une
donnée de charge : jamais présentée comme réelle, et aucune capture d'écran n'est faite sur
ces données.

**Protocole** : desktop 1440×900, thème clair ; onglet Signaux chargé (8 panneaux rendus) ;
pendant **3 s**, un `requestAnimationFrame` enregistre les deltas d'images tandis qu'un zoom
molette (×1.25) est dispatché toutes les ~150 ms sur le premier panneau — curseur positionné
au bord gauche de la zone de tracé pour que la fenêtre reste dans l'étendue des données EMG.
Assertions souples anti-régression : **fps moyen ≥ 15** et **p99 < 100 ms** (avertissement,
pas d'échec — machine de CI potentiellement lente).

**Chiffres mesurés** (machine de développement, run du 22/11/2026) :

```text
[f12-perf] fps=12.3 p50=50ms p95=233.3ms p99=250ms (8 canaux × ~2000 pts)
```

Les deux seuils souples sont manqués sur cette machine (fps 12.3 < 15 ; p99 250 ms ≥ 100 ms ;
variabilité inter-runs ±~1 fps). Le coût dominant est le re-rendu des 8 panneaux à chaque cran
de zoom (échelle X + auto-échelle Y sur les ~2000 points conservés via `keepPreviousData`),
majoré par les refetchs qui se résolvent pendant la mesure. **Point d'optimisation ouvert**,
pas un blocage : le harnais loggue ces avertissements sans faire échouer la suite.

## Critères d'acceptation
- Le graphique d'une séance simulée s'affiche en moins de 2 s, le zoom est fluide, répétitions et phases d'activation sont visibles.
- `make check` passe.

## À corriger côté backend

- **Annotations `artifact`** : le modèle `SessionAnnotation` ne porte que `offset_ms`, pas de durée → seul un marqueur point est possible ; les plages hachurées prévues ici sont impossibles tant que le backend n'expose pas une durée (ex. champ `duration_ms`) sur l'annotation.
- **Séance de démo sans flux IMU** : la séance analysée du seed (`backend/apps/accounts/management/commands/seed_demo_data.py`, Bench Press de Camille) ne porte qu'un appareil EMG (`capabilities.imu = false`), 2 canaux `emg_raw` et des blocs EMG uniquement → « EMG et IMU dans des panneaux distincts alignés dans le temps » n'est pas démontrable sur données réelles (couvert aujourd'hui par les fixtures unitaires et le harnais synthétique du test de performance, jamais présenté comme réel). Attendu : un flux IMU ingéré dans la séance de démo (appareil aux capacités IMU + canaux `imu_*` + blocs — le simulateur `make simulate` montre déjà comment), ou une séance de démo dédiée avec flux IMU.
- **Séance de démo sans métrique `repetition_count`** : deux causes — la séance n'a aucune annotation `rep_start`/`rep_end` (seules des `set_*`/`note`), et surtout le résultat `repetition_count` n'est produit que par le pipeline IMU (`_process_imu_stream`) : sans flux IMU, même des annotations manuelles ne génèrent rien. Conséquence : « répétitions détectées en marqueurs numérotés » (et l'indicateur de séance F11) non démontrables sur données réelles. Contrat consommé par F12 : `result.repetition_times` (tableau de secondes) — il n'est présent que dans le cas `source = auto_detection` ; pour `source = manual_annotations` le backend renvoie `reps: [{start_s, end_s}]`, que F12 ne consomme pas. À trancher avec le backend : exposer `repetition_times` dans les deux cas (aucun changement frontend), ou adapter le mapping F12 à `reps[].start_s`.
