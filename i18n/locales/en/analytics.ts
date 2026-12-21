// Pack partagé i18n — revue humaine obligatoire (frontend/docs/F25-i18n-multilingue.md). Source : frontend/src/i18n/en + mobile/src/i18n/locales/en — ANALYTICS (en).
export const analytics = {
    side: {
        left: 'Left',
        right: 'Right',
    },
    imuLabel: 'IMU',
    header: {
        algorithmVersion: 'Algorithm v{{version}}',
        processedAt: 'Processed on {{date}}',
    },
    runSelector: {
        ariaLabel: 'Pick an analysis from the history',
        pinned: 'Pinned',
        triggerAuto: 'automatic',
        triggerUser: 'manual reprocess',
    },
    running: {
        title: 'Analysis running…',
        message:
            'The session is being processed. Metrics will appear as soon as it finishes; you can follow the state from this tab.',
    },
    pending: {
        title: 'Analysis pending…',
        message: 'The session has been recorded: processing starts shortly.',
    },
    failed: {
        title: 'Analysis failed',
        defaultMessage:
            'Processing the session failed with no specific message. You can re-run the reprocessing.',
        retry: 'Re-run the reprocessing',
    },
    noRuns: {
        title: 'No analysis for this session',
        message:
            'This session has not produced any analysis results yet (incomplete or unprocessed session).',
    },
    loadingTitle: 'Loading analytics…',
    metrics: {
        rms: {
            label: 'RMS',
            description: 'Root mean square — overall amplitude of the muscle activity.',
        },
        mav: {
            label: 'MAV',
            description: 'Mean absolute value — average signal amplitude over the session.',
        },
        iemg: {
            label: 'iEMG',
            description:
                'Integrated EMG — activity accumulated over time, sensitive to activation volume.',
        },
        peak: {
            label: 'Peak',
            description: 'Maximum peak amplitude reached during the session.',
        },
        mean_frequency: {
            label: 'Mean frequency',
            description: 'Mean frequency of the signal spectrum.',
        },
        median_frequency: {
            label: 'Median frequency',
            description:
                'Indirect indicator often tracked to observe fatigue; it is not a physiological measurement.',
        },
        zero_crossing: {
            label: 'Zero crossing',
            description: 'Number of zero crossings per second — related to signal frequency.',
        },
        waveform_length: {
            label: 'Waveform length',
            description:
                'Sum of absolute differences between consecutive samples — overall shape of the signal.',
        },
        active_duration: {
            label: 'Active duration',
            description: 'Total time during which this channel was active.',
        },
        activation_ratio: {
            label: 'Activation ratio',
            description: 'Share of the session during which the muscle was active.',
        },
        repetition_count: {
            label: 'Repetitions',
            description: 'Number of detected repetitions; manual annotations take priority.',
        },
    },
    quality: {
        title: 'Signal quality',
        score: 'Score {{score}}/100',
        good: 'Overall good signal quality.',
        degraded: 'Degraded quality over part of the session.',
        poor: 'Insufficient quality: metrics should be interpreted with care.',
        alertsTitle: 'Alerts',
        rangesTitle: 'Problematic ranges',
    },
    provenance: {
        trigger: 'Provenance',
        title: 'Processing provenance',
        description:
            'Parameters and context recorded by the server for this run — nothing is recomputed on the client.',
        algorithmVersion: 'Algorithm version',
        filters: 'Filtering',
        sampleRate: 'Sampling rate',
        deviceModel: 'Device model',
        calibration: 'Calibration',
        setup: 'Setup',
        protocolVersion: 'Protocol version',
        processedAt: 'Processing date',
        notAvailable: 'Not provided',
    },
    reprocess: {
        trigger: 'Reprocess',
        title: 'Reprocess the session',
        description: 'A new run is started with the parameters below; previous analyses are kept.',
        mvcWindowLabel: 'MVC sliding window (ms)',
        mvcWindowDescription:
            'Length of the window used for the MVC reference (server default: 500 ms).',
        errors: {
            mvcWindowRequired: 'Enter a duration in milliseconds.',
            mvcWindowInt: 'Whole number expected.',
            mvcWindowMin: 'Minimum: 100 ms.',
            mvcWindowMax: 'Maximum: 2000 ms.',
        },
        submit: 'Start reprocessing',
        submitting: 'Starting…',
        success: 'Reprocessing started.',
    },
    table: {
        title: 'Detailed metrics',
        exportCsv: 'Export CSV',
        channel: 'Muscle / side',
        metric: 'Metric',
        value: 'Value',
        unit: 'Unit',
        mvc: '% MVC',
    },
    caveats: {
        setup_not_declared: 'No declared setup: comparative analyses are limited.',
        no_applicable_calibration: 'No applicable calibration: values not expressed in % MVC.',
        low_signal_quality: 'Signal quality degraded over part of the session.',
        bandpass_disabled:
            'Bandpass disabled: sampling rate too low for the default filter — spectral features not computed.',
        unknown: 'Caveat reported by the server ({{code}}).',
    },
}
