# F03 — Design system « Apple » : tokens, composants, thèmes

## Objectif
Une identité visuelle épurée, premium, cohérente, utilisée par la vitrine et l'application. Tout le reste du frontend s'appuie sur ces briques.

## Périmètre
Tokens, typographie, thèmes clair/sombre, composants de base personnalisés (shadcn/ui), composants métier réutilisables, page de démonstration.

## Hors périmètre
Pages de la vitrine (F04) et de l'application.

## Principes visuels
- **Épuré** : beaucoup d'espace blanc, une seule couleur d'accent, peu d'ornements. Une information principale par carte.
- **Typographie** : pile système `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text"` puis **Inter** auto-hébergée (`@fontsource-variable/inter`) en repli ; grands titres à interlettrage serré, graisses 400/500/600, tailles fluides (`clamp`). Pas de CDN de polices.
- **Couleurs (tokens)** : fond `#fbfbfd`, surfaces blanches et `#f5f5f7`, texte `#1d1d1f` / secondaire `#6e6e73`, accent bleu (`#0071e3` en point de départ, modifiable en un endroit), sémantiques succès/alerte/erreur ; thème sombre : fond noir profond, surfaces `#1d1d1f`/`#2c2c2e`, mêmes accents ajustés. Contrastes AA vérifiés.
- **Formes** : rayons 12 / 18 / 28 px ; bordures fines à faible opacité ; ombres très douces et peu nombreuses.
- **Matière** : barres fixes translucides (`backdrop-filter: saturate(180%) blur(20px)` sur fond à ~75 % d'opacité), repli sans flou.
- **Mouvement** : transitions 200–400 ms, courbe douce (type ressort), apparition progressive au défilement ; tout est désactivé ou réduit avec `prefers-reduced-motion`.
- **Grille** : base de 8 px, largeurs de contenu cohérentes (vitrine ~1080 px, application fluide avec marges généreuses).
- **Graphiques** : lignes fines, grille quasi invisible, infobulles translucides, palette catégorielle de 8 teintes lisible en clair et sombre et pour les daltoniens (une couleur par canal), palette séquentielle pour les intensités.

## Tâches

### Fondations
- [ ] `styles/tokens.css` (variables CSS + thème Tailwind v4 `@theme`) : couleurs clair/sombre, typographie, espacements, rayons, ombres, durées, courbes, z-index.
- [ ] `ThemeProvider` : système / clair / sombre, préférence mémorisée (accès au stockage protégé par `try/catch`), pas de flash au chargement.
- [ ] Polices auto-hébergées, préchargement de la police principale.
- [ ] Utilitaires de mouvement (`Reveal`, transitions de page) respectant `prefers-reduced-motion`.

### Composants de base (shadcn/ui personnalisés aux tokens)
- [ ] Button (primaire, secondaire, discret, destructif, icône), Input, Textarea, Select, Checkbox, Switch, RadioGroup, Slider, Segmented control, Tabs, Badge, Card, Avatar, Tooltip, Popover, DropdownMenu, Dialog, Sheet/Drawer, Accordion, Toast (sonner), Skeleton, Progress, Separator, ScrollArea.
- [ ] Table de données (TanStack Table) minimaliste, tri, pagination alignée sur la pagination du backend, version cartes sur mobile.
- [ ] Champs de formulaire liés à React Hook Form + Zod (`FormField` : libellé, aide, erreur, erreurs serveur).
- [ ] Palette de commandes (⌘K) : optionnelle, si le temps le permet.

### Composants métier réutilisables
- [ ] `StatCard` (grand chiffre, libellé, unité, variation, mini-courbe optionnelle).
- [ ] `ChartCard` (titre, légende, actions, états chargement/erreur/vide) et thème de graphiques (Recharts et uPlot) lié aux tokens.
- [ ] `StatusBadge` pour les statuts de séance (`created`, `recording`, `completed`, `cancelled`, `failed`) et d'analyse (`pending`, `running`, `succeeded`, `failed`).
- [ ] `ComparabilityBadge` pour `identical`, `equivalent`, `approximate`, `different`, `unknown`.
- [ ] `CaveatList` : liste de réserves lisible (icône d'information, ton neutre) — obligatoire sur toute comparaison.
- [ ] `EmptyState` (illustration légère + message + action), `ErrorState` (message + « Réessayer »), `PageHeader`, `Section`.

### Page de démonstration
- [ ] Route `/_dev/design` (dev uniquement) montrant tous les composants et états, en clair et en sombre.
- [ ] Captures Playwright de la page (desktop et mobile, clair et sombre) dans `.dev/screenshots/` pour revue.

## Tests
- Tests RTL des composants interactifs (clavier, focus, états).
- **axe** sans violation sur `/_dev/design` en clair et en sombre.
- Test de contraste des paires de tokens principales (script).
- Thème : préférence système, bascule, persistance.

## Critères d'acceptation
- La page `/_dev/design` donne un rendu soigné, cohérent et lisible sur desktop et mobile, clair et sombre (validé sur captures).
- Aucune couleur ou taille en dur dans les composants.
- `make check` passe.
