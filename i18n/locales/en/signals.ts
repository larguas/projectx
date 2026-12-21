// Pack partagé i18n — revue humaine obligatoire (frontend/docs/F25-i18n-multilingue.md). Source : frontend/src/i18n/en + mobile/src/i18n/locales/en — SIGNALS (en).
export const signals = {
    resize: {
        ariaLabel: 'Resize plot height',
    },
    resolution: {
        indicator: 'Decimated display: min/max per pixel ({{count}} buckets)',
    },
    range: {
        duration: 'duration {{duration}}',
    },
    layers: {
        ariaLabel: 'Layers and channels to display',
        all: 'All',
        none: 'None',
        overlay: 'Overlay channels',
        normalize: 'Normalize axis (÷ max per channel)',
        normalizeWarning:
            'Amplitudes become comparable across channels; absolute values are no longer represented.',
    },
    dataTypes: {
        emg_raw: 'Raw EMG',
        emg_rectified: 'Rectified EMG',
        emg_envelope: 'EMG envelope',
        imu_accel: 'Acceleration (IMU)',
        imu_gyro: 'Gyroscope (IMU)',
    },
    annotations: {
        title: 'Annotations',
        set_start: 'Set start',
        set_end: 'Set end',
        rep_start: 'Rep start',
        rep_end: 'Rep end',
        note: 'Note',
        artifact: 'Artifact',
        sync_pulse: 'Sync pulse',
    },
    states: {
        refreshing: 'Refreshing signals…',
        notCompletedTitle: 'Signals unavailable',
        notCompletedMessage:
            'Signals are shown during recording and once the session is complete. This session has no usable recording (created, cancelled, or failed).',
        noDataTitle: 'No recorded signals',
        noDataMessage: 'This session contains no data streams to display.',
        channelUnavailable: 'Data unavailable for this channel.',
        waitingFirstDataTitle: 'Waiting for the first blocks…',
        waitingFirstDataMessage:
            'The signal will appear here as soon as data is received during recording.',
    },
    plot: {
        ariaLabel:
            '{{label}} signal chart — arrow keys: move the cursor, mouse wheel or +/−: zoom, Shift + drag: pan the window, double-click or Escape: reset',
    },
    minimap: {
        ariaLabel:
            'Session overview — arrow keys: move the window, +/−: zoom, Home/End: start or end, Escape: whole session',
    },
    export: {
        button: 'Export as PNG',
    },
    devices: {
        title: 'Multi-device alignment (clock offsets)',
        offset: '{{name}}: {{offset}} ms',
    },
    summary: {
        label: 'Summary of displayed signals',
        channel:
            '{{label}}: minimum {{min}}, maximum {{max}}{{unitsPart}} over a duration of {{duration}}.',
        unitsPart: ' ({{units}})',
    },
}
