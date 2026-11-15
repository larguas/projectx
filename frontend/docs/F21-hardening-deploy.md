# F21 — Performance, accessibilité, SEO, sécurité et déploiement

## Objectif
Rendre le frontend rapide, accessible, sûr et déployable de façon reproductible.

## Périmètre
Budgets de performance, audit d'accessibilité, prérendu de la vitrine, sécurité du navigateur, supervision d'erreurs, image Docker, déploiement, suites E2E complètes.

## Hors périmètre
Nouvelles fonctionnalités.

## Tâches

### Performance
- [ ] Découpage du code par route, analyse du bundle (budget par page : vitrine légère, application chargée à la demande), chargement différé d'uPlot/Recharts.
- [ ] Images optimisées, polices préchargées, cache long pour les fichiers à empreinte.
- [ ] **Lighthouse CI** avec seuils (vitrine : Performance ≥ 90, Accessibilité ≥ 95, SEO ≥ 95, Bonnes pratiques ≥ 95).
- [ ] Profilage du visualiseur de signaux (F12) sur une longue séance ; consigner les mesures.

### Accessibilité
- [ ] **axe** sur toutes les pages principales dans la CI ; passage clavier complet ; test avec un lecteur d'écran sur les parcours clés ; contrastes AA en clair et sombre ; mouvements réduits.

### SEO de la vitrine
- [ ] **Prérendu** des routes publiques (ex. `vite-react-ssg` ou équivalent) pour des pages indexables ; balises canoniques, `hreflang` fr/en, données structurées, sitemap.

### Sécurité
- [ ] **CSP** stricte (pas de scripts/styles inline non nécessaires, aucun domaine tiers), en-têtes de sécurité (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS côté Nginx), protection contre le clic détourné (`frame-ancestors`).
- [ ] Revue des stockages locaux : aucun jeton d'accès, aucune donnée de santé ; revue du refresh token (voir index : cookie `httpOnly` à envisager).
- [ ] Audit des dépendances (`pnpm audit`) en CI.
- [ ] **Sentry** (frontend) : désactivé sans consentement/DSN, avec nettoyage des jetons, e-mails et données de mesure.

### Déploiement
- [ ] `frontend/Dockerfile` multi-étapes (build puis Nginx), configuration à l'exécution (URL de l'API, nom du produit) sans reconstruire.
- [ ] Configuration Nginx dans `infrastructure/nginx/` : service des fichiers statiques, repli SPA, cache, compression, proxy `/api` et `/ws` vers le backend, en coordination avec la feature 14 du backend.
- [ ] Intégration dans `docker-compose.prod.yml` et workflow GitHub Actions de déploiement ; documentation `documentation/deploy-frontend.md`.

### Suites E2E complètes (Playwright, vrai backend, données de démonstration)
- [ ] Parcours : vitrine → inscription → vérification → connexion → tableau de bord → séance → graphique.
- [ ] Parcours coach : partage reçu → consultation → révocation → accès refusé.
- [ ] Activation du module PC (`/activate`) et révocation.
- [ ] Navigateurs : Chromium, WebKit (Safari), Firefox ; viewport desktop, tablette, mobile.
- [ ] Exécution nocturne optionnelle en CI.

## Tests
- Budgets Lighthouse et axe en CI ; en-têtes de sécurité vérifiés sur l'image construite ; suites E2E vertes sur les trois moteurs.

## Critères d'acceptation
- Une image Docker du frontend se déploie derrière Nginx et sert la vitrine prérendue et l'application.
- Tous les budgets de performance et d'accessibilité sont respectés ; `make check` passe.
