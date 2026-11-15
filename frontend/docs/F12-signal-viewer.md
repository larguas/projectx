# F12 — Visualiseur de signaux EMG / IMU

## Objectif
Le cœur visuel du produit : explorer les signaux d'une séance avec zoom fluide, plusieurs canaux, phases d'activation, répétitions et annotations (spec §9.3).

## Pré-requis backend
Feature 09 : `sessions/{id}/signals/?channel=&start=&end=&max_points=` (séries filtrées/enveloppe **décimées min/max**), phases d'activation, répétitions détectées ; annotations (feature 06).

## Périmètre
Onglet « Signaux » du détail d'une séance.

## Hors périmètre
Signal en direct (c'est le rôle du module PC), comparaison de séances (F14).

## Choix techniques
- **uPlot** (canvas) pour les signaux : fluide avec plusieurs canaux et de nombreux points, zoom/survol rapides. Recharts n'est pas adapté à cette densité.
- **Décimation côté serveur** : l'application demande `max_points ≈ 2 × largeur en pixels` pour la fenêtre visible ; un zoom déclenche une nouvelle requête (anti-rebond, annulation de la requête précédente, cache par canal/fenêtre/résolution).
- Aucun échantillon brut dans le navigateur.

## Fonctionnalités
- **Canaux empilés** (un graphique par muscle/canal, axes temps synchronisés, curseur commun) ; EMG et IMU dans des panneaux distincts alignés dans le temps.
- **Aperçu global** (minimap) de toute la séance avec sélection de la plage ; zoom par glisser, molette/pincement, déplacement, double clic pour réinitialiser.
- **Couches** activables : signal filtré, enveloppe, RMS glissant ; (signal « brut » seulement si le backend l'expose décimé).
- **Phases d'activation** en bandes translucides ; **répétitions détectées** en marqueurs numérotés ; **annotations** (`rep_start`, `rep_end`, `note`, `set_*`, `sync_pulse`) en marqueurs ; plages `artifact` hachurées.
- **Superposer des canaux** (option de normalisation de l'axe avec avertissement sur ce que cela implique).
- **Infobulle/curseur** : valeur par canal, unités, temps relatif à la séance.
- **Indicateur de résolution** (« affichage décimé : min/max par pixel »).
- **Sélection d'une plage** → affiche les indicateurs de la plage si le backend les fournit ; sinon uniquement la plage et sa durée.
- **Multi-appareils** : l'alignement temporel appliqué par le backend est affiché dans la traçabilité.
- Export de la vue en image (PNG).
- Accessibilité : contrôle clavier du curseur et du zoom, résumé textuel (min/max/durée) pour lecteurs d'écran, palette distinguable sans couleur seule.

## Tâches
- [ ] Composant `SignalPlot` (wrapper React d'uPlot : cycle de vie, redimensionnement, thème clair/sombre lié aux tokens, plugin de curseur synchronisé).
- [ ] Hook de données `useSignalWindow` (décimation, cache, annulation, anti-rebond).
- [ ] Minimap, zoom/pan, plages, couches, marqueurs, bandes d'activation.
- [ ] Sélecteur de canaux/couches, légende avec couleurs par canal (palette de F03).
- [ ] États : chargement progressif (squelette puis courbe), aucune donnée, erreur partielle par canal.
- [ ] Performance : 8 canaux × ~2 000 points à 60 images/s ; pas de rendu inutile ; mesure consignée.
- [ ] Captures Playwright (séance de démonstration, zoom, clair/sombre).

## Tests
- Wrapper : montage/démontage sans fuite, redimensionnement, thème.
- Décimation : une requête par fenêtre, annulation lors d'un nouveau zoom, cache.
- Marqueurs et bandes positionnés au bon temps (test avec données connues).
- Clavier et résumé accessible ; axe.
- **E2E contre le vrai backend** : ouvrir une séance de démonstration, zoomer, vérifier les requêtes `max_points` et le rendu (capture).

## Critères d'acceptation
- Le graphique d'une séance simulée s'affiche en moins de 2 s, le zoom est fluide, répétitions et phases d'activation sont visibles.
- `make check` passe.
