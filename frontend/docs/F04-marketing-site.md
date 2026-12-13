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
  1. En-tête fixe translucide : logo, liens d'ancre (Produit, Application, Coachs, Tarifs, FAQ), « Se connecter », « Commencer ». Si l'utilisateur est déjà connecté : « Ouvrir l'application ». Les cinq ancres ne tenant pas dans l'en-tête sous 1024 px, la navigation d'ancre et les actions passent en menu compact (hamburger) sous ce breakpoint.
  2. **Hero** : grand titre, sous-titre, deux boutons sur un montage de quatre photos en fondu croisé avec zoom lent alterné (Ken Burns) et points de plan ; le plan actif est piloté par React — auto-défilement toutes les 6 s, points = vrais boutons cliquables (clavier + lecteur d'écran) qui sautent au plan voulu et réarment le défilement — fondu en transition d'opacité (`--duration-hero`) ; premier plan statique avec `prefers-reduced-motion` (les clics basculent instantanément).
  3. **Comment ça marche** : capteur → module (ordinateur ou mobile) → analyses en ligne, en trois étapes de hauteur strictement égale, chacune portant sa teinte au hover (accent de marque / teal IMU / violet graphiques — tokens `--bento-*` réutilisés).
  4. **Fonctionnalités** : grille « bento » sur bande sombre inversée (activité musculaire EMG, mouvement IMU, graphiques interactifs, progression, partage maîtrisé avec un coach), chaque carte avec un visuel SVG animé en continu (signal EMG défilant type oscilloscope, capteur IMU en orbite avec traînée, barres en respiration, impulsion parcourant la courbe de progression, flux de tirets entre les nœuds de partage) et une teinte propre à sa métrique (EMG = accent de marque, IMU = teal, graphiques = violet, progression = vert, partage = ambre ; tokens `--bento-*`) ; au survol ou au focus clavier du visuel (bouton natif, libellé ARIA) deux régimes : **IMU et partage** révèlent un panneau de détails concrets de la métrique — faits produit, exemples marqués « Ex. » ; **EMG, barres et progression** figurent une interaction type Grafana — les animations se mettent en pause, un réticule dans la teinte de la métrique suit le curseur (tap qui épingule sur tactile, position par défaut au focus clavier) et une infobulle compacte affiche la valeur à cet endroit : les visuels RENDENT les tableaux que les infobulles LISENT (source unique, helper `buildEmgSamples` exporté d'`EmgCurve`, phase du défilement EMG lue au figement pour que la valeur corresponde bien à la courbe sous le curseur) — valeurs relatives marquées « Ex. », jamais de % MVC ni d'interprétation médicale.
  5. **Application au complet** (ancre `application`, ajoutée à la navigation) : ce que l'application sait faire au-delà de la mesure. Vedette **Coach IA** sur carte sombre inversée — faits produit de F23 uniquement (modèle exécuté sur le serveur de l'instance, aucune donnée ne quitte l'instance, consentement explicite et versionné stocké côté serveur, propositions applicables validées par l'utilisateur) — avec maquette de discussion purement décorative (`aria-hidden`) ; puis grille de neuf capacités (séances & annotations, tableau de bord, comparaison & équilibre, insights & assistant, poids de corps, espace coach, import CSV & rapports, temps réel, confidentialité & RGPD), chaque carte avec une puce d'icône teintée (`--bento-*` réutilisés, glyphe en `text-foreground` pour rester lisible en clair et en sombre) et un hover sobre (lift + bordure teintée). Aucune promesse de performance, aucune interprétation médicale.
  6. **Sportifs / Coachs** : contrôle segmenté qui alterne les deux discours.
  7. **Vos données vous appartiennent** : bande inversée asymétrique — manifeste typographique à l'accent coloré + liste des trois engagements (partage explicite, révocable, privées par défaut) à gauche ; visuel SVG d'appartenance à droite (appareil → coffre verrouillé aux points de données en orbite → coach, via un seul chemin franchi par une serrure) ; ligne de chiffres pleine largeur (« 0 donnée partagée sans votre accord · 1 clic pour révoquer · 100 % de vos données à vous »).
  8. **Compatibilité** : module pour Mac aujourd'hui, Windows et mobile « bientôt ».
  9. **Tarifs** : proposition de formules statique positionnée sur le marché (Essentiel gratuit — 3 séances/mois ; Athlète 9,90 €/mois ou 79 €/an, mise en avant « Recommandé » ; Coach 29 €/mois ou 239 €/an, jusqu'à 5 athlètes) avec bascule mensuel/annuel (défaut annuel, ≈ 4 mois offerts) et badge d'honnêteté « Offre de lancement — indicative » ; prix indicatifs, reliés au backend en F19.
  10. **FAQ** (accordéon, dont la question sur les données du Coach IA), **appel final**, **pied de page** (liens légaux).
- **`/legal/mentions`, `/legal/confidentialite`, `/legal/cgu`** : modèles provisoires clairement signalés comme à valider par un professionnel.

## Tâches
- [x] `MarketingLayout` (en-tête translucide, pied de page, thème, sélecteur de langue) et routes publiques.
- [x] Sections ci-dessus, responsive mobile d'abord, animations d'apparition au défilement (désactivées avec `prefers-reduced-motion`).
- [x] Courbe EMG animée (SVG) — mode « live » défilant dans le bento ; la section maquette « Aperçu de l'application » a été retirée (redondante avec le bento, décision produit).
- [x] Liens d'ancre avec défilement fluide et focus géré ; boutons vers `/login` et `/register` qui conservent `?next=…` de l'URL entrante (validé) et retombent sur `/app` — un clic sur la vitrine mène directement à l'application après connexion, jamais au site d'accueil.
- [x] i18n fr + en pour tous les textes.
- [x] SEO de base : `title`, `description`, Open Graph/Twitter (composant `Seo` maison, équivalent de react-helmet-async), `lang`, `robots.txt`, `sitemap.xml`, favicon, image de partage générée.
- [ ] Chargement différé du code de l'application (la vitrine ne charge pas les écrans de l'app). — Reporté : aucune route d'application n'existe encore (F05+) ; à traiter avec `React.lazy` dès l'arrivée des routes app.
- [x] Images en formats modernes, `loading="lazy"`, dimensions réservées (pas de décalage de mise en page). — Photos WebP auto-hébergées (`public/photos/`) + SVG inline + og-image.png pour le partage ; polices auto-hébergées.
- [x] Captures Playwright (desktop, mobile, clair, sombre) de chaque section pour revue. — `e2e/marketing-home.spec.ts` : home + 3 pages légales × desktop/mobile × clair/sombre + axe.
- [x] Section « Application au complet » (extension F04) : mise en avant des fonctionnalités ajoutées après la première vitrine — Coach IA (F23) en vedette, puis séances (F10), tableau de bord (F13), comparaison & équilibre (F14), insights (F15), espace coach (F16), imports & rapports (F17), temps réel (F18), confidentialité (F20) et poids de corps (F22) en grille ; ancre « Application » dans la navigation (en-tête + pied de page) ; question FAQ sur les données du Coach IA ; description SEO enrichie.

## Tests
- Navigation par ancres, boutons de connexion/inscription, redirection si déjà connecté, changement de langue.
- axe sans violation ; navigation clavier complète.
- **Lighthouse** (cible : Performance ≥ 90, Accessibilité ≥ 95, SEO ≥ 95 sur mobile).
- Pas de requête vers des domaines tiers (polices, scripts).

## Critères d'acceptation
- La page d'accueil est belle, légère et rapide sur desktop et mobile, en clair et en sombre.
- Du site vitrine, un clic sur « Se connecter » mène à `/login`.
- `make check` passe.
