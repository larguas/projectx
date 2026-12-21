// Pack partagé i18n — revue humaine obligatoire (frontend/docs/F25-i18n-multilingue.md). Source : frontend/src/i18n/en + mobile/src/i18n/locales/en — INSIGHTS (en).
export const insights = {
    title: 'Insights',
    description:
        'Structured reading of the session: muscles, movement, fatigue indicator, left/right balance and progression.',
    algorithmVersion: 'Algorithm version {{version}}',
    side: {
        left: 'Left',
        right: 'Right',
    },
    sufficiency: {
        sufficient: 'Sufficient data',
        limited: 'Limited data',
        insufficient: 'Insufficient data',
    },
    insufficientMessage:
        'There is not enough data to compute this indicator. No interpretation is possible.',
    errors: {
        notCompleted:
            'The session is not completed yet: insights will be available once the analysis is done.',
        noRun: 'No analysis available for this session: insights cannot be computed.',
    },
    cards: {
        muscle: {
            title: 'Muscle activity',
            summary: 'The three most active channels of the session, by mean RMS.',
            noMuscleDeclared: 'Undeclared muscle',
            share: '{{value}} % of the top 3 total',
        },
        movement: {
            title: 'Movement',
            summary: 'Repetitions and IMU norms over the session.',
            repetitionCount: 'Number of repetitions',
            angularSpeedMean: 'Mean angular speed',
            accelNormMean: 'Mean acceleration norm',
            duration: 'Duration (s)',
        },
        fatigue: {
            title: 'Fatigue indicator',
            summary:
                'Indirect indicator based on the median frequency drift between the first and second half of the session — it is not a physiological measurement.',
            drift: 'Median frequency drift',
            directionLabel: 'Drift direction',
            windowsUsed: 'Windows analyzed (per half)',
            direction: {
                increase: 'Upward drift',
                decrease: 'Downward drift',
                stable: 'Stable',
            },
        },
        balance: {
            title: 'Left/right balance',
            summary: 'Left/right comparison of the muscles in the declared setup.',
            left: 'Left',
            right: 'Right',
            diff: 'Difference',
            notComparable:
                'This session does not allow comparing both sides. No numeric difference is presented.',
        },
        progress: {
            title: 'Progression vs previous session',
            summary: 'Comparability with the most recent analyzed session.',
            level: 'Comparability',
            noPrevious: 'No previous analyzed session to compare against.',
            reasonsTitle: 'Reasons',
        },
    },
    caveats: {
        setup_not_declared: 'No declared setup: comparative analyses are limited.',
        no_applicable_calibration: 'No applicable calibration: values not expressed in % MVC.',
        low_signal_quality: 'Signal quality degraded over part of the session.',
        artifact_sessions_present:
            'Session(s) marked as “artifact”: excluded from the curve, to be considered with caution.',
        insufficient_windows: 'Not enough time windows to compute this indicator.',
        setup_not_detailed: 'Placement not detailed: positions and distances not declared.',
        one_side_only: 'Only one side measured: left/right difference cannot be computed.',
        no_previous_session: 'No previous analyzed session to compare against.',
        setup_not_declared_a: 'Session A: no declared placement.',
        setup_not_declared_b: 'Session B: no declared placement.',
        no_applicable_calibration_a:
            'Session A: no applicable calibration (values not expressed in % MVC).',
        no_applicable_calibration_b:
            'Session B: no applicable calibration (values not expressed in % MVC).',
        device_model_mismatch: 'Different device models between the two sessions.',
        no_analyzed_session: 'No analyzed session over this period.',
        unknown: 'Caveat reported by the server ({{code}}).',
    },
    assistant: {
        title: 'Assistant',
        description:
            'Ask a question about your training data: structured answers, never free text.',
        disclaimer:
            'This assistant helps you read your measurements. It does not provide medical advice.',
        privacyReminder: 'You are asking about {{name}}’s data, not your own.',
        placeholder: 'Ask a question about your training…',
        submit: 'Ask the question',
        suggestionsTitle: 'Suggested questions',
        suggestion: {
            muscle_load: 'Which muscles were the most active?',
            activity_evolution: 'How has my activity changed?',
            fatigue_trend: 'What is my current fatigue?',
            left_right_balance: 'Is my left/right balance good?',
            general: 'Summarize my last analyzed session',
        },
        context: {
            label: 'Question context',
            session: 'This session',
            period: 'Last 30 days',
        },
        thinking: 'Analyzing your question…',
        error: 'Your question could not be processed.',
        retry: 'Retry',
        unsupported:
            'I only answer questions about your training data (muscles, activity, fatigue indicator, left/right balance).',
        medicalRefusal:
            'I cannot answer health or medical questions. I help you read your measurements — for any medical concern, please consult a healthcare professional.',
        sourcesTitle: 'Data sources',
        source: {
            session: 'Session',
            insights: 'Insights',
            progress: 'Progression',
            balance: 'Balance',
            muscles: 'Muscles',
            fatigue: 'Fatigue indicator',
            unknown: '{{source}}',
        },
        answers: {
            muscleLoad: 'Most active muscles',
            activityEvolution: 'Activity evolution',
            firstValue: 'First value',
            lastValue: 'Last value',
            delta: 'Change',
            pointsCount: 'Analyzed sessions: {{count}}',
            fatigueTrend: 'Fatigue trend (indirect indicator)',
            balance: 'Left/right balance',
            balancePeriod: 'Period: from {{start}} to {{end}}',
            general: 'Summary of the last analyzed session',
        },
    },
}
