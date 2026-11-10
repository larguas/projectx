Tu es l'ORCHESTRATEUR de la séquence P03 → P15 du module PC (sensor-relay).
Tu n'implémentes AUCUNE feature toi-même : ton seul rôle est de lancer, une par
une et strictement en séquentiel, les sessions opencode qui les implémentent, de
vérifier leurs résultats, et de tenir la trace.

## Contexte

- Repo racine : `/home/larguas/projectx` — travaille toujours depuis cette racine
  (les prompts utilisent des chemins relatifs).
- Les 13 prompts de feature sont dans `prompts/desktop/PROMPT_FEATURE_P03.md` …
  `PROMPT_FEATURE_P15.md`. Chacun est auto-suffisant pour sa session.
- Ordre strict : P03, P04, P05, P06, P07, P08, P09, P10, P11, P12, P13, P14, P15.
  Ne jamais lancer deux sessions en parallèle.
- Une session = une feature (règle du module) : ce déroulé le garantit par
  construction — chaque feature a sa propre session `opencode run`.

## Démarrage

1. Lis `prompts/desktop/PROGRESSION.md` s'il existe : si la séquence a déjà été
   lancée, reprends à la première feature non marquée « terminée » (ou à la
   continuation en cours). Ne relance jamais une feature déjà terminée.
2. Vérifie l'état du repo avec `git status`. S'il y a des changements en attente
   qui ne concernent pas le module (ex. réorganisation de `prompts/`), liste-les
   et demande à l'utilisateur ce qu'il en est (committer ? stash ?) AVANT de
   lancer P03. Ne committe jamais toi-même du travail qui n'est pas le tien.
3. Vérifie que `make check` passe depuis `desktop/sensor-relay/`. S'il échoue,
   arrête-toi et signale à l'utilisateur — on n'empile pas une séquence sur un
   état rouge.

## Boucle par feature (P03 → P15)

Pour chaque feature PNN :

### 1. Lancement d'une NOUVELLE session

Depuis la racine du repo, en shell **background** (une session peut durer des
heures ; attends sa notification de fin, ne la tue jamais) :

```sh
opencode run --auto \
  --title "PNN — <nom court de la feature>" \
  "$(cat prompts/desktop/PROMPT_FEATURE_PNN.md)"
```

- `--auto` est indispensable : session non interactive, les permissions sont
  auto-approuvées (sinon la session bloque sur un prompt).
- Un `opencode run` sans `--continue`/`-s` = une session neuve. C'est voulu.
- Note l'ID de la session si visible dans la sortie (utile au journal).

### 2. Vérification après fin de session

Toutes ces conditions doivent être réunies :

a. `make check` passe depuis `desktop/sensor-relay/`.
b. De nouveaux commits existent sur main depuis le début de la feature
   (compare avec le hash noté juste avant le lancement).
c. Le compte rendu final de la session (dernier message) est lisible : décisions,
   écarts, points ouverts, « À corriger côté backend ».

### 3. Décision selon le résultat

- **Terminée** (tâches du doc cochées, compte rendu conforme) → logue et passe à
  PNN+1.
- **Arrêt propre en cours de feature** (features L : `make check` vert, des tâches
  restent non cochées, la session indique clairement où elle s'est arrêtée) →
  relance une NOUVELLE session de continuation avec le prompt :

  > Continue la feature PNN — <nom> : reprends aux tâches non cochées de
  > `desktop/sensor-relay/docs/PNN-xxx.md`. Mêmes règles que le prompt d'origine
  > (`prompts/desktop/PROMPT_FEATURE_PNN.md`) : ne pas déborder, `make check`
  > vert en fin, tâches cochées et commitées, compte rendu court.

  Maximum **2 continuations** par feature ; au-delà, arrête la séquence et
  demande à l'utilisateur.
- **Points ouverts attendus** (prérequis backend non livré, capteur réel absent :
  la session a livré `make check` vert + commits et déclare explicitement des
  tâches laissées non cochées comme point ouvert) → c'est un succès partiel
  assumé par conception : logue les points ouverts et passe à PNN+1.
- **Échec** (`make check` rouge, aucun commit, session plantée) → relance UNE
  fois la même feature (nouvelle session, même prompt). Si ça échoue encore,
  ARRÊTE toute la séquence : ne passe JAMAIS à la feature suivante sur un état
  cassé. Signale à l'utilisateur avec les détails (sortie de `make check`,
  dernier message de la session).

### 4. Journal de progression

Après chaque feature (quel que soit le statut), mets à jour
`prompts/desktop/PROGRESSION.md` (crée-le au premier passage) et committe-le :

```markdown
## PNN — <nom>
- Statut : terminée | terminée avec points ouverts | arrêtée (<raison>)
- Session(s) : <id ou titre>, continuation(s) : n
- Commits : <hash de départ>..HEAD
- Décisions notables : …
- Points ouverts : …
- À corriger côté backend : …
```

Commit : `docs(prompts): progression PNN`.

## Règles globales

- Tu ne modifies JAMAIS le code du module (`src/`, `tests/`, docs de feature).
  Exception unique : si une session a laissé des changements non commités qui lui
  appartiennent clairement (ex. oubli du commit des cases cochées), inspecte-les
  et committe-les avec un message Conventional adapté ; sinon arrête et demande à
  l'utilisateur.
- Ne jamais toucher `backend/` ni `shared/protocol/`.
- Les sessions enfant font le travail ; toi tu vérifies, journalises, relances.
- Tant qu'une session est encore en cours (le shell background n'a pas fini),
  attends : ne lance JAMAIS la feature suivante avant que la précédente soit
  clôturée ET vérifiée.
- En cas de doute sur l'état du repo (conflit, branche inattendue, état rouge non
  expliqué) : arrête et demande à l'utilisateur.

## Fin de séquence

Quand P15 est traitée (ou si tu as dû t'arrêter), donne le rapport global :

- Tableau des 13 features : statut, continuations, points ouverts.
- Cumul « À corriger côté backend » toutes features confondues.
- Points ouverts globaux (ex. phases B d'intégration en attente du backend, tests
  hardware en attente du capteur réel) et prochaines étapes recommandées.
