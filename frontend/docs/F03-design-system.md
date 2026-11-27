# F03 — Design system « Apple × fitness » : tokens, composants, thèmes

## Objectif
Une identité visuelle affirmée, premium et fitness, cohérente, utilisée par la vitrine et l'application. Tout le reste du frontend s'appuie sur ces briques.

## Périmètre
Tokens, typographie, thèmes clair/sombre, composants de base personnalisés (shadcn/ui), composants métier réutilisables, page de démonstration.

## Hors périmètre
Pages de la vitrine (F04) et de l'application.

## Principes visuels (refonte 2026 — « Apple × fitness »)
- **Épuré et affirmé** : beaucoup d'espace, une seule identité de marque — la discipline Apple (hiérarchie, matérialité) au service d'une signature fitness « volt » (lime électrique → turquoise) plutôt que d'un accent unique bleu. Une information principale par carte.
- **Typographie** : pile système `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text"` puis **Inter** auto-hébergée (`@fontsource-variable/inter`) en repli ; petits titres fluidifiés et plus marquants (`clamp`), graisses 400/500/600, interlettrage serré. Pas de CDN de polices.
- **Couleurs (tokens)** : clair — fond troué `#f4f5f9` avec halos d'ambiance, surfaces blanches, texte `#16171c` / secondaire `#575d6b`, primaire quasi-noir `#101114`, liens `#3f6212` ; sombre — fond noir profond `#07080c`, surfaces `#13151c`/`#1a1d25`, texte `#f4f5f7` / secondaire `#a0a6b1`, primaire = volt électrique `#a3e635` (texte quasi-noir, ratio élevé), liens `#bef264` ; signature volt : `--volt`, `--volt-foreground`, `--gradient-volt` (lime → turquoise), réservés aux CTA/halos et jamais à du texte sur fond clair. Sémantiques succès/alerte/erreur ; thèmes inversés de la vitrine constants. Contrastes AA vérifiés.
- **Formes** : rayons 12 / 18 / 28 px ; bordures fines à faible opacité ; ombres douces, plus une `--shadow-elevated` pour les surfaces interactives et un `--shadow-glow` coloré pour les CTA volt.
- **Matière** : barres fixes translucides (`backdrop-filter: saturate(180%) blur(20px)` sur fond à ~75 % d'opacité), repli sans flou.
- **Mouvement** : transitions 200–400 ms, courbe douce (type ressort), apparition progressive au défilement ; tout est désactivé ou réduit avec `prefers-reduced-motion`.
- **Grille** : base de 8 px, largeurs de contenu cohérentes (vitrine ~1080 px, application fluide avec marges généreuses).
- **Graphiques** : lignes fines, grille quasi invisible, infobulles translucides, palette catégorielle de 8 teintes lisible en clair et sombre et pour les daltoniens (une couleur par canal), palette séquentielle pour les intensités (teinte volt).

## Tâches

### Fondations
- [x] `styles/tokens.css` (variables CSS + thème Tailwind v4 `@theme`) : couleurs clair/sombre, typographie, espacements, rayons, ombres, durées, courbes, z-index.
- [x] `ThemeProvider` : système / clair / sombre, préférence mémorisée (accès au stockage protégé par `try/catch`), pas de flash au chargement.
- [x] Polices auto-hébergées, préchargement de la police principale.
- [x] Utilitaires de mouvement (`Reveal`, transitions de page) respectant `prefers-reduced-motion`.

### Composants de base (shadcn/ui personnalisés aux tokens)
- [x] Button (primaire, secondaire, discret, destructif, icône), Input, Textarea, Select, Checkbox, Switch, RadioGroup, Slider, Segmented control, Tabs, Badge, Card, Avatar, Tooltip, Popover, DropdownMenu, Dialog, Sheet/Drawer, Accordion, Toast (sonner), Skeleton, Progress, Separator, ScrollArea.
- [x] Table de données (TanStack Table) minimaliste, tri, pagination alignée sur la pagination du backend, version cartes sur mobile.
- [x] Champs de formulaire liés à React Hook Form + Zod (`FormField` : libellé, aide, erreur, erreurs serveur).
- [ ] Palette de commandes (⌘K) : optionnelle, si le temps le permet.

### Composants métier réutilisables
- [x] `StatCard` (grand chiffre, libellé, unité, variation, mini-courbe optionnelle).
- [x] `ChartCard` (titre, légende, actions, états chargement/erreur/vide) et thème de graphiques (Recharts et uPlot) lié aux tokens.
- [x] `StatusBadge` pour les statuts de séance (`created`, `recording`, `completed`, `cancelled`, `failed`) et d'analyse (`pending`, `running`, `succeeded`, `failed`).
- [x] `ComparabilityBadge` pour `identical`, `equivalent`, `approximate`, `different`, `unknown`.
- [x] `CaveatList` : liste de réserves lisible (icône d'information, ton neutre) — obligatoire sur toute comparaison.
- [x] `EmptyState` (illustration légère + message + action), `ErrorState` (message + « Réessayer »), `PageHeader`, `Section`.

### Page de démonstration
- [x] Route `/_dev/design` (dev uniquement) montrant tous les composants et états, en clair et en sombre.
- [x] Captures Playwright de la page (desktop et mobile, clair et sombre) dans `.dev/screenshots/` pour revue.

## Tests
- Tests RTL des composants interactifs (clavier, focus, états).
- **axe** sans violation sur `/_dev/design` en clair et en sombre.
- Test de contraste des paires de tokens principales (script).
- Thème : préférence système, bascule, persistance.

## Critères d'acceptation
- La page `/_dev/design` donne un rendu soigné, cohérent et lisible sur desktop et mobile, clair et sombre (validé sur captures).
- Aucune couleur ou taille en dur dans les composants.
- `make check` passe.
