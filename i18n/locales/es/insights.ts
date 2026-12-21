// Brouillon i18n (LLM) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Source : i18n/locales/en — INSIGHTS (es).
export const insights = {
    title: 'Insights',
    description:
        'Lectura estructurada de la sesión: músculos, movimiento, indicador de fatiga, equilibrio izquierda/derecha y progresión.',
    algorithmVersion: 'Versión del algoritmo {{version}}',
    side: {
        left: 'Izquierda',
        right: 'Derecha',
    },
    sufficiency: {
        sufficient: 'Datos suficientes',
        limited: 'Datos limitados',
        insufficient: 'Datos insuficientes',
    },
    insufficientMessage:
        'No hay datos suficientes para calcular este indicador. No es posible ninguna interpretación.',
    errors: {
        notCompleted:
            'La sesión aún no está completada: los insights estarán disponibles cuando el análisis se haya realizado.',
        noRun: 'No hay ningún análisis disponible para esta sesión: los insights no se pueden calcular.',
    },
    cards: {
        muscle: {
            title: 'Actividad muscular',
            summary: 'Los tres canales más activos de la sesión, por RMS medio.',
            noMuscleDeclared: 'Músculo no declarado',
            share: '{{value}} % del total del top 3',
        },
        movement: {
            title: 'Movimiento',
            summary: 'Repeticiones y normas IMU de la sesión.',
            repetitionCount: 'Número de repeticiones',
            angularSpeedMean: 'Velocidad angular media',
            accelNormMean: 'Norma de aceleración media',
            duration: 'Duración (s)',
        },
        fatigue: {
            title: 'Indicador de fatiga',
            summary:
                'Indicador indirecto basado en la deriva de la frecuencia mediana entre la primera y la segunda mitad de la sesión — no es una medición fisiológica.',
            drift: 'Deriva de la frecuencia mediana',
            directionLabel: 'Dirección de la deriva',
            windowsUsed: 'Ventanas analizadas (por mitad)',
            direction: {
                increase: 'Deriva ascendente',
                decrease: 'Deriva descendente',
                stable: 'Estable',
            },
        },
        balance: {
            title: 'Equilibrio izquierda/derecha',
            summary: 'Comparación izquierda/derecha de los músculos de la colocación declarada.',
            left: 'Izquierda',
            right: 'Derecha',
            diff: 'Diferencia',
            notComparable:
                'Esta sesión no permite comparar ambos lados. No se presenta ninguna diferencia numérica.',
        },
        progress: {
            title: 'Progresión vs sesión anterior',
            summary: 'Comparabilidad con la sesión analizada más reciente.',
            level: 'Comparabilidad',
            noPrevious: 'No hay ninguna sesión analizada anterior a la que comparar.',
            reasonsTitle: 'Motivos',
        },
    },
    caveats: {
        setup_not_declared: 'Colocación no declarada: los análisis comparativos son limitados.',
        no_applicable_calibration: 'Ninguna calibración aplicable: valores no expresados en % MVC.',
        low_signal_quality: 'Calidad de la señal degradada en parte de la sesión.',
        artifact_sessions_present:
            'Sesión(es) marcadas como « artefacto »: excluidas de la curva, han de considerarse con cautela.',
        insufficient_windows: 'No hay suficientes ventanas temporales para calcular este indicador.',
        setup_not_detailed: 'Colocación no detallada: posiciones y distancias no declaradas.',
        one_side_only: 'Solo se ha medido un lado: la diferencia izquierda/derecha no se puede calcular.',
        no_previous_session: 'No hay ninguna sesión analizada anterior a la que comparar.',
        setup_not_declared_a: 'Sesión A: colocación no declarada.',
        setup_not_declared_b: 'Sesión B: colocación no declarada.',
        no_applicable_calibration_a:
            'Sesión A: ninguna calibración aplicable (valores no expresados en % MVC).',
        no_applicable_calibration_b:
            'Sesión B: ninguna calibración aplicable (valores no expresados en % MVC).',
        device_model_mismatch: 'Modelos de dispositivo diferentes entre las dos sesiones.',
        no_analyzed_session: 'Ninguna sesión analizada en este período.',
        unknown: 'Reserva señalada por el servidor ({{code}}).',
    },
    assistant: {
        title: 'Asistente',
        description:
            'Haz una pregunta sobre tus datos de entrenamiento: respuestas estructuradas, nunca texto libre.',
        disclaimer:
            'Este asistente te ayuda a leer tus medidas. No ofrece ningún consejo médico.',
        privacyReminder: 'Estás preguntando por los datos de {{name}}, no por los tuyos.',
        placeholder: 'Haz una pregunta sobre tu entrenamiento…',
        submit: 'Hacer la pregunta',
        suggestionsTitle: 'Preguntas sugeridas',
        suggestion: {
            muscle_load: '¿Qué músculos fueron los más activos?',
            activity_evolution: '¿Cómo ha cambiado mi actividad?',
            fatigue_trend: '¿Cuál es mi fatiga actual?',
            left_right_balance: '¿Mi equilibrio izquierda/derecha es bueno?',
            general: 'Resume mi última sesión analizada',
        },
        context: {
            label: 'Contexto de la pregunta',
            session: 'Esta sesión',
            period: 'Últimos 30 días',
        },
        thinking: 'Analizando tu pregunta…',
        error: 'No se ha podido procesar tu pregunta.',
        retry: 'Reintentar',
        unsupported:
            'Solo respondo a preguntas sobre tus datos de entrenamiento (músculos, actividad, indicador de fatiga, equilibrio izquierda/derecha).',
        medicalRefusal:
            'No puedo responder a preguntas de salud o médicas. Te ayudo a leer tus medidas — para cualquier preocupación médica, consulta a un profesional sanitario.',
        sourcesTitle: 'Fuentes de datos',
        source: {
            session: 'Sesión',
            insights: 'Insights',
            progress: 'Progresión',
            balance: 'Equilibrio',
            muscles: 'Músculos',
            fatigue: 'Indicador de fatiga',
            unknown: '{{source}}',
        },
        answers: {
            muscleLoad: 'Músculos más activos',
            activityEvolution: 'Evolución de la actividad',
            firstValue: 'Primer valor',
            lastValue: 'Último valor',
            delta: 'Variación',
            pointsCount: 'Sesiones analizadas: {{count}}',
            fatigueTrend: 'Tendencia de fatiga (indicador indirecto)',
            balance: 'Equilibrio izquierda/derecha',
            balancePeriod: 'Período: del {{start}} al {{end}}',
            general: 'Resumen de la última sesión analizada',
        },
    },
}