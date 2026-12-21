# GLOSSAIRE i18n — terminologie scientifically actée

> **Statut : PROPOSITION (draft LLM) — relecture par locuteur natif obligatoire**
> avant validation (contenu scientifique sensible, cf. `frontend/docs/F25-i18n-multilingue.md`).
> Les colonnes **EN/FR** reflètent l'état actuel des packs (référence validée) ; les
> colonnes **ES/AR** sont des propositions à confirmer ou corriger en relecture.

Ce glossaire est la **base de cohérence** du workflow de traduction
(extraction → traduction LLM → **relecture humaine** → import). Toute traduction
d'un terme listé ici doit respecter la colonne actée ; un terme absent peut être
traduit librement (puis ajouté ici s'il redevient récurrent).

## Règles transverses (non négociables)

Ces règles priment sur toute traduction (miroir de `AGENTS.md`, règles de contenu
scientifique) :

1. **Fatigue = indicateur indirect** (dérive de la fréquence médiane) — jamais
   présentée comme une mesure physiologique. Traduire « Fatigue indicator » /
   « Indicateur de fatigue » en gardant la notion d'**indicateur indirect**.
2. **Aucune interprétation médicale** : ni diagnostic, ni conseil thérapeutique.
3. **Aucune différence numérique affichée** quand le niveau de comparabilité est
   `different`/`unknown` ou `comparable: false` — présenter les réserves.
4. **Le backend fait autorité** (comparabilité, caveats, calibration, scopes) :
   l'interface affiche, ne recalcule pas.
5. **Placeholders identiques** d'une langue à l'autre (`{{n}}`, `{{version}}`…) ;
   ne jamais traduire un placeholder.
6. **Acronymes conservés** : `EMG`, `IMU`, `MVC`, `API` restent tels quels dans
   les trois langues (usage international en sciences du sport) — à confirmer.

## Conventions par langue

| Langue | Registre | Particularités |
|---|---|---|
| **en** (source) | neutre | langue de référence ; toute chaîne neuve naît ici. |
| **fr** | vouvoiement (« vous », « vos données ») | pluriels `_one`/`_other` ; variable d'interpolation `{{n}}` (pas `count`). |
| **es** | **tutoiement (D7)** : « tú », « tus datos », impératif tú (« Elige », « Revisa ») | pluriels `_one`/`_other`. |
| **ar** | formel moderne | **chiffres latins (D6**, locale `ar-u-nu-latn`) ; pluriels : 6 formes possibles (`_zero/_one/_two/_few/_many/_other`) — `check.mjs` devra accepter ces formes supplémentaires (exception de parité, phase 5). |

## Terminologie scientifique

| Terme (concept) | EN | FR | ES (proposition) | AR (proposition) | Notes |
|---|---|---|---|---|---|
| séance | Session | Séance | Sesión | جلسة | |
| séance d'entraînement | Training session | Séance d'entraînement | Sesión de entrenamiento | جلسة تدريب | |
| séance de calibration | Calibration session | Séance de calibration | Sesión de calibración | جلسة معايرة | |
| séance de test | Test session | Séance de test | Sesión de prueba | جلسة اختبار | |
| athlète | Athlete | Athlète | Atleta | رياضي | |
| coach | Coach | Coach | Entrenador | مدرب | « Coach » conservé en FR/EN. |
| assistant IA (structuré) | AI assistant | Assistant IA | Asistente IA | مساعد ذكي | Refuse les questions médicales. |
| calibration | Calibration | Calibration | Calibración | معايرة | |
| placement (capteurs) | Placement | Placement | Colocación | وضع المستشعرات | Positions + distances déclarées. |
| MVC (% MVC) | % MVC | % MVC | % MVC | ‏% MVC | Acronyme conservé (à confirmer). |
| contraction maximale volontaire | Maximal voluntary contraction | Contraction max. | Contracción máxima voluntaria | أقصى انقباض طوعي | |
| indicateur de fatigue | Fatigue indicator | Indicateur de fatigue | Indicador de fatiga | مؤشر الإجهاد | **Toujours « indicateur indirect »** — jamais une mesure. |
| fréquence médiane | Median frequency | Fréquence médiane | Frecuencia mediana | التردد الوسيط | Base de l'indicateur de fatigue. |
| dérive de fréquence médiane | Median frequency drift | Dérive de fréquence médiane | Deriva de la frecuencia mediana | انحراف التردد الوسيط | Entre 1re et 2e moitié de séance. |
| comparabilité | Comparability | Comparabilité | Comparabilidad | قابلية المقارنة | |
| — équivalente | Equivalent | Équivalente | Equivalente | مكافئة | FR/ES au féminin (s'accorde avec « Comparabilité »/« Comparabilidad »). |
| — approximative | Approximate | Approximative | Aproximada | تقريبية | Idem accord féminin. |
| — différente | Different | Différente | Diferente | مختلفة | Idem. |
| — inconnue | Unknown | Inconnue | Desconocida | غير معروفة | Idem. |
| réserve (caveat) | Caveat | Réserve | Reserva | تحفّظ | FR évite « avertissement » ; garder « réserve ». |
| retraitement | Reprocessing | Retraitement | Retratamiento | إعادة المعالجة | |
| analyse | Analysis | Analyse | Análisis | تحليل | |
| EMG enveloppe | EMG envelope | EMG enveloppe | Envolvente EMG | غلاف EMG | Enveloppe min/max par canal. |
| canal | Channel | Canal | Canal | قناة | |
| équilibre gauche/droite | Left/right balance | Équilibre gauche/droite | Equilibrio izquierda/derecha | توازن يسار/يمين | |
| IMU | IMU | IMU | IMU | IMU | Unité de mesure inertielle (acronyme). |
| muscle | Muscle | Muscle | Músculo | عضلة | |
| mouvement | Movement | Mouvement | Movimiento | حركة | |
| progression | Progression | Progression | Progresión | تقدّم | |

## Pluriels (rappel)

- Formes i18next : `_one`/`_other` minimal (en/fr/es) ; l'arabe peut ajouter
  `_zero/_two/_few/_many`.
- Variable d'interpolation : **`{{n}}`** (jamais `count` comme variable affichée).
- Exemple acté : `sessions.count_one` = `{{n}} session` / `{{n}} séance` /
  `{{n}} sesión` / `{{n}} جلسة` ; `_other` au pluriel correspondant.

## Maintenance

- Ajouter un terme récurrent ici **au moment de la relecture**, pas après.
- En cas de divergence entre apps (web vs mobile) sur un terme scientifique :
  le pack **partagé** (`i18n/locales/`) fait foi ; l'extension concernée s'aligne.
- Toute modification de ce glossaire exige une **relecture humaine** (terme
  scientifique), comme les traductions.
