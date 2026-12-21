// Brouillon i18n (LLM) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Source : i18n/locales/en — SIGNALS (es).
export const signals = {
    resize: {
        ariaLabel: 'Redimensionar la altura del gráfico',
    },
    resolution: {
        indicator: 'Vista decimada: mín/máx por píxel ({{count}} buckets)',
    },
    range: {
        duration: 'duración {{duration}}',
    },
    layers: {
        ariaLabel: 'Capas y canales a mostrar',
        all: 'Todos',
        none: 'Ninguno',
        overlay: 'Superponer canales',
        normalize: 'Normalizar el eje (÷ máx por canal)',
        normalizeWarning:
            'Las amplitudes pasan a ser comparables entre canales; los valores absolutos ya no se representan.',
    },
    dataTypes: {
        emg_raw: 'EMG bruta',
        emg_rectified: 'EMG rectificada',
        emg_envelope: 'Envolvente EMG',
        imu_accel: 'Aceleración (IMU)',
        imu_gyro: 'Giroscopio (IMU)',
    },
    annotations: {
        title: 'Anotaciones',
        set_start: 'Inicio de serie',
        set_end: 'Fin de serie',
        rep_start: 'Inicio de repetición',
        rep_end: 'Fin de repetición',
        note: 'Nota',
        artifact: 'Artefacto',
        sync_pulse: 'Pulso de sincronización',
    },
    states: {
        refreshing: 'Actualizando señales…',
        notCompletedTitle: 'Señales no disponibles',
        notCompletedMessage:
            'Las señales se muestran durante la grabación y una vez completada la sesión. Esta sesión no tiene una grabación utilizable (creada, cancelada o fallida).',
        noDataTitle: 'No hay señales grabadas',
        noDataMessage: 'Esta sesión no contiene flujos de datos que mostrar.',
        channelUnavailable: 'Datos no disponibles para este canal.',
        waitingFirstDataTitle: 'Esperando los primeros bloques…',
        waitingFirstDataMessage:
            'La señal aparecerá aquí en cuanto se reciban datos durante la grabación.',
    },
    plot: {
        ariaLabel:
            'Gráfico de la señal {{label}} — flechas: mover el cursor, rueda del ratón o +/−: hacer zoom, Mayús + arrastrar: desplazar la ventana, doble clic o Escape: restablecer',
    },
    minimap: {
        ariaLabel:
            'Vista general de la sesión — flechas: mover la ventana, +/−: hacer zoom, Inicio/Fin: inicio o fin, Escape: toda la sesión',
    },
    export: {
        button: 'Exportar como PNG',
    },
    devices: {
        title: 'Alineación multi-dispositivo (desplazamientos de reloj)',
        offset: '{{name}}: {{offset}} ms',
    },
    summary: {
        label: 'Resumen de las señales mostradas',
        channel:
            '{{label}}: mínimo {{min}}, máximo {{max}}{{unitsPart}} durante {{duration}}.',
        unitsPart: ' ({{units}})',
    },
}