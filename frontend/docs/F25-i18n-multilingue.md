# F25 — i18n multilingue partagée (web + mobile)

## Objectif
Passer de 2 langues (fr, en) à 4 (**en, fr, es, ar**) avec **l'anglais comme
langue source et par défaut**. Le contenu de traduction est **partagé entre web
et mobile** : traduire une fois profite aux deux apps (présent et futur), avec
une cohérence scientifique garantie (fatigue, caveats, comparabilité formulés
identiquement sur les deux plateformes).

Plan complet : `~/.opencode/plan/i18n-multilingue-partage.md` (décisions D1–D11,
phases 0–7). Ce document acte l'architecture retenue et les résolutions de la
migration.

## État initial (audit phase 0)
- **Web** : packs monolithiques `src/i18n/{en,fr}/index.ts` — 2 702 clés chacun,
  parité 100 % ; défaut `fr` ; `fr` fait foi pour le type `Translation`.
- **Mobile** : packs par namespaces `src/i18n/locales/{en,fr}/` (16 domaines) —
  1 677 clés chacun, parité 100 %.
- Chevauchement de **clés** web ↔ mobile : 428 (10,8 % de l'union 3 951) — mais
  chevauchement de **valeurs** ≈ 49 % (en) / 52 % (fr) : une grande partie du
  doublon apparent est un artefact d'organisation des namespaces.
- Go/no-go D11 (< 50 % de clés communes) → **unification partielle** : noyau
  partagé = namespaces au contenu identique ou quasi identique ; le reste reste
  par app.

## Architecture retenue
```text
projectx/
├── i18n/                           # contenu partagé (TS pur, sans build intermédiaire)
│   ├── locales/
│   │   ├── en/  common analytics insights sessions signals  (.ts + index.ts)
│   │   └── fr/  idem
│   ├── languages.ts                # (phase 1) registre en/fr/es/ar : dir, intlLocale
│   ├── types.ts                    # (phase 1) Translation dérivé de en (source)
│   ├── scripts/check.mjs           # (phase 1) parité + placeholders + pluriels
│   ├── GLOSSARY.md                 # (phase 5) termes scientifiques actés
│   └── README.md                   # workflow d'ajout de chaîne / de langue
├── frontend/src/i18n/ext/{en,fr}/  # namespaces propres au web (43)
└── mobile/src/i18n/ext/{en,fr}/    # namespaces propres au mobile (11)
```

- **Pack partagé** (`i18n/locales/`, 459 clés/langue) : `common` unifié
  (web ⊕ mobile, avec `sessionStatus`/`comparability`/`analysisStatus` du web
  fusionnés sous `common.*` — structure imbriquée déjà en place côté mobile),
  `analytics`, `insights`, `sessions`, `signals`. L'audit a montré
  analytics/insights/signals **identiques octet pour octet** entre les deux
  apps, et sessions différente uniquement par la variable de pluriel — le cœur
  scientifique à plus forte valeur de partage.
- **Extensions par app** (`ext/`) : tout le reste, copié tel quel. `auth`,
  `exercises`, `caveats`, `errors` restent par app : les formulations divergent
  réellement d'une app à l'autre (libellés de boutons, états vides) — les
  forcer en canonique dégraderait des textes d'UX ; le noyau partagé se concentre
  sur le contenu scientifique.
- Forme : `{ translation: { … } }` par langue (forme déjà utilisée par les deux
  apps) ; à l'exécution chaque app fusionne `partagé + ext` (namespaces disjoints).
- Le dossier racine `i18n/` préserve la règle AGENTS.md « ne pas modifier
  `shared/` » (dossier frère, à la racine du repo).

## Résolutions canoniques (migration fr/en)
Conflits de valeur sur clés partagées — tous tranchés (le reste était déjà
identique ou disjoint) :

| Clé | Valeur retenue | Justification |
|---|---|---|
| `sessions.count_one/other` | `{{n}} séance(s)` / `{{n}} session(s)` | Convention AGENTS.md : `{{n}}` pour l'affichage, `count` seulement pour la forme plurielle. ⚠️ Le site d'appel web `SessionsPanel.tsx` devra passer `n` en plus de `count` (phase 3) ; le mobile le passait déjà. |
| `comparability.{equivalent,approximate,different,unknown}` (fr) | Équivalente, Approximative, Différente, Inconnue | Accord au féminin : le libellé est « Comparabilité » (nom féminin) et la valeur décrit « la comparaison » (cf. `ComparabilityBadge`). Les formes masculines du mobile étaient discordantes. |
| `analysisStatus.running` | en « Analysis running » / fr « Analyse en cours » | Formes descriptives du web ; le mobile ne les affiche pas encore (clés dormantes). |
| `analysisStatus.succeeded` (fr) | Réussie | Accord avec « analyse », cohérent avec « Analyse en cours » du même groupe. |

## Workflow de traduction (D5)
1. Toute chaîne neuve est ajoutée **d'abord en `en`** (source), dans le pack
   partagé si le contenu est commun aux deux apps, sinon dans l'`ext` de l'app.
2. es/ar : pré-traduction LLM → **relecture humaine par locuteur natif
   obligatoire** (contenu scientifique) → import dans `locales/{es,ar}/`.
3. `scripts/check.mjs` (phase 1) : parité de clés, placeholders `{{…}}`,
   formes plurielles ; branché dans les CI des deux apps.

## Conventions
- Pluriels : `_one`/`_other`, variable d'interpolation **`n`** (jamais `count`)
  pour le pack partagé ; l'`ext` web conserve `{{count}}` hérité de sa source
  en (parité de placeholders imposée par `check.mjs`) — harmonisation
  ultérieure possible.
- Espagnol : tutoiement « tú » (D7). Arabe : chiffres latins via
  `ar-u-nu-latn` (D6) ; graphiques conservés LTR (D9).
- Préférences existantes conservées : localStorage `lang` (web),
  AsyncStorage `emg.language` (mobile).
- Sélecteur : menu déroulant listant les 4 langues, itérant le registre
  `LANGUAGES` (D8) — remplace le bouton cyclique web et le segmented control.
- **Décision UX (2026-12-21, retour utilisateur)** : en app, le choix de la
  langue vit dans **« Préférences »** (espace utilisateur, `PreferencesPanel`)
  — retiré du menu utilisateur (`UserMenu`) pour éviter la liste brute de
  langues dans la card de l'avatar. Les pages publiques gardent
  `LanguageSwitcher` (utilateurs anonymes).

## État d'avancement
- [x] **Phase 0** — audit (constats ci-dessus).
- [x] **Phase 2** — fusion fr/en : migration scriptée et vérifiée (aucune clé
  perdue, aucune valeur altérée hors canoniques actées, aucune clé fantôme) ;
  `tsc`, ESLint, Prettier et les 1 233 tests web passent avec les fichiers
  générés.
- [x] **Phase 1** — `languages.ts` (registre en/fr/es/ar, `en-GB`),
  `types.ts` (`SharedTranslation` dérivé de `en`), `scripts/check.mjs`
  (parité de clés + placeholders + pluriels — verts en/fr : 459 clés partagé,
  2 281 web, 1 220 mobile), wiring web (tsconfig `@i18n/*` + alias Vite).
  Wiring mobile reporté en phase 3 (au moment des imports réels).
- [x] **Phase 3** — bascule des apps : `frontend/src/i18n/{en,fr}/index.ts` et
  `mobile/src/i18n/locales/{en,fr}/index.ts` deviennent des assembleurs
  (`partagé ⊕ ext`) ; anciens fichiers de domaines mobile supprimés (devenus
  redondants) ; sites d'appel web `sessionStatus`/`comparability`/`analysisStatus`
  préfixés `common.*` (7 sites) ; `SessionsPanel.tsx` passe `n` ; wiring mobile
  (tsconfig `@i18n/*` + mapper Jest). Validé : web 1 233 tests, mobile 301
  tests (parité incluse). Seul changement visible assumé : libellés
  comparabilité fr au féminin côté mobile (canonique F25).
- [x] **Phase 4** — EN source + défaut + lazy loading + sélecteur :
  type `Translation` dérivé de `en` (`fr` redevient une traduction typée) ;
  défaut/repli `en` des deux apps, détection validée contre le registre
  (`resolveLanguage`, préférences `lang`/`emg.language` conservées) ; web :
  `en` statique, `fr` en `import()` + `addResourceBundle` (+ re-résolution
  `changeLanguage` car i18next ne recalcule pas `resolvedLanguage` sur
  `added`), `document.documentElement.lang/dir` à chaque changement,
  `initialLanguageReady` attendu par `src/test/setup.ts` ; sélecteurs :
  `LanguageSwitcher` (menu déroulant), `UserMenu` et `PreferencesPanel`
  (registre `LANGUAGES`, noms natifs D8) ; clés `language.*` réduites à
  `select` ; `index.html` `lang="en"`. Validé : web `make check` complet
  (1 233 tests, build : chunk `fr` séparé 131 kB, absent du HTML initial),
  mobile `npm run check` (301 tests). ⚠️ Les sélecteurs affichent déjà
  es/ar (registre) sans contenu — complété en phase 5.
- [x] **Phase 5 (web complétée)** — packs de traduction :
  - pack **partagé** es + ar : brouillons LLM (459 clés chacun), `check.mjs`
    vert (relecture humaine obligatoire avant validation) ;
  - extension **web es** : 43 domaines, 2 279 clés — brouillon LLM **câblé**
    dans le runtime (`LOADERS`). Vérifié : `check.mjs` (parité, placeholders,
    pluriels), Prettier, ESLint, `tsc`, 1 238 tests web (dont basculement
    en↔fr↔es, repli `en` pour `ar`, règle « fatiga medida » interdite),
    vérification visuelle Playwright (login en→es via le sélecteur, tableau de
    bord desktop/mobile × clair/sombre, persistance `lang` au rechargement) ;
  - extension **web ar** : 43 domaines, 2 279 clés + 6 formes plurielles CLDR
    sur 10 racines (`_zero/_one/_two/_few/_many/_other`, accord numéral arabe) —
    brouillon LLM **câblé** dans le runtime. Vérifié : `check.mjs` (en/es/ar/fr),
    Prettier, ESLint, `tsc`, `make check` complet, basculements en↔fr↔es↔ar
    testés, règle « الإجهاد المقاس » interdite (racine « مقاس » licite hors
    fatigue), chiffres latins (D6) ;
  - reste : extensions **mobile** es/ar + câblage mobile, relecture humaine
    terminologique (section ci-dessous).
- [~] **Phase 6 (premier jet)** — RTL : le runtime pose `dir=rtl` (registre) et
  flex/grid se mirrorent automatiquement — vérifié par captures (login +
  tableau de bord, desktop/mobile, ar). Reste le polissage : ~235 classes
  physiques Tailwind (`ml-`, `mr-`, `text-left`, `border-l`…) à migrer en
  logiques (`ms-`, `me-`, `ps-`, `pe-`, `text-start/end`, `border-s/e`) —
  chantier dédié, sans risque en LTR.
- [ ] **Phase 7** — CI + documentation finale (`i18n/README.md`,
  `GLOSSARY.md` consolidé après relecture, AGENTS.md complété).

## Points de relecture terminologique (brouillon es)

Le pack es est un brouillon LLM : relecture humaine native obligatoire (D5),
idéalment itérative avec les tests de l'app. Points à trancher :

- `marketing.pricing.tiers.*.features` : « fatiga indirecta » (miroir de
  « indirect fatigue indicators ») vs « indicador indirecto de fatiga » (plus
  prudent scientifiquement). La carte insights du pack partagé utilise déjà
  « Indicador de fatiga … indicador indirecto ».
- Clé `notifications.seances` : nom de clé inhabituel hérité de la source en ;
  valeur traduite « Sesión ». Renommer la clé (`sessions`) serait plus propre
  mais casse la parité de clés — à arbitrer côté source.
- `workouts` : title « Entrenamientos », eyebrow « Programas » — aligné
  glossaire + pack partagé (« Programa »), à valider en contexte.
- ar : « PC module » → « وحدة الحاسوب » (pack partagé ar) alors que le brief
  réservait l'acronyme `PC` — à trancher ; « Insights » gardé en anglais côté
  web mais « الرؤى » dans le pack partagé ar — aligner sur l'un des deux ;
  « AI Coach » → « المدرب الذكي » (nom de produit à préserver ?) ; plan
  d'abonnement → « باقة » (vs « عرض » proposé par un autre domaine).

## Hors périmètre
Backend non localisé (messages d'erreur API) ; « langue du profil »
(`PROFILE_LOCALES`, e-mails/rapports) indépendante de la langue d'interface ;
autres langues (structure triviale : 1 ligne au registre + 1 dossier de packs).
