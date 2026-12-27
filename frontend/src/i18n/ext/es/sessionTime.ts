// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — SESSION TIME (es).
export const sessionTime = {
  title: 'Análisis del tiempo',
  description:
    'Tiempo de trabajo, descanso y real vs objetivo por serie o ronda — medidos por el lector guiado. Los valores no medidos se muestran como « — ».',
  empty:
    'Ninguna serie validada: el cronómetro y el descanso se miden serie a serie en el lector guiado.',
  nothingMeasured:
    'Ningún tiempo medido en esta sesión — las series validadas sin « Inicio » ni descanso no llevan cronómetro ni descanso.',
  notMeasured: 'no medido',
  kpis: {
    work: 'Tiempo de trabajo',
    rest: 'Descanso total',
    ratio: 'Ratio trabajo : descanso',
    ratioValue: '1 : {{rest}}',
    restOnTarget: 'Descansos cumplidos',
    restOnTargetValue: '{{on}}/{{total}}',
    restOnTargetHint: 'a ±15 s del objetivo',
    restNotMeasured: 'descanso no medido',
  },
  charts: {
    workRestTitle: 'Trabajo y descanso por serie',
    workRestHint:
      'Barras apiladas: tiempo de trabajo y descanso realmente tomado. La información detallada muestra el descanso prescrito.',
    work: 'Trabajo',
    restTaken: 'Descanso tomado',
    restPrescribed: 'Descanso prescrito',
    adherenceTitle: 'Descanso prescrito vs tomado',
    adherenceHint:
      'Una desviación más allá de ±15 s del objetivo señala un descanso acortado o prolongado.',
    gapLabel: 'Desvío',
    targetRepsTitle: 'Repeticiones por serie',
    targetSecondsTitle: 'Segundos mantenidos por serie',
    targetHint:
      'Real validado (barras) frente al objetivo (línea punteada) — la curva sigue la fatiga.',
    actual: 'Real',
    target: 'Objetivo',
    paceTitle: 'Ritmo de la sesión',
    paceHint:
      'Duración de cada serie en orden: un ritmo lento al final de la sesión es un indicador indirecto de fatiga — no una medición fisiológica.',
    pace: 'Duración',
    segmentSet: 'Serie {{n}}',
    segmentRound: 'Ronda {{n}}',
  },
}
