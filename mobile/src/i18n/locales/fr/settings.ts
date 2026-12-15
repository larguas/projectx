/** Hub « Réglages » : regroupement des fonctionnalités secondaires. */
export const settings = {
  title: 'Réglages',
  subtitle: 'Capteurs, bibliothèque et autres réglages',
  library: 'Bibliothèque',
  tracking: 'Suivi',
  sectionAccount: 'Compte',
  sectionPrivacy: 'Confidentialité',
  sectionCoach: 'Coach',
  other: 'Autres',

  /** Écran « Capteurs ». */
  devices: {
    subtitle: 'Capteurs Bluetooth appariés à votre compte.',
    empty: 'Aucun capteur',
    emptyMessage:
      'Les capteurs se connectent automatiquement depuis l’onglet Direct lors de la première acquisition.',
    lastSeen: 'Vu le',
    statusActive: 'Actif',
    statusRetired: 'Retiré',
    deleteConfirm: {
      title: 'Retirer le capteur',
      message: 'Retirer « {{name}} » ? Il ne pourra plus être utilisé.',
    },
  },

  /** Écran « Exercices ». */
  exercises: {
    subtitle: 'Bibliothèque d’exercices : globaux et personnels.',
    empty: 'Aucun exercice',
    emptyMessage: 'Créez votre premier exercice ou importez la bibliothèque globale.',
    global: 'Global',
    create: 'Nouvel exercice',
    name: 'Nom',
    nameRequired: 'Le nom est requis.',
    movementType: 'Type de mouvement',
    movementTypes: {
      compound: 'Composé',
      isolation: 'Isolation',
      isometric: 'Isométrique',
    },
    archiveConfirm: {
      title: 'Archiver l’exercice',
      message: 'Archiver « {{name}} » ? Il disparaîtra de la liste mais reste conservé.',
    },
  },

  /** Écran « Entraînements ». */
  workouts: {
    subtitle: 'Modèles d’entraînement réutilisables.',
    empty: 'Aucun entraînement',
    emptyMessage: 'Créez un entraînement pour regrouper vos exercices avec des cibles.',
    create: 'Nouvel entraînement',
    name: 'Nom',
    notes: 'Notes',
    nameRequired: 'Le nom est requis.',
    exerciseCount_one: '{{n}} exercice',
    exerciseCount_other: '{{n}} exercices',
    visibleCount_one: '{{n}} programme visible',
    visibleCount_other: '{{n}} programmes visibles',
    deleteConfirm: {
      title: 'Supprimer l’entraînement',
      message: 'Supprimer « {{name}} » ? Cette action est définitive.',
    },

    /** Écran détail (lecture seule — voir `app/workout/[id]`). */
    detail: {
      subtitle: '{{athlete}} · {{n}} exercice(s) · mis à jour le {{date}}',
      exercisesLabel: 'Exercices du plan',
      empty: 'Aucun exercice dans ce plan — ajoutez-en un depuis le constructeur.',
      notesLabel: 'Notes',
      setsOnly: '{{sets}} séries',
      setsReps: '{{sets}} séries × {{reps}} reps',
      setsSeconds: '{{sets}} séries × {{seconds}} s',
      setLabel: 'Série {{n}}',
      reps: '{{reps}} reps',
      // Cible PAR tour d'une ligne circuit (séries/repos portés par le circuit).
      secondsValue: '{{seconds}} s',
      maxReps: 'Max',
      weightKg: '{{weight}} kg',
      bodyweight: 'poids du corps',
      rest: 'repos {{seconds}} s',
      restDefault: 'repos 90 s (défaut)',
    },

    /** Circuits openGym : résumé lisible partagé (badge + détail). */
    circuit: {
      mode: {
        circuit: 'Circuit',
        emom: 'EMOM',
        amrap: 'AMRAP',
      },
      rounds_one: '{{n}} tour',
      rounds_other: '{{n}} tours',
      betweenStations: '{{seconds}} s entre exercices',
      chained: 'enchaînement',
      betweenRounds: '{{seconds}} s entre tours',
      secondsValue: '{{seconds}} s',
      minutes_one: '{{n}} min',
      minutes_other: '{{n}} min',
    },

    /** Feuille d'édition (nom + notes ; rattachement sportif non portés). */
    edit: {
      title: 'Modifier l’entraînement',
      description: 'Nom et notes du plan.',
    },
    /** Actions de l'écran détail. */
    editAction: 'Modifier',
    exercisesAction: 'Modifier les exercices',
    deleteAction: 'Supprimer',
    noAthlete: 'Sans sportif',
    nameInvalid: 'Le nom doit contenir 200 caractères maximum.',

    /** Constructeur de lignes (voir `workoutBuilder.ts` + `app/workout/[id]/builder.tsx`). */
    builder: {
      title: 'Constructeur d’entraînement',
      addExercise: 'Ajouter un exercice',
      alreadyAdded: 'déjà ajouté',
      emptyLines: 'Aucun exercice dans ce plan — ajoutez-en un avec « Ajouter un exercice ».',
      linesListLabel: 'Exercices du plan',
      moveUp: 'Monter',
      moveDown: 'Descendre',
      removeLine: 'Retirer du plan',
      targetSets: 'Séries',
      modeLabel: 'Cible',
      modeReps: 'Répétitions',
      modeTime: 'Temps',
      targetReps: 'Reps',
      targetSeconds: 'Durée (s)',
      targetWeight: 'Poids (kg)',
      restSeconds: 'Repos (s)',
      restDefault: '90 s par défaut',
      inCircuitBadge: 'Circuit',
      unsaved: 'Modifications non enregistrées',
      save: 'Enregistrer',
      invalidSets: 'Chaque ligne doit prévoir entre 1 et 10 séries.',
      invalidReps:
        'Les répétitions d’une ligne doivent être comprises entre 1 et 100 — ou laissées vides (séries seules).',
      invalidSeconds:
        'La durée d’une ligne doit être comprise entre 5 et 3600 secondes — ou laissée vide.',
      invalidBoth: 'Une ligne ne peut pas prescrire à la fois des répétitions et une durée.',
      invalidWeight:
        'Le poids d’une ligne doit être compris entre 0 et 9 999,99 kg — ou laissé vide.',
      invalidRest:
        'Le repos d’une ligne doit être compris entre 0 et 3 600 secondes — ou laissé vide.',
      // Pyramide openGym (« pyramid sets ») : cibles par série (mode reps
      // uniquement) — presets + cellules (entier 1–100 ou « max »).
      pyramid: 'Pyramide',
      pyramidHint: 'Case vide = valeur uniforme de la ligne',
      pyramidSetN: 'Série {{n}}',
      pyramidRepsHeader: 'Reps',
      pyramidWeightHeader: 'Poids (kg)',
      pyramidRestHeader: 'Repos (s)',
      pyramidPresets: 'Presets',
      maxTarget: 'Max',
      invalidPyramid:
        'Chaque série de la pyramide doit prévoir entre 1 et 100 répétitions — ou « Max ».',
      invalidPyramidWeight:
        'Le poids d’une série doit être compris entre 0 et 9 999,99 kg — ou laissé vide.',
      invalidPyramidRest:
        'Le repos d’une série doit être compris entre 0 et 3 600 secondes — ou laissé vide.',
      circuit: {
        invalidGroup:
          'Un circuit doit regrouper au moins 2 exercices consécutifs — réordonnez les lignes ou retirez le circuit.',
        create: 'Créer un circuit',
        needTwoLines: 'Ajoutez au moins 2 exercices pour créer un circuit.',
        membersTitle: 'Exercices inclus',
        membersHint:
          'Tous les exercices du plan sont cochés par défaut — décochez ceux à exclure du circuit.',
        nonContiguous: 'Les exercices cochés doivent être consécutifs dans le plan (au moins 2).',
        editConfig: 'Modifier la configuration du circuit',
        ungroup: 'Retirer du circuit',
        dialogCreateTitle: 'Créer un circuit',
        dialogCreateDescription:
          'Les exercices sélectionnés s’enchaînent tour après tour : chaque tour parcourt tous les exercices du circuit, dans l’ordre du plan. Le nombre de passages est porté par les tours ; la pause se règle entre les tours (pas de pause entre les exercices — un circuit s’enchaîne).',
        dialogEditTitle: 'Modifier le circuit',
        dialogEditDescription: 'La configuration s’applique à tous les exercices du circuit.',
        modeLabel: 'Mode',
        modes: {
          circuit: 'Circuit',
          emom: 'EMOM',
          amrap: 'AMRAP',
        },
        rounds: 'Tours',
        betweenRounds: 'Repos entre tours (s)',
        every: 'Marque de temps (s)',
        count: 'Minutes totales',
        cap: 'Temps imparti (s)',
        confirmCreate: 'Créer le circuit',
        invalidRounds: 'Le nombre de tours doit être un entier entre 1 et 50.',
        invalidRest:
          'Le repos entre tours doit être un entier entre 0 et 600 secondes — ou laissé vide.',
        invalidEvery: 'La marque de temps doit être un entier entre 10 et 600 secondes.',
        invalidCount: 'La durée totale doit être un entier entre 1 et 99 minutes.',
        invalidCap: 'Le temps imparti doit être un entier entre 60 et 3 600 secondes.',
      },
    },

    /** Picker d'exercices du constructeur (recherche serveur ; facettes reportées). */
    picker: {
      title: 'Ajouter un exercice',
      description:
        'Recherchez dans la bibliothèque puis sélectionnez un exercice : il est ajouté à la fin du plan.',
      searchPlaceholder: 'Nom de l’exercice…',
      resultsCount_one: '{{n}} exercice',
      resultsCount_other: '{{n}} exercices',
      empty: 'Aucun exercice ne correspond à cette recherche.',
      loadMore: 'Charger plus',
    },
  },

  /** Écran « Placements capteurs ». */
  setups: {
    subtitle: 'Placements capteurs versionnés et canaux déclarés.',
    empty: 'Aucun placement',
    emptyMessage: 'Créez un premier placement pour déclarer vos canaux capteurs.',
    current: 'Actuel',
    frozen: 'Figé',
    levelSimple: 'Simple',
    levelDetailed: 'Détaillé',
    usedAt: 'Utilisé le',
    noChannels: 'Aucun canal déclaré.',
    channelCount_one: '{{n}} canal',
    channelCount_other: '{{n}} canaux',
    selectAthleteTitle: 'Aucun athlète sélectionné',
    selectAthleteMessage:
      'Choisissez un athlète dans la barre supérieure pour afficher ses placements.',
    sideLeft: 'Gauche',
    sideRight: 'Droite',
    sideNa: 'N/A',
    levelSimpleHint: 'Muscle et côté uniquement — suffisant pour la plupart des séances.',
    levelDetailedHint:
      'Position, distance inter-électrodes et préparation cutanée : recommandé quand la comparabilité doit être fine.',

    /** Feuille de création (voir `SetupCreateSheet`). */
    createTitle: 'Nouveau placement',
    createDescription:
      'Déclarez le placement une fois : il sera réutilisé par les séances, sans avoir à reposer les électrodes « à l’aveugle ».',
    submit: 'Créer le placement',

    /** Feuille d'édition (nom + notes — voir `SetupEditSheet`). */
    edit: 'Modifier',
    editTitle: 'Modifier le placement',
    editDescription:
      'Seuls le nom et les notes sont modifiables ici ; les canaux se changent via « Canaux ».',
    save: 'Enregistrer',

    /** Feuille de canaux (remplacement complet — voir `SetupChannelsSheet`). */
    channelsAction: 'Canaux',
    channelsTitle: 'Canaux du placement',
    channelsDescription:
      'La liste complète est envoyée : les canaux existants sont remplacés. Le niveau de détail est recalculé automatiquement.',
    channelsSave: 'Enregistrer les canaux',

    /** Feuille « nouvelle version » (voir `SetupNewVersionSheet`). */
    newVersionAction: 'Nouvelle version',
    newVersionTitle: 'Nouvelle version du placement',
    newVersionDescription:
      'Une copie complète des canaux est créée (version suivante), modifiable jusqu’à sa première utilisation par une séance.',
    newVersionUnchanged: 'Le placement physique n’a pas changé',
    newVersionUnchangedHint:
      'À cocher si seul un détail non physique change (nom, notes) : les calibrations de la version précédente sont alors rattachées à la nouvelle version. Une MVC ne reste valable que pour le même placement.',
    newVersionCreate: 'Créer la version',

    /** Feuille de suppression (confirmation — voir `SetupDeleteSheet`). */
    deleteAction: 'Supprimer',
    deleteTitle: 'Supprimer le placement',
    deleteDescription:
      '« {{name}} » (version {{version}}) et ses canaux seront définitivement supprimés. Cette action est irréversible.',

    /** Onglets de l'écran « Placements » (miroir des onglets frontend). */
    tab: {
      placements: 'Placements',
      compare: 'Comparer',
      calibrations: 'Calibrations',
    },

    /** Comparaison de deux placements (niveau + raisons = backend, jamais recalculés). */
    compareHint:
      'Comparez deux placements : le niveau de comparabilité et ses raisons sont fournis par le backend.',
    compareSetupA: 'Premier placement',
    compareSetupB: 'Deuxième placement',
    compareSelectBoth: 'Sélectionnez les deux placements pour lancer la comparaison.',
    compareResultLabel: 'Niveau de comparabilité',
    compareReasonsTitle: 'Raisons',

    /** Types de calibration (valeurs backend). */
    calibrationTypes: {
      mvc: 'MVC',
      rest_baseline: 'Baseline au repos',
    },

    /** Section calibrations (consultation + invalidation — voir `CalibrationsSection`). */
    calibrations: {
      explainer:
        'Une calibration (MVC, baseline au repos) n’est valable que pour un placement précis. Elle est réalisée par le module PC ; ici vous pouvez la consulter et l’invalider.',
      filterSetup: 'Placement',
      filterType: 'Type',
      filterApplicable: 'État',
      filterAll: 'Tous',
      applicable: 'Applicable',
      notApplicable: 'Non applicable',
      expired: 'Expirée',
      invalidationLabel: 'Invalidée',
      invalidationReason: 'Motif : {{reason}}',
      emptyTitle: 'Aucune calibration',
      emptyMessage:
        'Les calibrations réalisées par le module PC apparaîtront ici, associées à leur placement et à leur canal.',
      validFrom: 'Valide depuis',
      validUntil: 'Valide jusqu’à',
      invalidate: 'Invalider',
      invalidateTitle: 'Invalider la calibration',
      invalidateDescription:
        'Cette action est irréversible : la calibration ne sera plus applicable aux séances. Un motif est demandé et conservé pour l’audit.',
      invalidateReasonLabel: 'Motif de l’invalidation',
      invalidateReasonPlaceholder:
        'Ex. : électrodes déplacées, peau insuffisamment préparée…',
      forbidden:
        'Vous n’avez pas les droits d’écriture sur ce sportif pour invalider une calibration.',
    },

    /** Formulaires d'écriture (création / édition / canaux). */
    form: {
      nameLabel: 'Nom du placement',
      namePlaceholder: 'Ex. : Biceps — position haute',
      levelLabel: 'Niveau de détail',
      channelsLabel: 'Canaux (un par électrode)',
      notesLabel: 'Notes (optionnelles)',
      notesPlaceholder: 'Consignes de pose, remarques…',
      channelLabel: 'Canal {{n}}',
      addChannel: 'Ajouter un canal',
      removeChannel: 'Retirer',
      deviceLabel: 'Capteur',
      deviceNone: 'Sans capteur précis',
      channelIdLabel: 'Numéro de canal',
      muscleLabel: 'Muscle',
      sideLabel: 'Côté',
      positionNoteLabel: 'Note de position',
      positionNotePlaceholder: 'Ex. : point le plus saillant du ventre du muscle',
      distanceLabel: 'Distance inter-électrodes (mm)',
      skinPrepLabel: 'Préparation cutanée faite',
    },

    /** Codes d'erreurs stables des écritures (voir `setupErrors.ts`). */
    errors: {
      nameRequired: 'Le nom du placement est requis.',
      nameInvalid: 'Le nom doit contenir 200 caractères maximum.',
      nameTaken: 'Un placement porte déjà ce nom pour ce sportif (même version).',
      validation: 'Vérifiez les champs du formulaire : certains sont invalides.',
      forbidden: 'Vous n’avez pas les droits pour effectuer cette action sur ce placement.',
      frozen:
        'Ce placement est utilisé par une séance et est figé : créez une nouvelle version pour le modifier.',
      deleteFrozen: 'Ce placement est utilisé par une séance : il ne peut pas être supprimé.',
      deleteNewerVersion:
        'Ce placement a des versions plus récentes : supprimez d’abord celles-ci.',
      deleteCalibrations: 'Ce placement porte des calibrations : il ne peut pas être supprimé.',
      channelMuscleRequired: 'Chaque canal doit référencer un muscle.',
      channelIdInvalid: 'Le numéro de canal doit être un entier positif.',
      channelDuplicate:
        'Doublon : ce capteur et ce numéro de canal sont déjà utilisés par un autre canal.',
      distanceInvalid: 'La distance inter-électrodes doit être un nombre positif (mm).',
    },

    /** Écran de détail d'un placement (`app/setup/[id].tsx`). */
    detail: {
      version: 'Version {{version}}',
      createdOn: 'Créé le {{date}}',
      frozenBanner:
        'Ce placement est utilisé par une séance : il est figé. Toute modification crée une nouvelle version.',
      channelsHeading: 'Canaux',
      channelNumber: 'Canal {{number}}',
      noDevice: 'Sans capteur précis',
      positionNote: 'Note de position',
      distance: 'Distance inter-électrodes',
      distanceValue: '{{value}} mm',
      skinPrep: 'Préparation cutanée faite',
      photoLabel: 'Photo de placement — {{muscle}}',
      lineageTitle: 'Historique des versions',
      currentVersion: 'Courante',
      noLineage: 'Première version : aucune version antérieure.',
      guidesTitle: 'Guides de placement',
      guide: {
        title: 'Guide de placement',
        none: 'Aucun guide pour ce muscle.',
        reference: 'Réf. : {{reference}}',
        imageLabel: 'Illustration du guide — {{muscle}}',
      },
    },
  },

  /** Écran « Poids de corps » (F22). */
  bodyWeight: {
    subtitle: 'Suivi des pesées et objectif de poids.',
    add: 'Ajouter une pesée',

    /** Synthèse (valeurs serveur — rien n'est recalculé côté client). */
    summaryCurrent: 'Poids actuel',
    summaryTarget: 'Objectif',
    summaryTrend: 'Tendance',
    lastLogged: 'Dernière pesée : {{date}}',
    noEntry: 'Aucune pesée enregistrée',
    goalNoTarget: 'Aucun objectif défini',
    goalReached: 'Objectif atteint',
    toLose: '{{kg}} kg à perdre',
    toGain: '{{kg}} kg à prendre',
    trendPerWeek: 'par semaine',
    trendPercentPerWeek: '{{percent}} par semaine',
    trendNeedMore: 'Au moins deux pesées nécessaires',
    trendBasedOn_one: 'Sur {{n}} pesée',
    trendBasedOn_other: 'Sur {{n}} pesées',

    /** Check-in — état fourni par le backend (`progress.check_in`). */
    checkInTitle: 'C’est l’heure de se peser',
    checkInDue: 'Votre pesée est due selon votre fréquence de pesée.',
    checkInOverdue_one: 'Pesée due depuis {{n}} jour.',
    checkInOverdue_other: 'Pesée due depuis {{n}} jours.',
    checkInAction: 'Enregistrer ma pesée',

    /** Courbe de progression (points serveur + ligne d'objectif). */
    chartTitle: 'Progression du poids',
    chartDescription:
      'Chaque pesée enregistrée ; l’objectif est tracé en pointillé. Indicateur indicatif, sans interprétation médicale.',
    chartEmpty: 'Aucune pesée pour le moment.',

    /** Plan de suivi (GET/PUT `body-weight/plan/`). */
    plan: {
      title: 'Plan de suivi',
      description:
        'Objectif visé, fréquence de pesée et invitations à peser. Le suivi reste personnel.',
      targetLabel: 'Objectif de poids',
      targetPlaceholder: 'Sans objectif',
      frequencyLabel: 'Fréquence de pesée',
      frequencies: {
        daily: 'Quotidien',
        weekly: 'Hebdomadaire',
        biweekly: 'Bimensuelle',
        monthly: 'Mensuelle',
        custom: 'Personnalisée',
      },
      intervalLabel: 'Intervalle entre deux pesées',
      intervalUnit: 'jours',
      remindersLabel: 'Invitations à peser',
      remindersOn: 'Activées',
      remindersOff: 'Désactivées',
      summaryTarget: 'Objectif {{kg}} kg',
      summaryNoTarget: 'Sans objectif',
      summaryFrequency: '{{frequency}} (tous les {{days}} jours)',
      summaryRemindersOff: ' · invitations désactivées',
      configure: 'Configurer',
      save: 'Enregistrer le plan',
      errors: {
        targetInvalid: 'Indiquez un poids valide.',
        targetTooLow: 'L’objectif doit être d’au moins {{min}} kg.',
        targetTooHigh: 'L’objectif doit rester sous {{max}} kg.',
        intervalRequired: 'Indiquez l’intervalle pour une fréquence personnalisée.',
        intervalInt: 'L’intervalle doit être un nombre de jours entier.',
        intervalTooLow: 'L’intervalle minimal est de {{min}} jours.',
        intervalTooHigh: 'L’intervalle maximal est de {{max}} jours.',
        validation: 'Le plan comporte des valeurs invalides.',
        save: 'Échec de l’enregistrement du plan. Réessayez.',
      },
    },

    /** Formulaire de pesée (création / modification). */
    form: {
      createTitle: 'Enregistrer une pesée',
      editTitle: 'Modifier la pesée',
      description: 'Une pesée par jour ; les dates futures ne sont pas acceptées.',
      dateLabel: 'Date de la pesée',
      datePlaceholder: 'AAAA-MM-JJ',
      dateRequired: 'Indiquez la date de la pesée.',
      dateInvalid: 'Date invalide (format attendu : AAAA-MM-JJ).',
      dateFuture: 'La date de pesée ne peut pas être dans le futur.',
      weight: 'Poids (kg)',
      weightRequired: 'Indiquez votre poids.',
      weightTooLow: 'Le poids doit être d’au moins {{min}} kg.',
      weightTooHigh: 'Le poids doit rester sous {{max}} kg.',
      notes: 'Notes (facultatif)',
      notesPlaceholder: 'Contexte, conditions de mesure…',
      notesTooLong: 'Les notes ne peuvent pas dépasser {{max}} caractères.',
      saveChanges: 'Enregistrer les modifications',
    },

    /** Historique. */
    history: 'Historique des pesées',
    empty: 'Aucune pesée',
    emptyMessage: 'Enregistrez votre première pesée pour suivre votre progression.',
    deleteConfirm: {
      title: 'Supprimer la pesée',
      message: 'Supprimer la pesée du {{date}} ?',
    },
    errors: {
      entryExists:
        'Une pesée existe déjà pour cette date — modifiez-la depuis l’historique.',
      validation: 'Les données saisies sont invalides.',
      save: 'Échec de l’enregistrement de la pesée. Réessayez.',
    },
  },

  /** Écran « Mensurations ». */
  /** Écran « Mensurations » (F24). */
  measurements: {
    subtitle: 'Tour de corps par point de mesure.',
    add: 'Nouvelle séance',
    history: 'Historique',
    tracking: 'Suivi',
    empty: 'Aucune mensuration',
    emptyMessage: 'Enregistrez vos premiers tours de corps pour suivre l’évolution.',
    noTracking: 'Aucune donnée de suivi',
    noTrackingMessage: 'Le suivi apparaît après au moins deux séances de mensuration.',
    sessions_one: '{{n}} séance',
    sessions_other: '{{n}} séances',
    loadMore: 'Charger plus',

    /** Carte « Dernières mensurations » (corps en lecture seule, F24). */
    latest: {
      title: 'Dernières mensurations',
      description: 'Les derniers tours de mètre enregistrés, par point et par côté.',
    },

    /** Sélecteur de côté des points bilatéraux (miroir du frontend). */
    sides: {
      both: 'Les deux côtés',
      left: 'Côté gauche',
      right: 'Côté droit',
    },
    sideLeft: 'Gauche',
    sideRight: 'Droite',
    canvas: {
      viewLabel: 'Vue',
      genderLabel: 'Silhouette',
      front: 'Face',
      back: 'Dos',
      male: 'Homme',
      female: 'Femme',
      hint: 'Touchez un point du corps pour saisir la mesure.',
    },

    /** Formulaire de séance (création / modification). */
    form: {
      createTitle: 'Nouvelles mensurations',
      editTitle: 'Modifier les mensurations',
      description: 'Une saisie par jour ; les dates futures ne sont pas acceptées.',
      dateLabel: 'Date des mensurations',
      datePlaceholder: 'AAAA-MM-JJ',
      dateRequired: 'Indiquez la date des mensurations.',
      dateInvalid: 'Date invalide (format attendu : AAAA-MM-JJ).',
      dateFuture: 'La date des mensurations ne peut pas être dans le futur.',
      notes: 'Notes (facultatif)',
      notesPlaceholder: 'Contexte, conditions de mesure…',
      notesTooLong: 'Les notes ne peuvent pas dépasser {{max}} caractères.',
      atLeastOne: 'Saisissez au moins une mensuration.',
      valueInvalid: 'Valeur invalide.',
      saveChanges: 'Enregistrer les modifications',
    },

    /** Détail d'une série de suivi (une courbe par point ET par côté). */
    series: {
      chartTitle: 'Progression — {{site}}',
      latestLabel: 'Dernière valeur',
      lastMeasured: 'Dernière saisie : {{date}}',
      deltaLabel: 'vs séance précédente',
      close: 'Fermer',
    },

    deleteConfirm: {
      title: 'Supprimer la séance',
      message: 'Supprimer la séance du {{date}} ?',
    },
    errors: {
      entryExists:
        'Des mensurations existent déjà pour cette date — modifiez-les depuis l’historique.',
      save: 'Échec de l’enregistrement des mensurations. Réessayez.',
    },
  },

  /** Écran « Comparaisons » (F14). */
  comparisons: {
    description:
      'Comparez des séances, suivez votre progression et examinez l’équilibre gauche/droite.',
    tabs: {
      compare: 'Comparer',
      progress: 'Progression',
      balance: 'Équilibre',
    },
    metrics: {
      rms: 'RMS',
      mav: 'MAV',
      iemg: 'iEMG',
      peak: 'Peak',
      mean_freq: 'Fréq. moyenne',
      median_freq: 'Fréq. médiane',
      zero_crossing_rate: 'Passage à zéro',
      waveform_length: 'Longueur d’onde',
    },
    levels: {
      identical: 'Identique',
      equivalent: 'Équivalent',
      approximate: 'Approximatif',
      different: 'Différent',
      unknown: 'Inconnu',
    },
    compare: {
      sessionA: 'Séance A',
      sessionB: 'Séance B',
      pickSession: 'Choisir une séance…',
      sessionFallback: 'Séance',
      sameExerciseHint:
        'Conseillé : deux séances du même exercice pour une comparaison pertinente.',
      reasonsTitle: 'Pourquoi ce niveau',
      deviceMatch: 'Même modèle d’appareil',
      deviceMismatch: 'Modèles d’appareils différents',
      calibrationCount_one: '{{n}} calibration applicable',
      calibrationCount_other: '{{n}} calibrations applicables',
      calibrationNone: 'Aucune calibration applicable',
      indicatorsTitle: 'Indicateurs côte à côte',
      activityNote:
        'Activité mesurée dans ces conditions — pas une mesure de force ni de performance.',
      channelColumn: 'Canal',
      channelFallback: 'Canal {{channel}}',
      diffColumn: 'Écart (B − A)',
      notComparableTitle: 'Comparaison non fiable',
      notComparableMessage:
        'Les conditions de mesure des deux séances ne permettent pas d’afficher un écart chiffré : seules l’explication et les réserves sont présentées.',
      makeComparableMessage:
        'Pour rendre ces séances comparables : mêmes placements détaillés (muscles, côtés, distances), même modèle d’appareil et calibrations applicables des deux côtés.',
      noRunTitle: 'Aucune analyse disponible',
      noRunMessage:
        'L’une des séances n’a pas de run d’analyse réussi : les indicateurs côte à côte ne peuvent pas être affichés.',
      sameSessionWarning: 'Choisissez deux séances différentes pour les comparer.',
      noSessionsTitle: 'Aucune séance terminée',
      noSessionsMessage: 'Terminez au moins deux séances pour pouvoir les comparer ici.',
    },
    caveats: {
      title: 'Réserves de lecture',
      unknown: 'Réserve signalée par le serveur ({{code}}).',
      codes: {
        setup_not_declared_a: 'Séance A : placement non déclaré.',
        setup_not_declared_b: 'Séance B : placement non déclaré.',
        no_applicable_calibration_a:
          'Séance A : aucune calibration applicable (valeurs non exprimées en % MVC).',
        no_applicable_calibration_b:
          'Séance B : aucune calibration applicable (valeurs non exprimées en % MVC).',
        device_model_mismatch: 'Modèles d’appareil différents entre les deux séances.',
      },
    },
    progress: {
      emptyTitle: 'Pas assez de données',
      emptyMessage:
        'Aucune séance analysée sur cette période pour cet indicateur : élargissez la période ou changez d’indicateur.',
      artifact: 'Artefact',
    },
    balance: {
      title: 'Équilibre gauche / droite',
      conditionsTitle: 'Conditions de mesure',
      conditions: {
        setupDeclared: 'Placement déclaré',
        setupDetailed: 'Placement détaillé',
        mvcCalibration: 'Calibration MVC applicable (2 côtés)',
        sidesCovered: 'Côtés mesurés : G et D',
      },
      conditionOk: 'Réuni',
      conditionMissing: 'Manquant',
      notComparableTitle: 'Pas de conclusion possible',
      notComparableMessage:
        'Sans placement détaillé et calibration MVC applicables pour les deux côtés, l’écart gauche/droite n’est pas concluant : seules les réserves sont présentées.',
      left: 'Gauche',
      right: 'Droite',
      asymmetry: 'Écart G/D',
    },
  },

  /** Écran « Rapports » + génération depuis le détail de séance (F17). */
  reports: {
    title: 'Rapports',
    subtitle: 'Rapports de séance générés (JSON, CSV, PDF).',
    empty: 'Aucun rapport',
    emptyMessage:
      'Générez un rapport depuis le détail d’une séance terminée et analysée.',
    download: 'Télécharger',
    downloadFailed: 'Téléchargement impossible. Réessayez.',
    failedMessage: 'La génération a échoué.',
    generating: 'Génération…',
    generateError: 'Génération impossible. Réessayez.',
    noAnalysis:
      'Aucune analyse disponible pour cette séance : lancez l’analyse avant de générer un rapport.',
    status: {
      pending: 'En attente',
      processing: 'En cours',
      completed: 'Terminé',
      failed: 'Échoué',
    },
    format: {
      json: 'JSON',
      csv: 'CSV',
      pdf: 'PDF',
    },
  },

  /** Écran « Notifications » (F18). */
  notifications: {
    unreadSummary_one: '{{n}} notification non lue',
    unreadSummary_other: '{{n}} notifications non lues',
    allRead: 'Tout est lu.',
    markAllRead: 'Tout marquer lu',
    empty: 'Aucune notification',
    emptyMessage: 'Les analyses, partages et rappels de pesée apparaîtront ici.',
  },

  /** Écran « Sécurité » : changement de mot de passe. */
  security: {
    oldPassword: 'Mot de passe actuel',
    newPassword: 'Nouveau mot de passe',
    confirmPassword: 'Confirmer le nouveau mot de passe',
    changePassword: 'Changer le mot de passe',
    changed: 'Mot de passe modifié.',
    oldRequired: 'Le mot de passe actuel est requis.',
    newTooShort: 'Le nouveau mot de passe doit contenir au moins 8 caractères.',
    mismatch: 'Les mots de passe ne correspondent pas.',
  },

  /** Écrans du groupe « Compte ». */
  account: {
    /** Profil sportif (F07). */
    profile: {
      dateOfBirth: 'Date de naissance',
      sex: 'Sexe',
      height: 'Taille (cm)',
      weight: 'Poids (kg)',
      dominantSide: 'Côté dominant',
      sport: 'Sport',
      notes: 'Notes',
      notSet: 'Non défini',
      female: 'Femme',
      male: 'Homme',
      nonBinary: 'Non binaire',
      left: 'Gauche',
      right: 'Droite',
      save: 'Enregistrer',
      saved: 'Profil enregistré.',
      errors: {
        date: 'Date invalide (format attendu : AAAA-MM-JJ).',
        heightRange: 'Taille entre {{min}} et {{max}} cm.',
        weightRange: 'Poids entre {{min}} et {{max}} kg.',
      },
    },

    /** Partage de données (F07). */
    sharing: {
      subtitle: 'Partagez vos données avec des coachs et des équipes.',
      tabGranted: 'Mes partages',
      tabReceived: 'Invitations',
      emailNotVerified:
        'Le partage de données n’est pas disponible tant que votre adresse e-mail n’est pas confirmée.',
      create: 'Nouveau partage',
      createGrant: 'Créer le partage',
      granteeType: 'Destinataire',
      coach: 'Coach',
      team: 'Équipe',
      selectCoach: 'Choisir un coach',
      selectTeam: 'Choisir une équipe',
      scopesLabel: 'Accès accordés',
      expiresAtLabel: 'Date d’expiration (optionnel)',
      expiresAt: 'Expire le {{date}}',
      noExpiry: 'Sans limite de durée',
      unknownAthlete: 'Sportif',
      from: 'Invitation de {{name}}',
      revoke: 'Révoquer',
      revokeTitle: 'Révoquer ce partage ?',
      revokeMessage:
        'Le destinataire n’aura plus accès à vos données. Cette action est immédiate et définitive.',
      accept: 'Accepter',
      deny: 'Refuser',
      denyTitle: 'Refuser cette invitation ?',
      denyMessage: 'Le sportif ne pourra plus partager ses données avec vous.',
      emptyGranted: 'Aucun partage pour le moment',
      emptyGrantedMessage:
        'Partagez vos données avec un coach ou une équipe pour qu’il puisse suivre votre progression.',
      emptyReceived: 'Aucune invitation',
      emptyReceivedMessage:
        'Les invitations de sportifs apparaîtront ici lorsqu’elles seront envoyées.',
      status: {
        pending: 'En attente',
        active: 'Actif',
        revoked: 'Révoqué',
        expired: 'Expiré',
        denied: 'Refusé',
      },
      scopes: {
        sessionsRead: 'Lecture des séances',
        sessionsWrite: 'Création / modification de séances',
        analyticsRead: 'Lecture des résultats d’analyse',
        reportsRead: 'Lecture des rapports',
        devicesRead: 'Lecture des capteurs',
        setupsRead: 'Lecture des setups',
        setupsWrite: 'Création / modification de setups',
      },
    },

    /** Équipes. */
    teams: {
      subtitle: 'Vos équipes et leurs membres.',
      create: 'Nouvelle équipe',
      nameLabel: 'Nom de l’équipe',
      namePlaceholder: 'Ex. : Élite Cyclisme',
      empty: 'Aucune équipe pour le moment',
      emptyMessage:
        'Créez une équipe pour partager vos données avec plusieurs personnes à la fois.',
      emptyMembers: 'Aucun membre',
      youAreOwner: 'Vous êtes propriétaire',
      memberCount_one: '{{n}} membre',
      memberCount_other: '{{n}} membres',
      pendingJoin: 'Vous avez une adhésion en attente pour cette équipe.',
      accept: 'Accepter',
      inviteLabel: 'Inviter un membre',
      searchPlaceholder: 'Prénom, nom ou email…',
      noResults: 'Aucun utilisateur ne correspond à cette recherche.',
      invite: 'Inviter',
      inviteRole: 'Rôle accordé',
      roleCoach: 'Coach',
      roleAthlete: 'Sportif',
      remove: 'Retirer',
      removeTitle: 'Retirer ce membre ?',
      removeMessage: '{{email}} n’aura plus accès à cette équipe.',
      delete: 'Supprimer l’équipe',
      deleteTitle: 'Supprimer cette équipe ?',
      deleteMessage:
        'L’équipe et toutes ses adhésions seront supprimées. Cette action est irréversible.',
      roles: {
        owner: 'Propriétaire',
        coach: 'Coach',
        athlete: 'Sportif',
      },
      statuses: {
        pending: 'En attente',
        active: 'Actif',
        removed: 'Retiré',
      },
    },

    /** Abonnement. */
    billing: {
      loadError: 'Impossible de charger l’abonnement pour le moment.',
      statusActive: 'Actif',
      statusCancelling: 'En annulation',
      statusFree: 'Formule gratuite',
      renewsAt: 'Renouvellement le {{date}}',
      unlimited: 'Illimité',
      resume: 'Reprendre l’abonnement',
      cancel: 'Annuler l’abonnement',
      monthly: 'Mensuel',
      annual: 'Annuel',
      currentPlan: 'Offre actuelle',
      subscribe: 'Choisir cette offre',
      notConfigured:
        'Le paiement n’est pas encore configuré : le choix d’une offre est temporairement indisponible.',
      quotas: {
        athletes: 'Athlètes',
        sessions: 'Séances ce mois-ci',
        storage: 'Stockage',
      },
    },

    /** Appareils connectés (F06). */
    clients: {
      subtitle: 'Applications autorisées à accéder à votre compte.',
      empty: 'Aucune application connectée',
      emptyMessage:
        'Le module PC et les applications mobiles apparaîtront ici après leur première connexion.',
      lastActivity: 'Dernière activité : {{date}}',
      revoke: 'Révoquer',
      revokeTitle: 'Révoquer cette application ?',
      revokeMessage:
        '« {{name}} » ne pourra plus accéder à votre compte. Pour se reconnecter, elle devra demander un nouveau code d’activation.',
      status: {
        pending: 'En attente',
        approved: 'Approuvé',
        denied: 'Refusé',
        expired: 'Expiré',
        consumed: 'Utilisé',
      },
    },
  },

  /** Coach IA génératif (F23) — modèle local, consentement versionné. */
  coachAi: {
    description:
      'Posez vos questions, débriefez vos séances et laissez générer des programmes — à partir de vos données, par un modèle local.',
    loadError: 'Chargement impossible. Vérifiez votre connexion.',
    gates: {
      notConfiguredTitle: 'Coach IA indisponible',
      notConfiguredMessage:
        "Le service d'intelligence artificielle n'est pas configuré sur cette instance. Contactez l'administrateur.",
      noProfileTitle: 'Aucun profil sportif',
      noProfileMessage: 'Créez un profil sportif pour discuter avec le Coach IA.',
      pendingProposal: 'Une proposition du Coach IA attend votre décision.',
      openConversation: 'Ouvrir la conversation',
    },
    consent: {
      title: 'Avant de commencer',
      description:
        'Le Coach IA envoie vos données d’entraînement à un modèle de langage exécuté sur ce serveur : aucune donnée ne quitte l’instance. En continuant, vous acceptez que les catégories suivantes lui soient transmises :',
      provider: 'Fournisseur : {{provider}} — exécution locale, sans partage tiers.',
      categoriesTitle: 'Données transmises au modèle',
      versionNote:
        'Divulgation versionnée {{version}}. Toute évolution demande une nouvelle acceptation.',
      disclaimer:
        'Le Coach IA est un outil d’analyse : ses réponses sont indicatives et ne remplacent ni un professionnel de santé, ni un suivi médical.',
      accept: 'J’accepte',
    },
    disclosure: {
      categories: {
        profile: 'Profil',
        training: 'Historique d’entraînement',
        insights: 'Insights de séance',
        session: 'Dernière séance',
        bodyweight: 'Poids de corps',
        measurements: 'Mensurations',
        workouts: "Plans d'entraînement",
        exercises: "Bibliothèque d'exercices",
        conversation: 'Historique de conversation',
        meta: 'Contexte technique',
      },
    },
    errors: {
      notConfigured: "Le Coach IA n'est pas configuré sur cette instance.",
      consentRequired: 'Votre consentement est requis avant d’utiliser le Coach IA.',
      busy: 'Une demande est déjà en cours — attendez sa fin.',
      capReached: 'Quota quotidien atteint — réessayez demain.',
      ownerOnly: 'Seul le propriétaire du profil peut appliquer ou annuler une proposition.',
      notFound: 'Élément introuvable.',
      notPending: 'Cette proposition n’est plus en attente.',
      stale: 'Cette proposition est périmée — faites-en générer une nouvelle.',
      noWorkouts: "Aucun entraînement visible à réviser pour l'instant.",
      notUndoable: 'Cette application ne peut plus être annulée.',
      validation: 'Les données envoyées sont invalides.',
      consentVersion: 'La version de divulgation a changé — relisez et acceptez.',
      messageTooLong: 'Votre message est trop long.',
      payloadTooLarge: 'Vos données dépassent la taille maximale transmissible au modèle.',
      generic: 'Une erreur est survenue. Réessayez.',
    },
    jobErrors: {
      title: 'Échec du traitement',
      truncated: 'La réponse du modèle a été coupée — relancez la demande.',
      validationFailed: 'La réponse du modèle n’a pas passé la validation — relancez la demande.',
      unavailable: 'Le service IA est momentanément injoignable — réessayez plus tard.',
      timeout: 'Le modèle n’a pas répondu dans le délai imparti — réessayez.',
      payloadTooLarge: 'Vos données dépassent la taille maximale transmissible au modèle.',
      generic: 'Le traitement a échoué — relancez la demande.',
      retryHint: 'Code : {{code}}. Vos données ne sont pas affectées.',
    },
    refusal: {
      title: 'Demande médicale',
      medical:
        'Je ne peux pas vous conseiller sur une douleur ou un problème de santé : consultez un professionnel de santé. Je peux en revanche analyser vos entraînements en dehors de tout contexte médical.',
    },
    message: {
      sources: 'Données utilisées',
    },
    working: 'Le modèle analyse vos données…',
    thread: {
      emptyTitle: 'Bienvenue dans le Coach IA',
      emptyMessage:
        'Posez une question sur vos entraînements, débriefez une séance ou faites générer un programme.',
    },
    cap: {
      used: '{{used}}/{{limit}} demandes aujourd’hui',
    },
    fixtureBadge: 'Mode démo (réponses prédéfinies)',
    input: {
      placeholder: 'Posez votre question…',
      consentPlaceholder: 'Acceptez la divulgation pour pouvoir discuter.',
      send: 'Envoyer',
    },
    actions: {
      debrief: 'Débrief de séance',
      plan: 'Générer un programme',
      review: 'Réviser mon plan',
    },
    disclaimer:
      "Le Coach IA s'appuie sur vos données d'entraînement et un modèle local : réponses indicatives, aucune interprétation médicale, aucune promesse de performance.",
    conversations: {
      title: 'Conversations',
      switch: 'Conversations',
      new: 'Nouvelle conversation',
      delete: 'Supprimer la conversation',
      deleteTitle: 'Supprimer cette conversation ?',
      deleteMessage:
        'Le fil de discussion sera définitivement supprimé (action auditée côté serveur).',
    },
    userKinds: {
      ask: 'Question',
      debrief: 'Débrief de séance',
      plan: 'Demande de programme',
      review: 'Révision de plan',
    },
    intake: {
      title: 'Générer un programme',
      goalLabel: 'Objectif',
      goalPlaceholder: 'Ex. : renforcer le bas du corps, améliorer l’endurance…',
      goalRequired: 'Décrivez votre objectif.',
      experienceLabel: 'Expérience',
      experiences: {
        beginner: 'Débutant',
        intermediate: 'Intmédiaire',
        advanced: 'Avancé',
      },
      daysLabel: 'Jours / semaine',
      daysRange: 'Entre {{min}} et {{max}} jours.',
      minutesLabel: 'Minutes / séance',
      minutesRange: 'Entre {{min}} et {{max}} minutes.',
      limitsLabel: 'Limites (optionnel)',
      limitsPlaceholder: 'Ex. : genou droit fragile, pas de haltères lourds…',
      submit: 'Générer',
    },
    debrief: {
      score: 'Score : {{score}}/10',
    },
    review: {
      dialogTitle: 'Réviser mon plan',
      dialogPlaceholder:
        'Ex. : remplace le squat par le hack squat dans la séance A, mets 80 kg au développé couché…',
      cardTitle: 'Revue de plan',
      noChanges: 'Aucun changement proposé — votre plan est cohérent tel quel.',
      fieldSets: 'séries',
      fieldReps: 'répétitions',
      fieldWeight: 'charge',
      changeTypes: {
        swap_exercise: "Remplacement d'exercice",
        set_sets: 'Ajustement des séries',
        set_reps: 'Ajustement des répétitions',
        set_seconds: 'Ajustement de la durée',
        set_weight: 'Ajustement de la charge',
        set_rest: 'Ajustement du repos',
        add_exercise: "Ajout d'exercice",
        remove_exercise: "Retrait d'exercice",
        reorder_exercises: 'Réordonnancement',
        rename_workout: 'Renommage du plan',
        set_notes: 'Note de séance',
        delete_workout: 'Suppression du plan',
        unknown: 'Changement',
      },
    },
    refine: {
      dialogTitle: 'Affiner la proposition',
      dialogPlaceholder: 'Ex. : garde le même volume mais passe tout aux haltères…',
    },
    proposal: {
      kinds: {
        plan: 'Programme proposé',
        review: 'Changements proposés',
      },
      untitledPlan: 'Programme',
      statuses: {
        pending: 'En attente',
        accepted: 'Appliquée',
        dismissed: 'Écartée',
        stale: 'Périmée',
      },
      apply: 'Appliquer',
      undo: "Annuler l'application",
      dismiss: 'Écarter',
      refine: 'Affiner',
      openProposal: 'Voir la proposition',
      expiresAt: 'Valide jusqu’au {{date}}',
      weekTitle: 'Semaine type',
      progression: 'Progression',
      exercisePending: 'Exercice…',
      ownerOnlyHint: 'Application réservée au propriétaire du profil.',
    },
    weekdays: {
      monday: 'Lun',
      tuesday: 'Mar',
      wednesday: 'Mer',
      thursday: 'Jeu',
      friday: 'Ven',
      saturday: 'Sam',
      sunday: 'Dim',
    },
  },

  /** Espace coach (F16). */
  coach: {
    subtitle: 'Les sportifs qui vous ont accordé accès à leurs données.',
    subscriptionRequired: 'Abonnement Coach requis',
    subscriptionRequiredMessage:
      'Votre profil coach n’est pas actif : souscrivez à un abonnement Coach pour suivre des sportifs.',
    viewBilling: 'Voir l’abonnement',
    loadError: 'Chargement impossible. Vérifiez votre connexion.',
    coachProfile: 'Profil coach',
    myAthletes: 'Mes sportifs',
    noAthletes: 'Aucun sportif suivi',
    noAthletesMessage:
      'Les sportifs qui partagent leurs données avec vous apparaîtront ici, avec leur activité récente.',
    unknownAthlete: 'Sportif inconnu',
    pendingTitle: 'Invitations en attente',
    accept: 'Accepter',
    deny: 'Refuser',
    acceptTitle: 'Accepter cette invitation ?',
    acceptMessage:
      '« {{name}} » pourra consulter les données qu’il a demandées, selon les scopes accordés.',
    denyTitle: 'Refuser cette invitation ?',
    denyMessage: '« {{name}} » ne recevra pas accès à vos données.',
    attention: '{{n}} à surveiller',
    sessionsRange: 'Séances (7/30/90 j)',
    noLastSession: 'Aucune séance',
    alertsNone: 'Aucune',
    searchPlaceholder: 'Rechercher un sportif…',
    filterLabel: 'Type d’accès',
    filterAll: 'Tous les accès',
    filterDirect: 'Partage direct',
    filterTeam: 'Via une équipe',
    filterAlerts: 'Avec alertes',
    noMatches: 'Aucun sportif ne correspond à ces filtres.',
    groupDirect: 'Partages directs',
    groupTeam: 'Équipe « {{name}} »',
    teamGrant: 'Équipe « {{name}} »',
    directGrant: 'Partage direct',
    expiryNever: 'Sans expiration',
    expiresOn: 'Expire le {{date}}',
    lastSession: 'Dernière séance',
    summaryUnavailable: 'Activité indisponible',
    /** Comparaison multi-sportifs (miroir `coachSpace.compare` frontend). */
    compare: {
      entry: 'Comparer des sportifs',
      entryDescription:
        'Indicateurs communs, série par série — sans classement entre sportifs.',
      title: 'Comparaison de sportifs',
      description:
        'Indicateurs choisis pour plusieurs sportifs, avec les réserves de chaque série de mesures.',
      selectAthletes: 'Sportifs à comparer',
      noAthleteSelected: 'Sélectionnez au moins deux sportifs pour comparer.',
      metricLabel: 'Indicateur',
      latestValue: 'Dernière valeur :',
      baselineDate: 'Référence : {{date}}',
      sessionsCount: '{{n}} séance(s) analysée(s)',
      balanceComparable: 'Équilibre mesurable',
      balanceNotComparable: 'Équilibre non comparable',
      noRankingTitle: 'Pas de classement',
      noRankingMessage:
        'Les sportifs ne sont pas classés : sans setups et calibrations identiques, une comparaison chiffrée entre eux serait trompeuse. Chaque valeur reste lisible dans sa propre série.',
      crossCaveat:
        'Comparaison entre sportifs : les conditions de mesure (placement, calibration) peuvent différer d’un sportif à l’autre.',
    },
    /** Profil coach : activation (POST) et édition (PATCH propriétaire). */
    profile: {
      edit: 'Modifier',
      editTitle: 'Profil coach',
      editDescription: 'Votre carte dans l’annuaire des coachs.',
      activateTitle: 'Activer votre profil coach',
      activateMessage:
        'Créez votre carte pour être trouvé par les sportifs et recevoir leurs partages de données.',
      activateButton: 'Activer mon profil coach',
      activeBadge: 'Profil actif',
      save: 'Enregistrer',
      saving: 'Enregistrement…',
      form: {
        organizationLabel: 'Structure / organisation',
        organizationPlaceholder: 'ex. Performance Studio',
        bioLabel: 'Bio',
        bioPlaceholder: 'Décrivez votre pratique et votre approche…',
      },
      errors: {
        conflict: 'Un profil coach existe déjà pour votre compte.',
        forbidden: 'Seul le propriétaire peut modifier ce profil.',
        subscriptionRequired:
          'Un abonnement Coach actif est nécessaire pour utiliser votre profil coach.',
        generic: 'Échec de l’enregistrement. Vérifiez votre connexion.',
      },
    },
    /** Fiche d'un sportif pour son coach (F16, miroir `coachSpace.detail`). */
    detail: {
      banner:
        'Vous consultez les données de {{name}} — ce sont celles d’un autre utilisateur.',
      accessLevel: 'Niveau d’accès',
      noGrantFound: 'Aucun partage actif ne correspond à ce sportif.',
      revokedTitle: 'Accès indisponible',
      revokedMessage:
        'Le partage avec ce sportif a peut-être été révoqué ou expiré. Revenez à votre tableau de bord coach.',
      backToDashboard: 'Retour au tableau de bord',
      shortcutsTitle: 'Raccourcis',
      sessions: {
        title: 'Séances',
        description: 'Liste filtrable des séances et détail complet (signaux, analyse).',
      },
      progression: {
        title: 'Progression',
        description: 'Évolution des indicateurs séance par séance.',
      },
      balance: {
        title: 'Équilibre G/D',
        description: 'Moyennes gauche/droite et conditions de mesure.',
      },
      reports: {
        title: 'Rapports',
        description: 'Vues de synthèse pour préparer un retour au sportif.',
      },
      reportsSectionTitle: 'Rapports & exports',
      latestSessionLabel: 'Dernière séance terminée',
      noCompletedSession:
        'Aucune séance terminée pour ce sportif : les rapports et exports apparaîtront après une première séance.',
      missingScope: 'Requiert le droit « {{scope}} », non accordé par ce partage.',
    },
  },

  /** Import CSV sans capteur (F17). */
  imports: {
    subtitle: 'Importez un fichier CSV sans capteur pour créer une séance.',
    formatError: 'Le format d’import est indisponible. Vérifiez votre connexion.',
    step1Description: 'Fichier CSV ({{ext}}, {{max}} maximum).',
    pickFile: 'Choisir un fichier',
    file: {
      extensionError: 'Fichier attendu : {{ext}}.',
      tooLarge: 'Fichier trop volumineux ({{max}} maximum).',
      noTimestamp: 'Aucune colonne horodatage reconnue dans l’en-tête.',
      readError: 'Lecture du fichier impossible.',
    },
    step2Description: 'Colonne horodatage : {{timestamp}}. Mappez chaque colonne de données.',
    form: {
      device: 'Capteur (optionnel)',
      noDevice: 'Aucun capteur',
      setup: 'Placement (optionnel)',
      noSetup: 'Placement non déclaré',
      sampleRate: 'Fréquence (Hz)',
      units: 'Unités',
      dataType: 'Type de signal',
      channels: 'Colonnes → canaux',
      sampleRateRequired: 'Fréquence requise (nombre positif).',
      dataTypeRequired: 'Type de signal requis.',
      channelRequired: 'Chaque colonne doit être mappée vers un numéro de canal.',
      channelUnique: 'Deux colonnes ne peuvent pas mapper le même canal.',
    },
    submit: 'Lancer l’import',
    jobLabel: 'Job d’import',
    processing: 'Traitement en cours…',
    sessionCreated: 'Séance créée : {{id}}…',
    another: 'Importer un autre fichier',
    status: {
      pending: 'En attente',
      processing: 'Traitement',
      completed: 'Terminé',
      failed: 'Échoué',
    },
  },

  /** Activation d'un module par code d'appareil (F06). */
  activate: {
    subtitle:
      'Saisissez le code affiché par l’application pour lui accorder l’accès à votre compte.',
    codeLabel: 'Code d’activation',
    clientKnown: 'Autoriser {{name}} ?',
    clientMeta: '{{type}} · v{{version}}',
    clientTypePcAgent: 'Module PC',
    clientTypeMobile: 'Application mobile',
    clientUnknown: 'Une application demande l’accès à votre compte.',
    approve: 'Autoriser',
    deny: 'Refuser',
    successTitle: 'Application autorisée',
    successMessage: 'L’application peut maintenant se connecter à votre compte.',
    deniedTitle: 'Demande refusée',
    deniedMessage: 'L’application n’a pas été autorisée. Vous pouvez en activer une autre.',
    another: 'Autoriser une autre application',
    errors: {
      rateLimited: 'Trop de tentatives. Patientez un moment.',
      conflict: 'Ce code a déjà été utilisé ou n’existe pas.',
    },
  },

  /** Écrans du groupe « Confidentialité » (F20). */
  privacy: {
    /** Historique des accès (journal d'audit). */
    history: {
      subtitle: 'Qui a accédé à quelles données, et quand.',
      allActors: 'Tous les acteurs',
      myActors: 'Mes accès',
      globalLabel: 'Inclure tous les événements',
      empty: 'Aucun événement',
      emptyMessage: 'Le journal d’accès se remplit dès qu’une donnée est consultée ou modifiée.',
    },

    /** Consentements. */
    consents: {
      subtitle: 'Acceptez les versions courantes des documents légaux.',
      requiredSection: 'Documents requis',
      mineSection: 'Mes consentements',
      accept: 'Accepter',
      acceptedBadge: 'Accepté',
      empty: 'Aucun consentement enregistré pour le moment.',
      version: 'Version {{version}}',
      acceptedAt: 'Accepté le {{date}}',
      documentTitles: {
        terms: 'Conditions d’utilisation',
        privacy: 'Politique de confidentialité',
      },
    },

    /** Export RGPD. */
    export: {
      subtitle:
        'Demandez une archive complète de vos données : profil, séances, partages, consentements et journal d’accès.',
      includeAudit: 'Inclure ma trace d’audit',
      includeAuditHint:
        'L’archive contient aussi votre historique d’accès (sécurité et traçabilité).',
      request: 'Exporter mes données',
      jobLabel: 'Suivi de la demande',
      download: 'Télécharger l’archive',
      downloadFailed: 'Téléchargement impossible. Réessayez.',
      status: {
        pending: 'En attente',
        processing: 'Génération en cours',
        completed: 'Terminé',
        failed: 'Échoué',
      },
    },

    /** Suppression de compte (irréversible). */
    delete: {
      subtitle: 'Supprime et anonymise votre compte. Action définitive.',
      warning:
        'Votre compte est désactivé, vos partages révoqués et vos données personnelles anonymisées. Cette action est irréversible.',
      passwordLabel: 'Mot de passe',
      confirmationLabel: 'Mot de confirmation',
      deleteButton: 'Supprimer définitivement',
      dialogTitle: 'Supprimer définitivement le compte ?',
      dialogMessage:
        'Cette action est irréversible : compte désactivé, partages révoqués, données personnelles anonymisées.',
      confirmButton: 'Supprimer définitivement',
      errors: {
        password: 'Le mot de passe est requis (8 caractères minimum).',
        confirmation: 'Le mot de confirmation est incorrect.',
        server: 'La suppression a échoué. Réessayez.',
      },
    },
  },
};