// Brouillon i18n (LLM) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Source : i18n/locales/en — ANALYTICS (es).
export const analytics = {
    side: {
        left: 'Izquierda',
        right: 'Derecha',
    },
    imuLabel: 'IMU',
    header: {
        algorithmVersion: 'Algoritmo v{{version}}',
        processedAt: 'Procesado el {{date}}',
    },
    runSelector: {
        ariaLabel: 'Elige un análisis del historial',
        pinned: 'Fijado',
        triggerAuto: 'automático',
        triggerUser: 'reprocesamiento manual',
    },
    running: {
        title: 'Análisis en curso…',
        message:
            'El procesamiento de la sesión está en curso. Los indicadores aparecerán en cuanto termine; puedes seguir el estado desde esta pestaña.',
    },
    pending: {
        title: 'Análisis en espera…',
        message: 'La sesión se ha grabado: el procesamiento comenzará en breve.',
    },
    failed: {
        title: 'Análisis fallido',
        defaultMessage:
            'El procesamiento de la sesión ha fallado sin un mensaje concreto. Puedes volver a lanzar el reprocesamiento.',
        retry: 'Volver a lanzar el reprocesamiento',
    },
    noRuns: {
        title: 'Ningún análisis para esta sesión',
        message:
            'Esta sesión aún no ha producido resultados de análisis (sesión incompleta o no procesada).',
    },
    loadingTitle: 'Cargando análisis…',
    metrics: {
        rms: {
            label: 'RMS',
            description: 'Raíz de la media cuadrática — amplitud global de la actividad muscular.',
        },
        mav: {
            label: 'MAV',
            description: 'Valor absoluto medio — amplitud media de la señal durante la sesión.',
        },
        iemg: {
            label: 'iEMG',
            description:
                'EMG integrada — actividad acumulada a lo largo del tiempo, sensible al volumen de activación.',
        },
        peak: {
            label: 'Peak',
            description: 'Amplitud de pico máxima alcanzada durante la sesión.',
        },
        mean_frequency: {
            label: 'Frecuencia media',
            description: 'Frecuencia media del espectro de la señal.',
        },
        median_frequency: {
            label: 'Frecuencia mediana',
            description:
                'Indicador indirecto que a menudo se sigue para observar la fatiga; no es una medición fisiológica.',
        },
        zero_crossing: {
            label: 'Cruce por cero',
            description: 'Número de cruces por cero por segundo — relacionado con la frecuencia de la señal.',
        },
        waveform_length: {
            label: 'Longitud de onda',
            description:
                'Suma de las diferencias absolutas entre muestras consecutivas — forma global de la señal.',
        },
        active_duration: {
            label: 'Duración activa',
            description: 'Tiempo total durante el cual este canal estuvo activo.',
        },
        activation_ratio: {
            label: 'Ratio de activación',
            description: 'Proporción de la sesión durante la cual el músculo estuvo activo.',
        },
        repetition_count: {
            label: 'Repeticiones',
            description:
                'Número de repeticiones detectadas; las anotaciones manuales tienen prioridad.',
        },
    },
    quality: {
        title: 'Calidad de la señal',
        score: 'Puntuación {{score}}/100',
        good: 'Calidad de señal globalmente buena.',
        degraded: 'Calidad degradada en parte de la sesión.',
        poor: 'Calidad insuficiente: los indicadores deben interpretarse con cuidado.',
        alertsTitle: 'Alertas',
        rangesTitle: 'Rangos problemáticos',
    },
    provenance: {
        trigger: 'Trazabilidad',
        title: 'Trazabilidad del procesamiento',
        description:
            'Parámetros y contexto registrados por el servidor para esta ejecución — nada se recalcula en el cliente.',
        algorithmVersion: 'Versión del algoritmo',
        filters: 'Filtrado',
        sampleRate: 'Frecuencia de muestreo',
        deviceModel: 'Modelo de dispositivo',
        calibration: 'Calibración',
        setup: 'Colocación',
        protocolVersion: 'Versión del protocolo',
        processedAt: 'Fecha de procesamiento',
        notAvailable: 'No indicado',
    },
    reprocess: {
        trigger: 'Reprocesar',
        title: 'Reprocesar la sesión',
        description:
            'Se inicia una nueva ejecución con los parámetros siguientes; se conservan los análisis anteriores.',
        mvcWindowLabel: 'Ventana deslizante MVC (ms)',
        mvcWindowDescription:
            'Duración de la ventana utilizada para la referencia MVC (predeterminado del servidor: 500 ms).',
        errors: {
            mvcWindowRequired: 'Introduce una duración en milisegundos.',
            mvcWindowInt: 'Se esperaba un número entero.',
            mvcWindowMin: 'Mínimo: 100 ms.',
            mvcWindowMax: 'Máximo: 2000 ms.',
        },
        submit: 'Iniciar reprocesamiento',
        submitting: 'Iniciando…',
        success: 'Reprocesamiento iniciado.',
    },
    table: {
        title: 'Indicadores detallados',
        exportCsv: 'Exportar CSV',
        channel: 'Músculo / lado',
        metric: 'Indicador',
        value: 'Valor',
        unit: 'Unidad',
        mvc: '% MVC',
    },
    caveats: {
        setup_not_declared: 'Colocación no declarada: los análisis comparativos son limitados.',
        no_applicable_calibration: 'Ninguna calibración aplicable: valores no expresados en % MVC.',
        low_signal_quality: 'Calidad de la señal degradada en parte de la sesión.',
        bandpass_disabled:
            'Pasabanda desactivado: frecuencia de muestreo demasiado baja para el filtro predeterminado — características espectrales no calculadas.',
        unknown: 'Reserva señalada por el servidor ({{code}}).',
    },
}