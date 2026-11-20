# F04 — Site vitrine

## Objectif
Un site de présentation élégant, sobre et rapide : c'est la première page que l'on voit. Il présente le produit et mène vers la connexion.

## Pré-requis
F03 (design system). Indépendant du backend (sauf tarifs en F19).

## Périmètre
Page d'accueil à défilement, pages légales provisoires, SEO de base, i18n fr/en.

## Hors périmètre
Prérendu serveur (F21), tarifs dynamiques (F19), formulaire de contact avec collecte de données (aucun endpoint backend pour l'instant : utiliser un lien `mailto:`).

## Contraintes de contenu
- Aucune allégation médicale, aucune promesse de performance non justifiée ; fatigue = indicateur indirect (voir `AGENTS.md`).
- Textes provisoires marqués `TODO(copy)` dans les fichiers de traduction ; nom du produit via `VITE_APP_NAME`.
- Pas d'images protégées : photos libres de droits (Pexels) auto-hébergées dans `public/photos/` (aucune requête tierce au runtime ; crédits et règles de remplacement dans `docs/photo-credits.md`, mention au pied de page). Les visuels techniques restent générés par le code (courbe EMG animée en SVG, visuels de cartes du bento) — le matériel n'existe pas encore.

## Pages et sections
- **`/`** (défilement vertical) :
  1. En-tête fixe translucide : logo, liens d'ancre (Produit, Coachs, Tarifs, FAQ), « Se connecter », « Commencer ». Si l'utilisateur est déjà connecté : « Ouvrir l'application ».
  2. **Hero** : grand titre, sous-titre, deux boutons sur un montage de quatre photos en fondu croisé avec zoom lent alterné (Ken Burns) et indicateurs de plan ; tout est piloté en CSS, premier plan statique avec `prefers-reduced-motion`.
  3. **Comment ça marche** : capteur → module (ordinateur ou mobile) → analyses en ligne, en trois étapes.
  4. **Fonctionnalités** : grille « bento » sur bande sombre inversée (activité musculaire EMG, mouvement IMU, graphiques interactifs, progression, partage maîtrisé avec un coach), chaque carte avec un visuel SVG animé en continu (signal EMG défilant type oscilloscope, capteur IMU en orbite avec traînée, barres en respiration, impulsion parcourant la courbe de progression, flux de tirets entre les nœuds de partage) et une teinte propre à sa métrique (EMG = accent de marque, IMU = teal, graphiques = violet, progression = vert, partage = ambre ; tokens `--bento-*`).
  5. **Sportifs / Coachs** : contrôle segmenté qui alterne les deux discours.
  6. **Vos données vous appartiennent** : partage explicite, révocable, données privées par défaut.
  7. **Compatibilité** : module pour Mac aujourd'hui, Windows et mobile « bientôt ».
  8. **Tarifs** : aperçu statique « à venir » (relié au backend en F19).
  9. **FAQ** (accordéon), **appel final**, **pied de page** (liens légaux).
- **`/legal/mentions`, `/legal/confidentialite`, `/legal/cgu`** : modèles provisoires clairement signalés comme à valider par un professionnel.

## Tâches
- [x] `MarketingLayout` (en-tête translucide, pied de page, thème, sélecteur de langue) et routes publiques.
- [x] Sections ci-dessus, responsive mobile d'abord, animations d'apparition au défilement (désactivées avec `prefers-reduced-motion`).
- [x] Courbe EMG animée (SVG) — mode « live » défilant dans le bento ; la section maquette « Aperçu de l'application » a été retirée (redondante avec le bento, décision produit).
- [x] Liens d'ancre avec défilement fluide et focus géré ; boutons vers `/login` et `/register` (conservent `next` si présent).
- [x] i18n fr + en pour tous les textes.
- [x] SEO de base : `title`, `description`, Open Graph/Twitter (composant `Seo` maison, équivalent de react-helmet-async), `lang`, `robots.txt`, `sitemap.xml`, favicon, image de partage générée.
- [ ] Chargement différé du code de l'application (la vitrine ne charge pas les écrans de l'app). — Reporté : aucune route d'application n'existe encore (F05+) ; à traiter avec `React.lazy` dès l'arrivée des routes app.
- [x] Images en formats modernes, `loading="lazy"`, dimensions réservées (pas de décalage de mise en page). — Photos WebP auto-hébergées (`public/photos/`) + SVG inline + og-image.png pour le partage ; polices auto-hébergées.
- [x] Captures Playwright (desktop, mobile, clair, sombre) de chaque section pour revue. — `e2e/marketing-home.spec.ts` : home + 3 pages légales × desktop/mobile × clair/sombre + axe.

## Tests
- Navigation par ancres, boutons de connexion/inscription, redirection si déjà connecté, changement de langue.
- axe sans violation ; navigation clavier complète.
- **Lighthouse** (cible : Performance ≥ 90, Accessibilité ≥ 95, SEO ≥ 95 sur mobile).
- Pas de requête vers des domaines tiers (polices, scripts).

## Critères d'acceptation
- La page d'accueil est belle, légère et rapide sur desktop et mobile, en clair et en sombre.
- Du site vitrine, un clic sur « Se connecter » mène à `/login`.
- `make check` passe.
