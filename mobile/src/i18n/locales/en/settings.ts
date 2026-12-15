/** Settings hub: grouping of secondary features. */
export const settings = {
  title: 'Settings',
  subtitle: 'Sensors, library and other settings',
  library: 'Library',
  tracking: 'Tracking',
  sectionAccount: 'Account',
  sectionPrivacy: 'Privacy',
  sectionCoach: 'Coach',
  other: 'Other',

  /** "Devices" screen. */
  devices: {
    subtitle: 'Bluetooth sensors paired with your account.',
    empty: 'No sensor yet',
    emptyMessage:
      'Sensors connect automatically from the Live tab on the first acquisition.',
    lastSeen: 'Seen on',
    statusActive: 'Active',
    statusRetired: 'Retired',
    deleteConfirm: {
      title: 'Remove sensor',
      message: 'Remove "{{name}}"? It will no longer be usable.',
    },
  },

  /** "Exercises" screen. */
  exercises: {
    subtitle: 'Exercise library: global and personal.',
    empty: 'No exercise yet',
    emptyMessage: 'Create your first exercise or import the global library.',
    global: 'Global',
    create: 'New exercise',
    name: 'Name',
    nameRequired: 'Name is required.',
    movementType: 'Movement type',
    movementTypes: {
      compound: 'Compound',
      isolation: 'Isolation',
      isometric: 'Isometric',
    },
    archiveConfirm: {
      title: 'Archive exercise',
      message: 'Archive "{{name}}"? It will disappear from the list but stay stored.',
    },
  },

  /** "Workouts" screen. */
  workouts: {
    subtitle: 'Reusable workout templates.',
    empty: 'No workout yet',
    emptyMessage: 'Create a workout to group exercises with targets.',
    create: 'New workout',
    name: 'Name',
    notes: 'Notes',
    nameRequired: 'Name is required.',
    exerciseCount_one: '{{n}} exercise',
    exerciseCount_other: '{{n}} exercises',
    visibleCount_one: '{{n}} program visible',
    visibleCount_other: '{{n}} programs visible',
    deleteConfirm: {
      title: 'Delete workout',
      message: 'Delete "{{name}}"? This action is permanent.',
    },

    /** Detail screen (read-only — see `app/workout/[id]`). */
    detail: {
      subtitle: '{{athlete}} · {{n}} exercise(s) · updated {{date}}',
      exercisesLabel: 'Exercises in this plan',
      empty: 'No exercise in this plan yet — add one from the builder.',
      notesLabel: 'Notes',
      setsOnly: '{{sets}} sets',
      setsReps: '{{sets}} sets × {{reps}} reps',
      setsSeconds: '{{sets}} sets × {{seconds}} s',
      setLabel: 'Set {{n}}',
      reps: '{{reps}} reps',
      // Per-round target of a circuit line (sets/rest carried by the circuit).
      secondsValue: '{{seconds}} s',
      maxReps: 'Max',
      weightKg: '{{weight}} kg',
      bodyweight: 'bodyweight',
      rest: 'rest {{seconds}} s',
      restDefault: 'rest 90 s (default)',
    },

    /** OpenGym circuits: readable summary shared (badge + detail). */
    circuit: {
      mode: {
        circuit: 'Circuit',
        emom: 'EMOM',
        amrap: 'AMRAP',
      },
      rounds_one: '{{n}} round',
      rounds_other: '{{n}} rounds',
      betweenStations: '{{seconds}} s between exercises',
      chained: 'chained',
      betweenRounds: '{{seconds}} s between rounds',
      secondsValue: '{{seconds}} s',
      minutes_one: '{{n}} min',
      minutes_other: '{{n}} min',
    },

    /** Edit sheet (name + notes; athlete attachment not ported). */
    edit: {
      title: 'Edit workout',
      description: 'Name and notes of the plan.',
    },
    /** Actions of the detail screen. */
    editAction: 'Edit',
    exercisesAction: 'Edit exercises',
    deleteAction: 'Delete',
    noAthlete: 'No athlete',
    nameInvalid: 'The name must be 200 characters maximum.',

    /** Line builder (see `workoutBuilder.ts` + `app/workout/[id]/builder.tsx`). */
    builder: {
      title: 'Workout builder',
      addExercise: 'Add an exercise',
      alreadyAdded: 'already added',
      emptyLines: 'No exercise in this plan — add one with “Add an exercise”.',
      linesListLabel: 'Workout exercises',
      moveUp: 'Move up',
      moveDown: 'Move down',
      removeLine: 'Remove from the plan',
      targetSets: 'Sets',
      modeLabel: 'Target',
      modeReps: 'Reps',
      modeTime: 'Time',
      targetReps: 'Reps',
      targetSeconds: 'Duration (s)',
      targetWeight: 'Weight (kg)',
      restSeconds: 'Rest (s)',
      restDefault: '90 s by default',
      inCircuitBadge: 'Circuit',
      unsaved: 'Unsaved changes',
      save: 'Save',
      invalidSets: 'Each line must have between 1 and 10 sets.',
      invalidReps:
        'Reps must be between 1 and 100 — or left empty (sets only).',
      invalidSeconds:
        'Duration must be between 5 and 3600 seconds — or left empty.',
      invalidBoth: 'A line cannot prescribe both reps and a duration.',
      invalidWeight:
        'Weight must be between 0 and 9,999.99 kg — or left empty.',
      invalidRest:
        'Rest must be between 0 and 3600 seconds — or left empty.',
      // openGym pyramid ("pyramid sets"): set-by-set targets (reps mode only)
      // — presets + cells (integer 1–100 or "Max").
      pyramid: 'Pyramid',
      pyramidHint: 'Empty cell = uniform value for the line',
      pyramidSetN: 'Set {{n}}',
      pyramidRepsHeader: 'Reps',
      pyramidWeightHeader: 'Weight (kg)',
      pyramidRestHeader: 'Rest (s)',
      pyramidPresets: 'Presets',
      maxTarget: 'Max',
      invalidPyramid: 'Each pyramid set must target between 1 and 100 reps — or “Max”.',
      invalidPyramidWeight: 'Set weight must be between 0 and 9,999.99 kg — or left empty.',
      invalidPyramidRest: 'Set rest must be between 0 and 3600 seconds — or left empty.',
      circuit: {
        invalidGroup:
          'A circuit must group at least 2 consecutive exercises — reorder the lines or remove the circuit.',
        create: 'Create a circuit',
        needTwoLines: 'Add at least 2 exercises to create a circuit.',
        membersTitle: 'Included exercises',
        membersHint:
          'All exercises in the plan are checked by default — uncheck the ones to exclude from the circuit.',
        nonContiguous: 'Checked exercises must be consecutive in the plan (at least 2).',
        editConfig: 'Edit the circuit configuration',
        ungroup: 'Remove from the circuit',
        dialogCreateTitle: 'Create a circuit',
        dialogCreateDescription:
          'The selected exercises run round after round: every round goes through all the circuit exercises, in plan order. The number of passes is carried by the rounds; the break is set between rounds (no break between exercises — a circuit chains).',
        dialogEditTitle: 'Edit the circuit',
        dialogEditDescription: 'The configuration applies to every exercise in the circuit.',
        modeLabel: 'Mode',
        modes: {
          circuit: 'Circuit',
          emom: 'EMOM',
          amrap: 'AMRAP',
        },
        rounds: 'Rounds',
        betweenRounds: 'Rest between rounds (s)',
        every: 'Time mark (s)',
        count: 'Total minutes',
        cap: 'Time cap (s)',
        confirmCreate: 'Create circuit',
        invalidRounds: 'Rounds must be a whole number between 1 and 50.',
        invalidRest:
          'Rest between rounds must be a whole number between 0 and 600 seconds — or left empty.',
        invalidEvery: 'The time mark must be a whole number between 10 and 600 seconds.',
        invalidCount: 'The total duration must be a whole number between 1 and 99 minutes.',
        invalidCap: 'The time cap must be a whole number between 60 and 3600 seconds.',
      },
    },

    /** Exercise picker of the builder (server search; facets deferred). */
    picker: {
      title: 'Add an exercise',
      description:
        'Search the library then pick an exercise: it is appended to the plan.',
      searchPlaceholder: 'Exercise name…',
      resultsCount_one: '{{n}} exercise',
      resultsCount_other: '{{n}} exercises',
      empty: 'No exercise matches this search.',
      loadMore: 'Load more',
    },
  },

  /** "Sensor setups" screen. */
  setups: {
    subtitle: 'Versioned sensor placements and declared channels.',
    empty: 'No placement yet',
    emptyMessage: 'Create a first placement to declare your sensor channels.',
    current: 'Current',
    frozen: 'Frozen',
    levelSimple: 'Simple',
    levelDetailed: 'Detailed',
    usedAt: 'Used on',
    noChannels: 'No declared channel.',
    channelCount_one: '{{n}} channel',
    channelCount_other: '{{n}} channels',
    selectAthleteTitle: 'No athlete selected',
    selectAthleteMessage: 'Choose an athlete in the bar above to view their placements.',
    sideLeft: 'Left',
    sideRight: 'Right',
    sideNa: 'N/A',
    levelSimpleHint: 'Muscle and side only — enough for most sessions.',
    levelDetailedHint:
      'Position, inter-electrode distance and skin preparation: recommended when comparability must be fine.',

    /** Create sheet (see `SetupCreateSheet`). */
    createTitle: 'New placement',
    createDescription:
      'Declare the placement once: it will be reused by sessions, without repositioning electrodes “blindly”.',
    submit: 'Create placement',

    /** Edit sheet (name + notes — see `SetupEditSheet`). */
    edit: 'Edit',
    editTitle: 'Edit placement',
    editDescription:
      'Only the name and notes can be changed here; channels are changed via “Channels”.',
    save: 'Save',

    /** Channels sheet (full replacement — see `SetupChannelsSheet`). */
    channelsAction: 'Channels',
    channelsTitle: 'Placement channels',
    channelsDescription:
      'The full list is sent: existing channels are replaced. The detail level is recalculated automatically.',
    channelsSave: 'Save channels',

    /** New-version sheet (see `SetupNewVersionSheet`). */
    newVersionAction: 'New version',
    newVersionTitle: 'New version of the placement',
    newVersionDescription:
      'A full copy of the channels is created (next version), editable until first used by a session.',
    newVersionUnchanged: 'The physical placement has not changed',
    newVersionUnchangedHint:
      'Check if only non-physical details change (name, notes): calibrations from the previous version are then reattached to the new one. An MVC stays valid only for the same placement.',
    newVersionCreate: 'Create version',

    /** Delete sheet (confirmation — see `SetupDeleteSheet`). */
    deleteAction: 'Delete',
    deleteTitle: 'Delete placement',
    deleteDescription:
      '“{{name}}” (version {{version}}) and its channels will be permanently deleted. This action cannot be undone.',

    /** Tabs of the “Placements” screen (mirrors the frontend tabs). */
    tab: {
      placements: 'Placements',
      compare: 'Compare',
      calibrations: 'Calibrations',
    },

    /** Comparison of two placements (level + reasons come from the backend, never recomputed). */
    compareHint:
      'Compare two placements: the comparability level and its reasons are provided by the backend.',
    compareSetupA: 'First placement',
    compareSetupB: 'Second placement',
    compareSelectBoth: 'Select both placements to run the comparison.',
    compareResultLabel: 'Comparability level',
    compareReasonsTitle: 'Reasons',

    /** Calibration types (backend values). */
    calibrationTypes: {
      mvc: 'MVC',
      rest_baseline: 'Rest baseline',
    },

    /** Calibrations section (review + invalidation — see `CalibrationsSection`). */
    calibrations: {
      explainer:
        'A calibration (MVC, rest baseline) is only valid for a specific placement. It is performed by the PC module; here you can review it and invalidate it.',
      filterSetup: 'Placement',
      filterType: 'Type',
      filterApplicable: 'Status',
      filterAll: 'All',
      applicable: 'Applicable',
      notApplicable: 'Not applicable',
      expired: 'Expired',
      invalidationLabel: 'Invalidated',
      invalidationReason: 'Reason: {{reason}}',
      emptyTitle: 'No calibration',
      emptyMessage:
        'Calibrations performed by the PC module will appear here, linked to their placement and channel.',
      validFrom: 'Valid from',
      validUntil: 'Valid until',
      invalidate: 'Invalidate',
      invalidateTitle: 'Invalidate the calibration',
      invalidateDescription:
        'This action is irreversible: the calibration will no longer apply to sessions. A reason is required and kept for audit.',
      invalidateReasonLabel: 'Invalidation reason',
      invalidateReasonPlaceholder: 'E.g.: electrodes moved, skin insufficiently prepared…',
      forbidden: 'You do not have write access to this athlete to invalidate a calibration.',
    },

    /** Write forms (create / edit / channels sheets). */
    form: {
      nameLabel: 'Placement name',
      namePlaceholder: 'E.g.: Biceps — high position',
      levelLabel: 'Detail level',
      channelsLabel: 'Channels (one per electrode)',
      notesLabel: 'Notes (optional)',
      notesPlaceholder: 'Positioning instructions, remarks…',
      channelLabel: 'Channel {{n}}',
      addChannel: 'Add a channel',
      removeChannel: 'Remove',
      deviceLabel: 'Sensor',
      deviceNone: 'No specific sensor',
      channelIdLabel: 'Channel number',
      muscleLabel: 'Muscle',
      sideLabel: 'Side',
      positionNoteLabel: 'Position note',
      positionNotePlaceholder: 'E.g.: most prominent point of the muscle belly',
      distanceLabel: 'Inter-electrode distance (mm)',
      skinPrepLabel: 'Skin preparation done',
    },

    /** Stable error codes for writes (see `setupErrors.ts`). */
    errors: {
      nameRequired: 'The placement name is required.',
      nameInvalid: 'The name must be at most 200 characters.',
      nameTaken: 'A placement with this name already exists for this athlete (same version).',
      validation: 'Check the form fields: some are invalid.',
      forbidden: 'You do not have permission to perform this action on this placement.',
      frozen:
        'This placement is used by a session and is frozen: create a new version to modify it.',
      deleteFrozen: 'This placement is used by a session: it cannot be deleted.',
      deleteNewerVersion: 'This placement has newer versions: delete those ones first.',
      deleteCalibrations: 'This placement carries calibrations: it cannot be deleted.',
      channelMuscleRequired: 'Each channel must reference a muscle.',
      channelIdInvalid: 'The channel number must be a positive integer.',
      channelDuplicate:
        'Duplicate: this sensor and channel number are already used by another channel.',
      distanceInvalid: 'The inter-electrode distance must be a positive number (mm).',
    },

    /** Setup detail screen (`app/setup/[id].tsx`). */
    detail: {
      version: 'Version {{version}}',
      createdOn: 'Created on {{date}}',
      frozenBanner:
        'This placement is used by a session: it is frozen. Any change creates a new version.',
      channelsHeading: 'Channels',
      channelNumber: 'Channel {{number}}',
      noDevice: 'No specific sensor',
      positionNote: 'Position note',
      distance: 'Inter-electrode distance',
      distanceValue: '{{value}} mm',
      skinPrep: 'Skin preparation done',
      photoLabel: 'Placement photo — {{muscle}}',
      lineageTitle: 'Version history',
      currentVersion: 'Current',
      noLineage: 'First version: no earlier version.',
      guidesTitle: 'Placement guides',
      guide: {
        title: 'Placement guide',
        none: 'No guide for this muscle.',
        reference: 'Ref.: {{reference}}',
        imageLabel: 'Guide illustration — {{muscle}}',
      },
    },
  },

  /** "Body weight" screen (F22). */
  bodyWeight: {
    subtitle: 'Weigh-in tracking and weight goal.',
    add: 'Add weigh-in',

    /** Summary (server values — nothing is recomputed client-side). */
    summaryCurrent: 'Current weight',
    summaryTarget: 'Goal',
    summaryTrend: 'Trend',
    lastLogged: 'Last weigh-in: {{date}}',
    noEntry: 'No weigh-in recorded',
    goalNoTarget: 'No goal set',
    goalReached: 'Goal reached',
    toLose: '{{kg}} kg to lose',
    toGain: '{{kg}} kg to gain',
    trendPerWeek: 'per week',
    trendPercentPerWeek: '{{percent}} per week',
    trendNeedMore: 'At least two weigh-ins needed',
    trendBasedOn_one: 'Based on {{n}} weigh-in',
    trendBasedOn_other: 'Based on {{n}} weigh-ins',

    /** Check-in — state provided by the backend (`progress.check_in`). */
    checkInTitle: 'Time to weigh in',
    checkInDue: 'Your weigh-in is due according to your weighing frequency.',
    checkInOverdue_one: 'Weigh-in due for {{n}} day.',
    checkInOverdue_other: 'Weigh-in due for {{n}} days.',
    checkInAction: 'Log my weigh-in',

    /** Progression chart (server points + goal line). */
    chartTitle: 'Weight progression',
    chartDescription:
      'Each logged weigh-in; the goal is drawn dashed. Indicative indicator, no medical interpretation.',
    chartEmpty: 'No weigh-ins yet.',

    /** Tracking plan (GET/PUT `body-weight/plan/`). */
    plan: {
      title: 'Tracking plan',
      description:
        'Target weight, weighing frequency and weigh-in invitations. Tracking stays personal.',
      targetLabel: 'Target weight',
      targetPlaceholder: 'No goal',
      frequencyLabel: 'Weighing frequency',
      frequencies: {
        daily: 'Daily',
        weekly: 'Weekly',
        biweekly: 'Biweekly',
        monthly: 'Monthly',
        custom: 'Custom',
      },
      intervalLabel: 'Interval between weigh-ins',
      intervalUnit: 'days',
      remindersLabel: 'Weigh-in invitations',
      remindersOn: 'Enabled',
      remindersOff: 'Disabled',
      summaryTarget: 'Goal {{kg}} kg',
      summaryNoTarget: 'No goal',
      summaryFrequency: '{{frequency}} (every {{days}} days)',
      summaryRemindersOff: ' · invitations disabled',
      configure: 'Configure',
      save: 'Save plan',
      errors: {
        targetInvalid: 'Enter a valid weight.',
        targetTooLow: 'The goal must be at least {{min}} kg.',
        targetTooHigh: 'The goal must stay under {{max}} kg.',
        intervalRequired: 'Enter the interval for a custom frequency.',
        intervalInt: 'The interval must be a whole number of days.',
        intervalTooLow: 'The minimum interval is {{min}} days.',
        intervalTooHigh: 'The maximum interval is {{max}} days.',
        validation: 'The plan contains invalid values.',
        save: 'Failed to save the plan. Try again.',
      },
    },

    /** Weigh-in form (create / edit). */
    form: {
      createTitle: 'Log a weigh-in',
      editTitle: 'Edit weigh-in',
      description: 'One weigh-in per day; future dates are not accepted.',
      dateLabel: 'Weigh-in date',
      datePlaceholder: 'YYYY-MM-DD',
      dateRequired: 'Enter the weigh-in date.',
      dateInvalid: 'Invalid date (expected format: YYYY-MM-DD).',
      dateFuture: 'The weigh-in date cannot be in the future.',
      weight: 'Weight (kg)',
      weightRequired: 'Enter your weight.',
      weightTooLow: 'Weight must be at least {{min}} kg.',
      weightTooHigh: 'Weight must stay under {{max}} kg.',
      notes: 'Notes (optional)',
      notesPlaceholder: 'Context, measuring conditions…',
      notesTooLong: 'Notes cannot exceed {{max}} characters.',
      saveChanges: 'Save changes',
    },

    /** History. */
    history: 'Weigh-in history',
    empty: 'No weigh-in yet',
    emptyMessage: 'Log your first weigh-in to track your progress.',
    deleteConfirm: {
      title: 'Delete weigh-in',
      message: 'Delete the weigh-in from {{date}}?',
    },
    errors: {
      entryExists: 'A weigh-in already exists for this date — edit it from the history.',
      validation: 'The entered data is invalid.',
      save: 'Failed to save the weigh-in. Try again.',
    },
  },

  /** "Measurements" screen. */
  /** "Measurements" screen (F24). */
  measurements: {
    subtitle: 'Body circumference per measurement site.',
    add: 'New session',
    history: 'History',
    tracking: 'Tracking',
    empty: 'No measurement yet',
    emptyMessage: 'Log your first circumferences to track evolution.',
    noTracking: 'No tracking data',
    noTrackingMessage: 'Tracking appears after at least two measurement sessions.',
    sessions_one: '{{n}} session',
    sessions_other: '{{n}} sessions',
    loadMore: 'Load more',

    /** Carte « Dernières mensurations » (corps en lecture seule, F24). */
    latest: {
      title: 'Latest measurements',
      description: 'The most recent circumferences logged, by site and by side.',
    },

    /** Side selector for bilateral sites (frontend mirror). */
    sides: {
      both: 'Both sides',
      left: 'Left side',
      right: 'Right side',
    },
    sideLeft: 'Left',
    sideRight: 'Right',
    canvas: {
      viewLabel: 'View',
      genderLabel: 'Body shape',
      front: 'Front',
      back: 'Back',
      male: 'Male',
      female: 'Female',
      hint: 'Tap a point on the body to enter the measurement.',
    },

    /** Session form (create / edit). */
    form: {
      createTitle: 'New measurements',
      editTitle: 'Edit measurements',
      description: 'One session per day; future dates are not accepted.',
      dateLabel: 'Measurement date',
      datePlaceholder: 'YYYY-MM-DD',
      dateRequired: 'Enter the measurement date.',
      dateInvalid: 'Invalid date (expected format: YYYY-MM-DD).',
      dateFuture: 'The measurement date cannot be in the future.',
      notes: 'Notes (optional)',
      notesPlaceholder: 'Context, measuring conditions…',
      notesTooLong: 'Notes cannot exceed {{max}} characters.',
      atLeastOne: 'Enter at least one measurement.',
      valueInvalid: 'Invalid value.',
      saveChanges: 'Save changes',
    },

    /** Tracking series detail (one chart per site AND side). */
    series: {
      chartTitle: 'Progression — {{site}}',
      latestLabel: 'Latest value',
      lastMeasured: 'Last logged: {{date}}',
      deltaLabel: 'vs previous session',
      close: 'Close',
    },

    deleteConfirm: {
      title: 'Delete session',
      message: 'Delete the session from {{date}}?',
    },
    errors: {
      entryExists: 'Measurements already exist for this date — edit them from the history.',
      save: 'Failed to save the measurements. Try again.',
    },
  },

  /** "Comparisons" screen (F14). */
  comparisons: {
    description:
      'Compare sessions, track your progress and examine left/right balance.',
    tabs: {
      compare: 'Compare',
      progress: 'Progress',
      balance: 'Balance',
    },
    metrics: {
      rms: 'RMS',
      mav: 'MAV',
      iemg: 'iEMG',
      peak: 'Peak',
      mean_freq: 'Mean freq.',
      median_freq: 'Median freq.',
      zero_crossing_rate: 'Zero crossing',
      waveform_length: 'Waveform length',
    },
    levels: {
      identical: 'Identical',
      equivalent: 'Equivalent',
      approximate: 'Approximate',
      different: 'Different',
      unknown: 'Unknown',
    },
    compare: {
      sessionA: 'Session A',
      sessionB: 'Session B',
      pickSession: 'Pick a session…',
      sessionFallback: 'Session',
      sameExerciseHint:
        'Recommended: two sessions of the same exercise for a meaningful comparison.',
      reasonsTitle: 'Why this level',
      deviceMatch: 'Same device model',
      deviceMismatch: 'Different device models',
      calibrationCount_one: '{{n}} applicable calibration',
      calibrationCount_other: '{{n}} applicable calibrations',
      calibrationNone: 'No applicable calibration',
      indicatorsTitle: 'Side-by-side indicators',
      activityNote:
        'Activity measured under these conditions — not a measure of strength or performance.',
      channelColumn: 'Channel',
      channelFallback: 'Channel {{channel}}',
      diffColumn: 'Diff (B − A)',
      notComparableTitle: 'Unreliable comparison',
      notComparableMessage:
        'The measurement conditions of the two sessions do not allow a numeric difference to be shown: only the explanation and caveats are presented.',
      makeComparableMessage:
        'To make these sessions comparable: same detailed placements (muscles, sides, distances), same device model and applicable calibrations on both sides.',
      noRunTitle: 'No analysis available',
      noRunMessage:
        'One of the sessions has no successful analysis run: side-by-side indicators cannot be shown.',
      sameSessionWarning: 'Choose two different sessions to compare.',
      noSessionsTitle: 'No completed session',
      noSessionsMessage: 'Finish at least two sessions to compare them here.',
    },
    caveats: {
      title: 'Reading caveats',
      unknown: 'Caveat reported by the server ({{code}}).',
      codes: {
        setup_not_declared_a: 'Session A: placement not declared.',
        setup_not_declared_b: 'Session B: placement not declared.',
        no_applicable_calibration_a:
          'Session A: no applicable calibration (values not expressed in % MVC).',
        no_applicable_calibration_b:
          'Session B: no applicable calibration (values not expressed in % MVC).',
        device_model_mismatch: 'Different device models between the two sessions.',
      },
    },
    progress: {
      emptyTitle: 'Not enough data',
      emptyMessage:
        'No analysed session in this period for this indicator: widen the period or change indicator.',
      artifact: 'Artifact',
    },
    balance: {
      title: 'Left / right balance',
      conditionsTitle: 'Measurement conditions',
      conditions: {
        setupDeclared: 'Placement declared',
        setupDetailed: 'Detailed placement',
        mvcCalibration: 'Applicable MVC calibration (2 sides)',
        sidesCovered: 'Sides measured: L and R',
      },
      conditionOk: 'Met',
      conditionMissing: 'Missing',
      notComparableTitle: 'No conclusion possible',
      notComparableMessage:
        'Without detailed placement and applicable MVC calibration for both sides, the left/right difference is inconclusive: only caveats are presented.',
      left: 'Left',
      right: 'Right',
      asymmetry: 'L/R diff',
    },
  },

  /** "Reports" screen + generation from session detail (F17). */
  reports: {
    title: 'Reports',
    subtitle: 'Generated session reports (JSON, CSV, PDF).',
    empty: 'No report yet',
    emptyMessage: 'Generate a report from a completed and analysed session detail.',
    download: 'Download',
    downloadFailed: 'Download failed. Please retry.',
    failedMessage: 'Generation failed.',
    generating: 'Generating…',
    generateError: 'Generation failed. Please retry.',
    noAnalysis:
      'No analysis available for this session: run the analysis before generating a report.',
    status: {
      pending: 'Pending',
      processing: 'Processing',
      completed: 'Completed',
      failed: 'Failed',
    },
    format: {
      json: 'JSON',
      csv: 'CSV',
      pdf: 'PDF',
    },
  },

  /** "Notifications" screen (F18). */
  notifications: {
    unreadSummary_one: '{{n}} unread notification',
    unreadSummary_other: '{{n}} unread notifications',
    allRead: 'All caught up.',
    markAllRead: 'Mark all read',
    empty: 'No notification',
    emptyMessage: 'Analyses, shares and weigh-in reminders will appear here.',
  },

  /** "Security" screen: password change. */
  security: {
    oldPassword: 'Current password',
    newPassword: 'New password',
    confirmPassword: 'Confirm new password',
    changePassword: 'Change password',
    changed: 'Password changed.',
    oldRequired: 'Current password is required.',
    newTooShort: 'New password must be at least 8 characters.',
    mismatch: 'Passwords do not match.',
  },

  /** "Account" group screens. */
  account: {
    /** Athlete profile (F07). */
    profile: {
      dateOfBirth: 'Date of birth',
      sex: 'Sex',
      height: 'Height (cm)',
      weight: 'Weight (kg)',
      dominantSide: 'Dominant side',
      sport: 'Sport',
      notes: 'Notes',
      notSet: 'Not set',
      female: 'Female',
      male: 'Male',
      nonBinary: 'Non-binary',
      left: 'Left',
      right: 'Right',
      save: 'Save',
      saved: 'Profile saved.',
      errors: {
        date: 'Invalid date (expected format: YYYY-MM-DD).',
        heightRange: 'Height between {{min}} and {{max}} cm.',
        weightRange: 'Weight between {{min}} and {{max}} kg.',
      },
    },

    /** Data sharing (F07). */
    sharing: {
      subtitle: 'Share your data with coaches and teams.',
      tabGranted: 'My shares',
      tabReceived: 'Invitations',
      emailNotVerified:
        'Data sharing is unavailable until your email address is confirmed.',
      create: 'New share',
      createGrant: 'Create share',
      granteeType: 'Recipient',
      coach: 'Coach',
      team: 'Team',
      selectCoach: 'Choose a coach',
      selectTeam: 'Choose a team',
      scopesLabel: 'Granted access',
      expiresAtLabel: 'Expiry date (optional)',
      expiresAt: 'Expires on {{date}}',
      noExpiry: 'No expiry',
      unknownAthlete: 'Athlete',
      from: 'Invitation from {{name}}',
      revoke: 'Revoke',
      revokeTitle: 'Revoke this share?',
      revokeMessage:
        'The recipient will no longer have access to your data. This action is immediate and permanent.',
      accept: 'Accept',
      deny: 'Decline',
      denyTitle: 'Decline this invitation?',
      denyMessage: 'The athlete will no longer be able to share data with you.',
      emptyGranted: 'No share yet',
      emptyGrantedMessage:
        'Share your data with a coach or a team so they can track your progress.',
      emptyReceived: 'No invitation',
      emptyReceivedMessage: 'Athlete invitations will appear here when sent.',
      status: {
        pending: 'Pending',
        active: 'Active',
        revoked: 'Revoked',
        expired: 'Expired',
        denied: 'Denied',
      },
      scopes: {
        sessionsRead: 'Read sessions',
        sessionsWrite: 'Create / edit sessions',
        analyticsRead: 'Read analysis results',
        reportsRead: 'Read reports',
        devicesRead: 'Read sensors',
        setupsRead: 'Read setups',
        setupsWrite: 'Create / edit setups',
      },
    },

    /** Teams. */
    teams: {
      subtitle: 'Your teams and their members.',
      create: 'New team',
      nameLabel: 'Team name',
      namePlaceholder: 'E.g. : Elite Cycling',
      empty: 'No team yet',
      emptyMessage: 'Create a team to share your data with several people at once.',
      emptyMembers: 'No member',
      youAreOwner: 'You are the owner',
      memberCount_one: '{{n}} member',
      memberCount_other: '{{n}} members',
      pendingJoin: 'You have a pending membership for this team.',
      accept: 'Accept',
      inviteLabel: 'Invite a member',
      searchPlaceholder: 'First name, last name or email…',
      noResults: 'No user matches this search.',
      invite: 'Invite',
      inviteRole: 'Granted role',
      roleCoach: 'Coach',
      roleAthlete: 'Athlete',
      remove: 'Remove',
      removeTitle: 'Remove this member?',
      removeMessage: '{{email}} will no longer have access to this team.',
      delete: 'Delete team',
      deleteTitle: 'Delete this team?',
      deleteMessage:
        'The team and all its memberships will be deleted. This action is irreversible.',
      roles: {
        owner: 'Owner',
        coach: 'Coach',
        athlete: 'Athlete',
      },
      statuses: {
        pending: 'Pending',
        active: 'Active',
        removed: 'Removed',
      },
    },

    /** Subscription. */
    billing: {
      loadError: 'Unable to load your subscription right now.',
      statusActive: 'Active',
      statusCancelling: 'Cancelling',
      statusFree: 'Free plan',
      renewsAt: 'Renews on {{date}}',
      unlimited: 'Unlimited',
      resume: 'Resume subscription',
      cancel: 'Cancel subscription',
      monthly: 'Monthly',
      annual: 'Annual',
      currentPlan: 'Current plan',
      subscribe: 'Choose this plan',
      notConfigured:
        'Payment is not configured yet: subscribing is temporarily unavailable.',
      quotas: {
        athletes: 'Athletes',
        sessions: 'Sessions this month',
        storage: 'Storage',
      },
    },

    /** Connected devices (F06). */
    clients: {
      subtitle: 'Applications allowed to access your account.',
      empty: 'No connected application',
      emptyMessage:
        'The PC module and mobile apps will appear here after their first connection.',
      lastActivity: 'Last activity: {{date}}',
      revoke: 'Revoke',
      revokeTitle: 'Revoke this application?',
      revokeMessage:
        '“{{name}}” will no longer access your account. To reconnect, it must request a new activation code.',
      status: {
        pending: 'Pending',
        approved: 'Approved',
        denied: 'Denied',
        expired: 'Expired',
        consumed: 'Consumed',
      },
    },
  },

  /** Generative AI coach (F23) — local model, versioned consent. */
  coachAi: {
    description:
      'Ask questions, debrief sessions and generate programs — from your own data, by a local model.',
    loadError: 'Unable to load. Check your connection.',
    gates: {
      notConfiguredTitle: 'AI Coach unavailable',
      notConfiguredMessage:
        'The artificial intelligence service is not configured on this instance. Contact your administrator.',
      noProfileTitle: 'No athlete profile',
      noProfileMessage: 'Create an athlete profile to chat with the AI Coach.',
      pendingProposal: 'An AI Coach proposal is waiting for your decision.',
      openConversation: 'Open the conversation',
    },
    consent: {
      title: 'Before you start',
      description:
        'The AI Coach sends your training data to a language model running on this server: no data leaves the instance. By continuing, you accept that the following categories are transmitted to it:',
      provider: 'Provider: {{provider}} — local execution, no third-party sharing.',
      categoriesTitle: 'Data transmitted to the model',
      versionNote:
        'Versioned disclosure {{version}}. Any change requires a new acceptance.',
      disclaimer:
        'The AI Coach is an analysis tool: its answers are indicative and do not replace a healthcare professional or medical follow-up.',
      accept: 'I accept',
    },
    disclosure: {
      categories: {
        profile: 'Profile',
        training: 'Training history',
        insights: 'Session insights',
        session: 'Last session',
        bodyweight: 'Body weight',
        measurements: 'Measurements',
        workouts: 'Training plans',
        exercises: 'Exercise library',
        conversation: 'Conversation history',
        meta: 'Technical context',
      },
    },
    errors: {
      notConfigured: 'The AI Coach is not configured on this instance.',
      consentRequired: 'Your consent is required before using the AI Coach.',
      busy: 'A request is already in progress — wait for it to finish.',
      capReached: 'Daily quota reached — try again tomorrow.',
      ownerOnly: 'Only the profile owner can apply or undo a proposal.',
      notFound: 'Item not found.',
      notPending: 'This proposal is no longer pending.',
      stale: 'This proposal is stale — generate a new one.',
      noWorkouts: 'No training plan visible to review yet.',
      notUndoable: 'This application can no longer be undone.',
      validation: 'The submitted data is invalid.',
      consentVersion: 'The disclosure version changed — read and accept again.',
      messageTooLong: 'Your message is too long.',
      payloadTooLarge: 'Your data exceeds the maximum size transmissible to the model.',
      generic: 'An error occurred. Please retry.',
    },
    jobErrors: {
      title: 'Processing failed',
      truncated: 'The model response was truncated — retry the request.',
      validationFailed: 'The model response failed validation — retry the request.',
      unavailable: 'The AI service is temporarily unreachable — retry later.',
      timeout: 'The model did not respond in time — retry.',
      payloadTooLarge: 'Your data exceeds the maximum size transmissible to the model.',
      generic: 'Processing failed — retry the request.',
      retryHint: 'Code: {{code}}. Your data is unaffected.',
    },
    refusal: {
      title: 'Medical request',
      medical:
        'I cannot advise you on pain or a health issue: please consult a healthcare professional. I can however analyze your trainings outside any medical context.',
    },
    message: {
      sources: 'Data used',
    },
    working: 'The model is analyzing your data…',
    thread: {
      emptyTitle: 'Welcome to the AI Coach',
      emptyMessage:
        'Ask a question about your trainings, debrief a session or generate a program.',
    },
    cap: {
      used: '{{used}}/{{limit}} requests today',
    },
    fixtureBadge: 'Demo mode (predefined answers)',
    input: {
      placeholder: 'Ask your question…',
      consentPlaceholder: 'Accept the disclosure to chat.',
      send: 'Send',
    },
    actions: {
      debrief: 'Session debrief',
      plan: 'Generate a program',
      review: 'Review my plan',
    },
    disclaimer:
      'The AI Coach relies on your training data and a local model: indicative answers, no medical interpretation, no performance promise.',
    conversations: {
      title: 'Conversations',
      switch: 'Conversations',
      new: 'New conversation',
      delete: 'Delete the conversation',
      deleteTitle: 'Delete this conversation?',
      deleteMessage:
        'The thread will be permanently deleted (audited server-side).',
    },
    userKinds: {
      ask: 'Question',
      debrief: 'Session debrief',
      plan: 'Program request',
      review: 'Plan review',
    },
    intake: {
      title: 'Generate a program',
      goalLabel: 'Goal',
      goalPlaceholder: 'Ex.: strengthen the lower body, improve endurance…',
      goalRequired: 'Describe your goal.',
      experienceLabel: 'Experience',
      experiences: {
        beginner: 'Beginner',
        intermediate: 'Intermediate',
        advanced: 'Advanced',
      },
      daysLabel: 'Days / week',
      daysRange: 'Between {{min}} and {{max}} days.',
      minutesLabel: 'Minutes / session',
      minutesRange: 'Between {{min}} and {{max}} minutes.',
      limitsLabel: 'Limits (optional)',
      limitsPlaceholder: 'Ex.: fragile right knee, no heavy dumbbells…',
      submit: 'Generate',
    },
    debrief: {
      score: 'Score: {{score}}/10',
    },
    review: {
      dialogTitle: 'Review my plan',
      dialogPlaceholder:
        'Ex.: replace the squat with the hack squat in session A, set 80 kg on the bench press…',
      cardTitle: 'Plan review',
      noChanges: 'No change proposed — your plan is consistent as is.',
      fieldSets: 'sets',
      fieldReps: 'reps',
      fieldWeight: 'weight',
      changeTypes: {
        swap_exercise: 'Exercise replacement',
        set_sets: 'Sets adjustment',
        set_reps: 'Reps adjustment',
        set_seconds: 'Duration adjustment',
        set_weight: 'Weight adjustment',
        set_rest: 'Rest adjustment',
        add_exercise: 'Exercise addition',
        remove_exercise: 'Exercise removal',
        reorder_exercises: 'Reordering',
        rename_workout: 'Plan renaming',
        set_notes: 'Session note',
        delete_workout: 'Plan deletion',
        unknown: 'Change',
      },
    },
    refine: {
      dialogTitle: 'Refine the proposal',
      dialogPlaceholder: 'Ex.: keep the same volume but switch everything to dumbbells…',
    },
    proposal: {
      kinds: {
        plan: 'Proposed program',
        review: 'Proposed changes',
      },
      untitledPlan: 'Program',
      statuses: {
        pending: 'Pending',
        accepted: 'Applied',
        dismissed: 'Dismissed',
        stale: 'Stale',
      },
      apply: 'Apply',
      undo: 'Undo application',
      dismiss: 'Dismiss',
      refine: 'Refine',
      openProposal: 'View the proposal',
      expiresAt: 'Valid until {{date}}',
      weekTitle: 'Typical week',
      progression: 'Progression',
      exercisePending: 'Exercise…',
      ownerOnlyHint: 'Application reserved for the profile owner.',
    },
    weekdays: {
      monday: 'Mon',
      tuesday: 'Tue',
      wednesday: 'Wed',
      thursday: 'Thu',
      friday: 'Fri',
      saturday: 'Sat',
      sunday: 'Sun',
    },
  },

  /** Coach space (F16). */
  coach: {
    subtitle: 'Athletes who granted you access to their data.',
    subscriptionRequired: 'Coach subscription required',
    subscriptionRequiredMessage:
      'Your coach profile is not active: subscribe to a Coach plan to follow athletes.',
    viewBilling: 'View subscription',
    loadError: 'Unable to load. Check your connection.',
    coachProfile: 'Coach profile',
    myAthletes: 'My athletes',
    noAthletes: 'No athlete followed',
    noAthletesMessage:
      'Athletes sharing their data with you will appear here, with their recent activity.',
    unknownAthlete: 'Unknown athlete',
    pendingTitle: 'Pending invitations',
    accept: 'Accept',
    deny: 'Deny',
    acceptTitle: 'Accept this invitation?',
    acceptMessage: '"{{name}}" will be able to view the data requested, within the granted scopes.',
    denyTitle: 'Deny this invitation?',
    denyMessage: '"{{name}}" will not get access to your data.',
    attention: '{{n}} to watch',
    sessionsRange: 'Sessions (7/30/90 d)',
    noLastSession: 'No session',
    alertsNone: 'None',
    searchPlaceholder: 'Search an athlete…',
    filterLabel: 'Access type',
    filterAll: 'All accesses',
    filterDirect: 'Direct share',
    filterTeam: 'Via a team',
    filterAlerts: 'With alerts',
    noMatches: 'No athlete matches these filters.',
    groupDirect: 'Direct shares',
    groupTeam: 'Team "{{name}}"',
    teamGrant: 'Team "{{name}}"',
    directGrant: 'Direct share',
    expiryNever: 'No expiry',
    expiresOn: 'Expires on {{date}}',
    lastSession: 'Last session',
    summaryUnavailable: 'Activity unavailable',
    /** Multi-athlete comparison (mirror of frontend `coachSpace.compare`). */
    compare: {
      entry: 'Compare athletes',
      entryDescription: 'Common metrics, series by series — no ranking between athletes.',
      title: 'Athlete comparison',
      description:
        'Chosen metrics for several athletes, with the caveats of each measurement series.',
      selectAthletes: 'Athletes to compare',
      noAthleteSelected: 'Select at least two athletes to compare.',
      metricLabel: 'Metric',
      latestValue: 'Latest value:',
      baselineDate: 'Reference: {{date}}',
      sessionsCount: '{{n}} analyzed session(s)',
      balanceComparable: 'Measurable balance',
      balanceNotComparable: 'Not comparable balance',
      noRankingTitle: 'No ranking',
      noRankingMessage:
        'Athletes are not ranked: without identical setups and calibrations, a numeric comparison between them would be misleading. Each value remains readable within its own series.',
      crossCaveat:
        'Cross-athlete comparison: measurement conditions (placement, calibration) may differ from one athlete to another.',
    },
    /** Coach profile: activation (POST) and edit (PATCH, owner only). */
    profile: {
      edit: 'Edit',
      editTitle: 'Coach profile',
      editDescription: 'Your card in the coaches directory.',
      activateTitle: 'Activate your coach profile',
      activateMessage:
        'Create your card to be found by athletes and receive their data shares.',
      activateButton: 'Activate my coach profile',
      activeBadge: 'Active profile',
      save: 'Save',
      saving: 'Saving…',
      form: {
        organizationLabel: 'Organization',
        organizationPlaceholder: 'e.g. Performance Studio',
        bioLabel: 'Bio',
        bioPlaceholder: 'Describe your practice and approach…',
      },
      errors: {
        conflict: 'A coach profile already exists for your account.',
        forbidden: 'Only the owner can update this profile.',
        subscriptionRequired:
          'An active Coach subscription is required to use your coach profile.',
        generic: 'Unable to save. Check your connection.',
      },
    },
    /** Athlete detail for the coach (F16, mirrors `coachSpace.detail`). */
    detail: {
      banner: 'You are viewing {{name}}’s data — this belongs to another user.',
      accessLevel: 'Access level',
      noGrantFound: 'No active share matches this athlete.',
      revokedTitle: 'Access unavailable',
      revokedMessage:
        'The share with this athlete may have been revoked or expired. Go back to your coach dashboard.',
      backToDashboard: 'Back to the dashboard',
      shortcutsTitle: 'Shortcuts',
      sessions: {
        title: 'Sessions',
        description: 'Filterable session list and full detail (signals, analytics).',
      },
      progression: {
        title: 'Progression',
        description: 'Metric evolution session by session.',
      },
      balance: {
        title: 'Left/right balance',
        description: 'Left/right averages and measurement conditions.',
      },
      reports: {
        title: 'Reports',
        description: 'Summary views to prepare feedback for the athlete.',
      },
      reportsSectionTitle: 'Reports & exports',
      latestSessionLabel: 'Latest completed session',
      noCompletedSession:
        'No completed session for this athlete yet: reports and exports will appear after the first one.',
      missingScope: 'Requires the “{{scope}}” right, not granted by this share.',
    },
  },

  /** Sensor-free CSV import (F17). */
  imports: {
    subtitle: 'Import a CSV file without a sensor to create a session.',
    formatError: 'Import format unavailable. Check your connection.',
    step1Description: 'CSV file ({{ext}}, {{max}} maximum).',
    pickFile: 'Choose a file',
    file: {
      extensionError: 'Expected file: {{ext}}.',
      tooLarge: 'File too large ({{max}} maximum).',
      noTimestamp: 'No timestamp column recognized in the header.',
      readError: 'Unable to read the file.',
    },
    step2Description: 'Timestamp column: {{timestamp}}. Map each data column.',
    form: {
      device: 'Sensor (optional)',
      noDevice: 'No sensor',
      setup: 'Placement (optional)',
      noSetup: 'Undeclared placement',
      sampleRate: 'Rate (Hz)',
      units: 'Units',
      dataType: 'Signal type',
      channels: 'Columns → channels',
      sampleRateRequired: 'Rate required (positive number).',
      dataTypeRequired: 'Signal type required.',
      channelRequired: 'Each column must map to a channel number.',
      channelUnique: 'Two columns cannot map to the same channel.',
    },
    submit: 'Start import',
    jobLabel: 'Import job',
    processing: 'Processing…',
    sessionCreated: 'Session created: {{id}}…',
    another: 'Import another file',
    status: {
      pending: 'Pending',
      processing: 'Processing',
      completed: 'Completed',
      failed: 'Failed',
    },
  },

  /** Module activation via device code (F06). */
  activate: {
    subtitle: 'Enter the code displayed by the app to grant it access to your account.',
    codeLabel: 'Activation code',
    clientKnown: 'Allow {{name}}?',
    clientMeta: '{{type}} · v{{version}}',
    clientTypePcAgent: 'PC module',
    clientTypeMobile: 'Mobile app',
    clientUnknown: 'An app is requesting access to your account.',
    approve: 'Allow',
    deny: 'Deny',
    successTitle: 'App allowed',
    successMessage: 'The app can now connect to your account.',
    deniedTitle: 'Request denied',
    deniedMessage: 'The app was not allowed. You can activate another one.',
    another: 'Allow another app',
    errors: {
      rateLimited: 'Too many attempts. Please wait a moment.',
      conflict: 'This code has already been used or does not exist.',
    },
  },

  /** "Privacy" group screens (F20). */
  privacy: {
    /** Access history (audit log). */
    history: {
      subtitle: 'Who accessed which data, and when.',
      allActors: 'All actors',
      myActors: 'My access',
      globalLabel: 'Include all events',
      empty: 'No event',
      emptyMessage: 'The access log fills up as soon as data is viewed or modified.',
    },

    /** Consents. */
    consents: {
      subtitle: 'Accept the current versions of the legal documents.',
      requiredSection: 'Required documents',
      mineSection: 'My consents',
      accept: 'Accept',
      acceptedBadge: 'Accepted',
      empty: 'No consent recorded yet.',
      version: 'Version {{version}}',
      acceptedAt: 'Accepted on {{date}}',
      documentTitles: {
        terms: 'Terms of use',
        privacy: 'Privacy policy',
      },
    },

    /** GDPR export. */
    export: {
      subtitle:
        'Request a complete archive of your data: profile, sessions, shares, consents and access log.',
      includeAudit: 'Include my audit trail',
      includeAuditHint: 'The archive also contains your access history (security and traceability).',
      request: 'Export my data',
      jobLabel: 'Request tracking',
      download: 'Download the archive',
      downloadFailed: 'Download failed. Please retry.',
      status: {
        pending: 'Pending',
        processing: 'Generating',
        completed: 'Completed',
        failed: 'Failed',
      },
    },

    /** Account deletion (irreversible). */
    delete: {
      subtitle: 'Deletes and anonymizes your account. Permanent action.',
      warning:
        'Your account is deactivated, your shares revoked and your personal data anonymized. This action is irreversible.',
      passwordLabel: 'Password',
      confirmationLabel: 'Confirmation word',
      deleteButton: 'Delete permanently',
      dialogTitle: 'Delete the account permanently?',
      dialogMessage:
        'This action is irreversible: account deactivated, shares revoked, personal data anonymized.',
      confirmButton: 'Delete permanently',
      errors: {
        password: 'Password is required (8 characters minimum).',
        confirmation: 'The confirmation word is incorrect.',
        server: 'Deletion failed. Please retry.',
      },
    },
  },
};