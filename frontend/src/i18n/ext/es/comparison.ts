// Brouillon i18n (es) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Traduit de frontend/src/i18n/ext/en — COMPARISON (es).
export const comparison = {
  title: 'Comparaciones',
  description:
    'Compara sesiones, sigue tu progresión y examina el equilibrio muscular izquierda/derecha.',
  tabs: {
    ariaLabel: 'Secciones de comparación',
    compare: 'Comparar',
    progress: 'Progresión',
    balance: 'Equilibrio',
  },
  compare: {
    sessionA: 'Sesión A',
    sessionB: 'Sesión B',
    pickSession: 'Elige una sesión…',
    sameExerciseHint:
      'Recomendado: dos sesiones del mismo ejercicio para una comparación significativa.',
    metricLabel: 'Indicador',
    noSessionsTitle: 'Ninguna sesión completada todavía',
    noSessionsMessage: 'Completa al menos dos sesiones para poder compararlas aquí.',
    reasonsTitle: 'Por qué este nivel',
    deviceMatch: 'Mismo modelo de dispositivo',
    deviceMismatch: 'Modelos de dispositivo diferentes',
    calibrationCount: '{{count}} calibración(es) aplicable(s)',
    calibrationNone: 'Ninguna calibración aplicable',
    indicatorsTitle: 'Indicadores lado a lado',
    activityNote:
      'Actividad medida en estas condiciones — no es una medida de fuerza ni de rendimiento.',
    channelColumn: 'Canal',
    channelFallback: 'Canal {{channel}}',
    columnA: 'Sesión A',
    columnB: 'Sesión B',
    diffColumn: 'Diferencia (B − A)',
    notComparableTitle: 'Comparación no fiable',
    notComparableMessage:
      'Las condiciones de medición de ambas sesiones no permiten mostrar una diferencia numérica: solo se muestran la explicación y las reservas.',
    makeComparableMessage:
      'Para que estas sesiones sean comparables: las mismas colocaciones detalladas (músculos, lados, distancias), el mismo modelo de dispositivo y calibraciones aplicables en ambos lados.',
    noRunTitle: 'Ningún análisis disponible',
    noRunMessage:
      'Una de las sesiones no ha tenido ningún análisis exitoso: no se pueden mostrar los indicadores lado a lado.',
    sameSessionWarning: 'Elige dos sesiones diferentes para compararlas.',
  },
  progress: {
    title: 'Progresión',
    description:
      'Evolución de un indicador a lo largo del tiempo, un punto por sesión completada y analizada.',
    metricLabel: 'Indicador',
    exerciseLabel: 'Ejercicio',
    allExercises: 'Todos los ejercicios',
    fromLabel: 'Desde',
    toLabel: 'Hasta',
    baselineLabel: 'Referencia: {{date}}',
    legendTitle: 'Nivel de comparabilidad (respecto a la referencia)',
    tooltip: {
      exercise: 'Ejercicio',
      noExercise: 'Ningún ejercicio',
      placement: 'Colocación',
      placementUndeclared: 'Colocación no declarada',
      calibrationApplicable: 'Calibración aplicable',
      calibrationNone: 'Ninguna calibración aplicable',
    },
    emptyTitle: 'Datos insuficientes',
    emptyMessage:
      'Ninguna sesión analizada en este periodo para este indicador: amplía el periodo o cambia de indicador.',
  },
  balance: {
    title: 'Equilibrio izquierda / derecha',
    description:
      'Medias por músculo y por lado a lo largo del periodo, siempre mostradas con las condiciones de medición.',
    metricLabel: 'Indicador',
    groupLabel: 'Grupo muscular',
    allGroups: 'Todos los grupos',
    fromLabel: 'Desde',
    toLabel: 'Hasta',
    periodSummary: '{{start}} → {{end}} · {{count}} sesión(es)',
    conditionsTitle: 'Condiciones de medición',
    conditions: {
      setupDeclared: 'Colocación declarada',
      setupDetailed: 'Colocación detallada',
      mvcCalibration: 'Calibración MVC aplicable (ambos lados)',
      sidesCovered: 'Lados medidos: izquierda y derecha',
    },
    conditionOk: 'Cumplido',
    conditionMissing: 'Faltante',
    notComparableTitle: 'Conclusión no posible',
    notComparableMessage:
      'Sin una colocación detallada y calibraciones MVC aplicables en ambos lados, la diferencia izquierda/derecha no es concluyente: solo se muestran las reservas.',
    asymmetry: 'Diferencia I/D {{pct}} %',
    emptyTitle: 'Datos insuficientes',
    emptyMessage:
      'Ninguna medición en este periodo: amplía el periodo o graba sesiones con una colocación detallada.',
  },
  caveats: {
    setup_not_declared_a: 'Sesión A: sin colocación declarada.',
    setup_not_declared_b: 'Sesión B: sin colocación declarada.',
    no_applicable_calibration_a:
      'Sesión A: ninguna calibración aplicable (valores no expresados en % MVC).',
    no_applicable_calibration_b:
      'Sesión B: ninguna calibración aplicable (valores no expresados en % MVC).',
    device_model_mismatch: 'Modelos de dispositivo diferentes entre las dos sesiones.',
    mixed_comparability_levels:
      'Niveles de comparabilidad mixtos a lo largo del periodo: los puntos se agrupan por nivel (ver la leyenda).',
    baseline_setup_not_declared:
      'Referencia: sin colocación declarada — el nivel de los demás puntos está limitado.',
    artifact_sessions_present:
      'Sesión(es) marcadas como « artefacto »: excluidas de la curva, deben considerarse con precaución.',
    no_setup_declared: 'Sin colocación declarada a lo largo del periodo.',
    setup_not_detailed: 'Colocación no detallada: posiciones y distancias no declaradas.',
    no_mvc_calibration:
      'Ninguna calibración MVC aplicable que cubra ambos lados a lo largo del periodo.',
    one_side_only: 'Un solo lado medido: la diferencia izquierda/derecha no se puede calcular.',
    unknown: 'Reserva señalada por el servidor ({{code}}).',
  },
}
