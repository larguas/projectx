// Brouillon i18n (es) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Traduit de frontend/src/i18n/ext/en — MARKETING (es).
export const marketing = {
  nav: {
    skipToContent: 'Ir al contenido principal',
    sectionsLabel: 'Secciones del sitio',
    product: 'Producto',
    app: 'App',
    coaches: 'Entrenadores',
    pricing: 'Precios',
    faq: 'Preguntas frecuentes',
    login: 'Iniciar sesión',
    start: 'Empezar',
    openApp: 'Abrir la app',
    menuOpen: 'Abrir el menú',
    menuClose: 'Cerrar el menú',
  },
  theme: {
    toggleLight: 'Cambiar al modo claro',
    toggleDark: 'Cambiar al modo oscuro',
  },
  hero: {
    eyebrow: 'Sensor EMG + IMU',
    titleStart: 'El esfuerzo muscular, por fin',
    titleAccent: 'visible.',
    subtitle:
      '{{app}} conecta un sensor ligero a tu Mac: actividad muscular y dinámica del movimiento, analizadas en línea. Puntos de referencia objetivos para cada sesión.',
    ctaStart: 'Empezar',
    ctaLogin: 'Iniciar sesión',
    slideLabel: 'Mostrar la diapositiva {{index}}',
    slidesLabel: 'Diapositivas del fondo de la portada',
  },
  howItWorks: {
    title: 'Cómo funciona',
    intro: 'Tres pasos, sin configuraciones complicadas.',
    step1Title: 'Conecta el sensor',
    step1Text: 'El módulo se conecta a tu Mac y recibe la señal muscular en tiempo real.',
    step2Title: 'Graba la sesión',
    step2Text: 'Cada canal lleva una marca de tiempo y se sincroniza con los datos del movimiento.',
    step3Title: 'Analiza en línea',
    step3Text:
      'El análisis se ejecuta en nuestros servidores: los gráficos y los indicadores están listos en cuanto termina la sesión.',
  },
  features: {
    title: 'Entiende cada parte de tu sesión',
    intro:
      'Actividad muscular, movimiento, progreso: los datos en bruto se convierten en puntos de referencia sobre los que actuar.',
    emgTitle: 'Actividad muscular EMG',
    emgText: 'Tu activación muscular durante el esfuerzo, canal por canal.',
    imuTitle: 'Movimiento IMU',
    imuText: 'Posición y dinámica del movimiento, sin necesidad de cámara.',
    chartsTitle: 'Gráficos interactivos',
    chartsText: 'Explora cada sesión en detalle: haz zoom y compara periodos.',
    progressTitle: 'Progresión',
    progressText: 'Tus indicadores se acumulan sesión tras sesión para revelar tendencias.',
    sharingTitle: 'Compartición controlada',
    sharingText: 'Da acceso a tu entrenador como quieras: explícito y revocable.',
    detailLabel: 'Detalles: {{metric}}',
    emgDetailLine1: 'Un canal por músculo, seguido en tiempo real.',
    emgDetailLine2: 'Los picos de actividad son visibles en la curva.',
    emgDetailStat: 'p. ej. el pico en el canal izquierdo.',
    imuDetailLine1: 'Dinámica del movimiento, sincronizada con el EMG.',
    imuDetailLine2: 'Trayectoria seguida por el sensor, sin cámara.',
    imuDetailStat: 'p. ej. la velocidad al final del movimiento.',
    chartsDetailLine1: 'Haz zoom en cualquier momento de tu sesión.',
    chartsDetailLine2: 'Dos periodos comparados lado a lado.',
    chartsDetailStat: 'p. ej. semana 4 frente a semana 8.',
    progressDetailLine1: 'Cada sesión añade puntos a las curvas.',
    progressDetailLine2: 'Fatiga: un indicador indirecto, no una medida.',
    progressDetailStat: 'p. ej. la carga con tendencia al alza en 6 semanas.',
    sharingDetailLine1: 'Cada acceso concedido es una decisión explícita.',
    sharingDetailLine2: 'Revocable con un clic, en cualquier momento.',
    sharingDetailStat: 'p. ej. 3 sesiones compartidas con tu entrenador.',
    graphTileAria: '{{metric}}: retícula interactiva, datos de ejemplo',
    emgTooltipTime: 'p. ej. hace {{seconds}} s',
    emgTooltipActivity: 'actividad relativa: {{value}} %',
    barsTooltipLabel: 'p. ej. Semana {{week}}',
    barsTooltipValue: '{{value}} % del pico de la serie',
    progressTooltipLabel: 'p. ej. Semana {{week}}',
    progressTooltipValue: 'indicador relativo: {{value}}',
  },
  platform: {
    title: 'Más que un sensor',
    intro:
      'Sesiones, comparaciones, entrenador de IA, espacio del entrenador: la app cubre todo tu entrenamiento — y nada más.',
    aiTitle: 'Entrenador de IA',
    aiText:
      'Haz preguntas, repasa una sesión, genera o revisa un programa a partir de tus datos reales. El modelo se ejecuta en el servidor de tu instancia: ningún dato sale de la instancia, y cada propuesta sigue siendo una sugerencia que tú apruebas.',
    aiPoint1: 'Repasos de sesión, preguntas libres y un programa a tu medida.',
    aiPoint2: 'Propuestas aplicables: solo se aplica una sugerencia que tú apruebas.',
    aiPoint3: 'Consentimiento explícito y versionado, almacenado en el servidor.',
    aiChatUser: 'Repasa mi última sesión',
    aiChatAssistant: 'Aquí están los puntos clave de tu sesión, músculo por músculo.',
    aiChatChip: 'Propuesta para aprobar',
    sessionsTitle: 'Sesiones y anotaciones',
    sessionsText:
      'Tu historial completo, filtrable y anotado: cada sesión conserva sus canales, análisis y notas.',
    dashboardTitle: 'Panel',
    dashboardText:
      'Tu actividad de un vistazo: tarjetas, últimas sesiones y tendencias, agregadas en el servidor.',
    comparisonTitle: 'Comparación y equilibrio',
    comparisonText:
      'Compara dos sesiones, sigue tus curvas y tu equilibrio izquierda/derecha — sin forzar nunca una conclusión que las condiciones de medición no permitan.',
    insightsTitle: 'Insights y asistente',
    insightsText:
      'Análisis avanzados de cada sesión — músculo, movimiento, equilibrio — presentados con sus reservas.',
    bodyWeightTitle: 'Peso corporal',
    bodyWeightText:
      'Tus pesajes con fecha y hora, un objetivo alcanzable y recordatorios a tu ritmo — estrictamente personal.',
    coachSpaceTitle: 'Espacio del entrenador',
    coachSpaceText:
      'Un espacio dedicado para seguir a tus atletas y equipos, con el consentimiento de cada atleta.',
    importsTitle: 'Importación CSV e informes',
    importsText: 'Importa archivos sin sensor y genera informes y exportaciones descargables.',
    realtimeTitle: 'Tiempo real',
    realtimeText:
      'El estado de la sesión y el progreso del análisis se actualizan en directo, sin recargar la página.',
    privacyTitle: 'Privacidad y RGPD',
    privacyText:
      'Historial de accesos, exportación, eliminación, consentimientos: el control de tus datos sigue en tus manos.',
  },
  audiences: {
    title: 'Creado para atletas y entrenadores por igual',
    intro: 'El mismo sensor, dos perspectivas.',
    athletesLabel: 'Atletas',
    coachesLabel: 'Entrenadores',
    athletesTitle: 'Puntos de referencia objetivos, sesión tras sesión',
    athletesPoint1: 'Compara tus sesiones y detecta las tendencias de tu carga.',
    athletesPoint2: 'Un indicador indirecto de fatiga para ajustar la recuperación.',
    athletesPoint3: 'Tus datos siguen privados hasta que compartas algo.',
    coachesTitle: 'Una visión completa, con el consentimiento de tus atletas',
    coachesPoint1: 'Accede a las sesiones que comparten tus atletas, nada más.',
    coachesPoint2: 'Sigue la carga relativa de cada atleta para adaptar el programa.',
    coachesPoint3: 'La compartición es explícita y el atleta puede revocarla en cualquier momento.',
  },
  data: {
    title: 'Tus datos',
    titleAccent: 'son tuyos.',
    intro:
      'De forma predeterminada, tus datos son privados. Tú decides qué se comparte, y con quién.',
    sharingTitle: 'Compartición explícita',
    sharingText:
      'No hay compartición sin tu acción: cada acceso concedido a un entrenador es una decisión consciente.',
    revocableTitle: 'Revocable en cualquier momento',
    revocableText: 'Revoca el acceso con un clic; sigues siendo el único propietario de tus datos.',
    privateTitle: 'Privado de forma predeterminada',
    privateText: 'Tus sesiones solo son visibles para ti, hasta que decidas lo contrario.',
    stats: [
      {
        value: '0',
        label: 'compartido sin tu consentimiento',
      },
      {
        value: '1 clic',
        label: 'para revocar el acceso',
      },
      {
        value: '100%',
        label: 'de tus datos son tuyos',
      },
    ],
    visual: {
      module: 'Módulo',
      you: 'Tú',
      coach: 'Entrenador',
    },
  },
  compatibility: {
    title: 'Compatible con tu hardware',
    intro: 'El módulo de captura está disponible hoy en Mac; otras plataformas están en camino.',
    macLabel: 'Mac',
    windowsLabel: 'Windows',
    mobileLabel: 'Móvil',
    today: 'Hoy',
    soon: 'Próximamente',
  },
  pricing: {
    title: 'Precios',
    intro:
      'El módulo de captura es una compra única. La app cuenta con tres planes, desde el gratuito hasta el plan para entrenadores de equipos.',
    badge: 'Oferta de lanzamiento — indicativa',
    billingLabel: 'Periodo de facturación',
    billingMonthly: 'Mensual',
    billingAnnual: 'Anual',
    annualHint: '≈ 4 meses gratis',
    perMonth: 'al mes',
    perYear: 'al año',
    freeNote: 'gratuito para siempre',
    recommended: 'Recomendado',
    cta: 'Avísame en el lanzamiento',
    finePrint:
      'Precios de lanzamiento indicativos, en euros (IVA incluido). La inscripción se abre pronto: no se cobra nada antes del lanzamiento.',
    tiers: {
      essential: {
        name: 'Esencial',
        tagline: 'Descubre el análisis EMG, sin compromiso.',
        priceMonthly: '€0',
        priceAnnual: '€0',
        features: [
          '3 sesiones analizadas al mes',
          'Historial completo y tendencias de carga',
          'Indicadores de esfuerzo y de fatiga indirecta',
        ],
      },
      athlete: {
        name: 'Atleta',
        tagline: 'Puntos de referencia objetivos, sesión tras sesión.',
        priceMonthly: '€9.90',
        priceAnnual: '€79',
        equivalentAnnual: 'es decir, €6.58/mes',
        features: [
          'Sesiones analizadas ilimitadas',
          'Gráficos detallados y comparaciones por periodo',
          'Compartición explícita con tus entrenadores',
          'Indicadores de esfuerzo, carga y fatiga indirecta',
        ],
      },
      coach: {
        name: 'Entrenador',
        tagline: 'Sigue a tu equipo, con el consentimiento de cada atleta.',
        priceMonthly: '€29',
        priceAnnual: '€239',
        equivalentAnnual: 'es decir, €19.92/mes',
        features: [
          'Todo lo del plan Atleta, para ti',
          'Sigue hasta 5 atletas',
          'Visión general de las sesiones compartidas',
          'Carga relativa por atleta',
        ],
      },
    },
  },
  faq: {
    title: 'Preguntas frecuentes',
    q1: '¿Qué necesito para empezar?',
    a1: 'Un Mac, el módulo de captura y la app. La configuración es guiada: conecta el módulo, revisa los electrodos, inicia tu primera sesión.',
    q2: '¿Es un dispositivo médico?',
    a2: 'No. {{app}} proporciona indicadores de esfuerzo y de carga con fines deportivos; la fatiga se presenta como un indicador indirecto, nunca como una medida fisiológica o médica.',
    q3: '¿Quién puede ver mis datos?',
    a3: 'Nadie, de forma predeterminada. Puedes compartir sesiones con un entrenador de forma explícita, y revocar ese acceso en cualquier momento.',
    q4: '¿Qué plataformas admite la app?',
    a4: 'El módulo de captura está disponible hoy en Mac. Windows y móvil llegan pronto.',
    q5: '¿Cuánto cuesta?',
    a5: 'El módulo de captura es una compra única. La app ofrece tres planes: Esencial (gratuito), Atleta (€9.90/mes o €79/año) y Entrenador (€29/mes, hasta 5 atletas). Los precios mostrados son indicativos y se confirmarán en el lanzamiento.',
    q6: '¿El entrenador de IA accede a mis datos?',
    a6: 'Solo después de tu consentimiento, que es explícito y versionado: un aviso detalla los datos enviados al modelo. El modelo se ejecuta en el servidor de tu instancia — ningún dato sale de la instancia — y sus propuestas siguen siendo sugerencias que tú apruebas.',
  },
  finalCta: {
    title: '¿Listo para ver tu esfuerzo de otra manera?',
    subtitle: 'La inscripción se abre pronto. Vuelve a consultarnos.',
    ctaStart: 'Empezar',
    ctaLogin: 'Iniciar sesión',
  },
  footer: {
    productTitle: 'Producto',
    legalTitle: 'Legal',
    contactTitle: 'Contacto',
    mentions: 'Aviso legal',
    privacy: 'Política de privacidad',
    terms: 'Condiciones de uso',
    contactAction: 'Contáctanos',
    contactEmail: 'contact@emg.example',
    rights: '© {{year}} {{app}}. Todos los derechos reservados.',
    provisional: 'Sitio en preparación — el contenido y los precios son provisionales.',
    photoCredit: 'Fotos: Pexels (licencia gratuita).',
  },
  legal: {
    updated: 'Última actualización: {{date}}',
    reviewNote:
      'Los textos de esta página están pendientes de validación por un profesional jurídico.',
    mentions: {
      title: 'Aviso legal',
      publisherTitle: 'Editor del sitio',
      publisherText:
        'Este sitio es publicado por [Nombre de la empresa], con domicilio en [Dirección]. Director de la publicación: [Nombre completo].',
      hostingTitle: 'Alojamiento',
      hostingText: 'El sitio está alojado por [Nombre del proveedor], [Dirección del proveedor].',
      ipTitle: 'Propiedad intelectual',
      ipText:
        'Todo el contenido del sitio (textos, imágenes, código) es propiedad de su editor. Se prohíbe cualquier reproducción sin autorización previa por escrito.',
      todoTitle: 'Pendiente de confirmar por el responsable legal',
      todoText:
        'Los campos entre corchetes (nombre de la empresa, dirección, director de la publicación, proveedor) son marcadores de posición sin confirmar: deben sustituirse por los datos legales oficiales antes de la publicación.',
    },
    privacy: {
      title: 'Política de privacidad',
      dataTitle: 'Datos recopilados',
      dataText:
        'La app recopila solo los datos estrictamente necesarios para el servicio: cuenta de usuario, sesiones de entrenamiento grabadas y su análisis. No se transfieren datos a terceros fuera del ámbito descrito aquí.',
      sharingTitle: 'Compartición con un entrenador',
      sharingText:
        'Compartir sesiones con un entrenador es siempre explícito, limitado a los elementos que elijas, y revocable en cualquier momento desde tu cuenta.',
      rightsTitle: 'Tus derechos',
      rightsText:
        'Tienes derecho a acceder, rectificar y eliminar tus datos. Para ejercerlo, contáctanos en la dirección que aparece en el pie de página.',
      conservationTitle: 'Conservación de los datos tras la eliminación',
      conservationText:
        'Tras la solicitud de eliminación de la cuenta, tus datos personales se anonimizan y tu historial de accesos se conserva por seguridad y trazabilidad. La fecha de nacimiento y la fecha de alta se conservan por trazabilidad; los plazos de conservación precisos deben confirmarlos el responsable legal antes de la publicación.',
    },
    cgu: {
      title: 'Condiciones de uso',
      purposeTitle: 'Objeto',
      purposeText:
        'Estas condiciones rigen el uso del servicio {{app}} por parte de usuarios registrados, atletas y entrenadores por igual.',
      useTitle: 'Uso del servicio',
      useText:
        'El servicio proporciona indicadores de esfuerzo y de carga con fines deportivos. No es un dispositivo médico y no sustituye a un consejo médico ni a una prescripción personalizada.',
      liabilityTitle: 'Responsabilidad',
      liabilityText:
        'El editor se esforzará por mantener el servicio disponible, pero no puede garantizar la ausencia total de interrupciones. Los datos de salud no son recopilados ni procesados por el servicio.',
    },
  },
  seo: {
    home: {
      title: '{{app}} — El esfuerzo muscular, por fin visible',
      description:
        'Sensor EMG e IMU, análisis en línea, entrenador de IA, comparaciones y espacio del entrenador. {{app}} convierte cada sesión de entrenamiento en puntos de referencia objetivos.',
    },
    mentions: {
      title: 'Aviso legal — {{app}}',
      description: 'Aviso legal del sitio {{app}}.',
    },
    privacy: {
      title: 'Política de privacidad — {{app}}',
      description: 'Cómo se recopilan, protegen y comparten tus datos en {{app}}.',
    },
    cgu: {
      title: 'Condiciones de uso — {{app}}',
      description: 'Condiciones de uso del servicio {{app}}.',
    },
  },
}
