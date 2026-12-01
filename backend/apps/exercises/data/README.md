# Catalogue d'exercices (data)

## `catalogue_exercisedb.json` — 1 323 exercices

Données **MIT** importées par ``python manage.py import_exercise_catalogue``.

- **Origine des champs repris** : ExerciseDB v1 (AscendAPI), relayé par
  [hasaneyldrm/exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset),
  sous licence **MIT** (© Hasan Emir Yıldırım). Champs conservés : `name`,
  `bodyPart`, `equipment`, `target`, `secondaryMuscles`, `category`,
  `instructions`.
- **Ce qui n'est PAS repris** : les descriptions (écrites par openGym,
  couvertes par son AGPL) — au choix de l'exploitant, elles sont importées par
  la commande `import_catalogue` (voir ci-dessous).

## `import_catalogue` — catalogue openGym (5 632 entrées + 5 632 clips)

Source : ``/home/larguas/gym/catalogue`` (``exercises/<id>.json`` +
``media/clip/<id>.mp4``), par ``python manage.py import_catalogue``.

- Les entrées **« squelette »** (``variantOf`` : simple dessin d'un autre exercice,
  sans texte) sont ignorées — ce ne sont pas des exercices. Ne reste donc que les
  **5 632 entrées complètes**, dont :
  - 1 323 entrées ``textSource: "exercisedb"`` → réutilisent la ligne existante
    (``source_id = "exercisedb:<id>"``), ne sont jamais réécrites ; seule leur
    **animation** rejoint la ligne existante ;
  - 4 309 entrées ``textSource: "opengym"`` → nouvelles lignes
    (``source_id = "catalogue:<id>"``) avec texte complet (nom, description,
    étapes, équipement, zone, catégorie) + **clip animé**.
- Les clips sont copiés dans ``backend/media/exercise-media/clip/`` (gitignoré)
  via le champ ``animation_upload`` ; le fichier n'est re-copié que s'il est
  absent ou de taille différente (relances idempotentes).
- **Libellés de muscle sans équivalent** dans le vocabulaire projectx (ex.
  « hip flexors », « cardiovascular system », « back ») : ignorés et listés à
  l'issue de l'import — rien n'est inventé.

### Licences

- Le **média** (clips) — illustrations de Gym Visual, licencié par openGym
  dans son NOTICE — est utilisé ici **à la demande de l'exploitant**, qui en
  dispose des droits ; l'attribution « Exercise data by RepDB (repdb.co) » ne
  s'applique qu'aux photos RepDB et n'est **pas** dupliquée pour ces clips.
- Le texte non-MIT (descriptions, étapes des 4 309 entrées openGym, et
  l'import des 1 323 entrées MIT avec leurs clips) reflète l'autorisation
  explicite de l'exploitant d'ajouter le texte AGPL. Le mode MIT-seulement reste
  disponible : ``import_catalogue`` n'importe que ce que le catalogue porte,
  mais les lignes ExerciseDB existantes sont préservées à l'identique.
- Pour la redistribution de l'application elle-même, consulter le NOTICE d'openGym
  (AGPL) : l'utilisation des clips dans projectx fait projectx utilisatrice
  des mêmes droits que ceux de l'exploitant.

## Attribution (MIT, ExerciseDB)

> Copyright (c) 2026 Hasan Emir Yıldırım
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of
> this software and associated documentation files (the "Software"), to deal in the
> Software without restriction, including without limitation the rights to use, copy,
> modify, merge, publish, distribute, sublicense, and/or sell copies of the Software.

## Ré-importer / étendre

Les deux commandes sont idempotentes (clés ``source_id`` stables). Les libellés
de muscle sont mappés via ``MUSCLE_CODE_BY_LABEL`` dans la commande correspondante ;
un libellé sans équivalent est ignoré et listé.
