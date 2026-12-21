// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — MARKETING (fr).
export const marketing = {
  nav: {
    skipToContent: 'Aller au contenu principal',
    sectionsLabel: 'Sections du site',
    product: 'Produit',
    app: 'Application',
    coaches: 'Coachs',
    pricing: 'Tarifs',
    faq: 'FAQ',
    login: 'Se connecter',
    start: 'Commencer',
    openApp: 'Ouvrir l’application',
    menuOpen: 'Ouvrir le menu',
    menuClose: 'Fermer le menu',
  },
  theme: {
    toggleLight: 'Activer le thème clair',
    toggleDark: 'Activer le thème sombre',
  },
  hero: {
    eyebrow: 'Capteur EMG + IMU',
    titleStart: 'L’effort musculaire, enfin',
    titleAccent: 'visible.',
    subtitle:
      '{{app}} relie un capteur léger à votre Mac : l’activité de vos muscles et la dynamique de vos mouvements, analysées en ligne. Des repères objectifs pour chaque séance.',
    ctaStart: 'Commencer',
    ctaLogin: 'Se connecter',
    slideLabel: 'Afficher le plan {{index}}',
    slidesLabel: 'Plans du visuel d’accueil',
  },
  howItWorks: {
    title: 'Comment ça marche',
    intro: 'Trois étapes, sans configuration compliquée.',
    step1Title: 'Brancher le capteur',
    step1Text: 'Le module se connecte à votre Mac et reçoit le signal musculaire en temps réel.',
    step2Title: 'Enregistrer la séance',
    step2Text: 'Chaque canal est horodaté et synchronisé avec les données de mouvement.',
    step3Title: 'Analyser en ligne',
    step3Text:
      'Les analyses sont calculées sur nos serveurs : graphiques et indicateurs dès la fin de la séance.',
  },
  features: {
    title: 'Tout comprendre de votre séance',
    intro:
      'Activité musculaire, mouvement, progression : les données brutes deviennent des repères.',
    emgTitle: 'Activité musculaire EMG',
    emgText: 'L’activation de vos muscles pendant l’effort, canal par canal.',
    imuTitle: 'Mouvement IMU',
    imuText: 'Position et dynamique du mouvement, sans caméra.',
    chartsTitle: 'Graphiques interactifs',
    chartsText: 'Explorez chaque séance dans le détail : zoom et comparaison de périodes.',
    progressTitle: 'Progression',
    progressText: 'Vos indicateurs s’accumulent séance après séance pour révéler les tendances.',
    sharingTitle: 'Partage maîtrisé',
    sharingText: 'Donnez accès à votre coach comme vous le souhaitez : explicite et révocable.',
    detailLabel: 'Détails : {{metric}}',
    emgDetailLine1: 'Un canal par muscle, suivi en temps réel.',
    emgDetailLine2: 'Les pics d’activité se lisent sur la courbe.',
    emgDetailStat: 'Ex. : pic sur le canal gauche.',
    imuDetailLine1: 'Dynamique du geste, synchronisée avec l’EMG.',
    imuDetailLine2: 'Trajectoire suivie par le capteur, sans caméra.',
    imuDetailStat: 'Ex. : vitesse en fin de geste.',
    chartsDetailLine1: 'Zoom sur n’importe quel instant de la séance.',
    chartsDetailLine2: 'Deux périodes comparées côte à côte.',
    chartsDetailStat: 'Ex. : semaine 4 vs semaine 8.',
    progressDetailLine1: 'Chaque séance ajoute des points aux courbes.',
    progressDetailLine2: 'Fatigue : indicateur indirect, pas une mesure.',
    progressDetailStat: 'Ex. : charge en hausse sur 6 semaines.',
    sharingDetailLine1: 'Chaque accès accordé est une décision explicite.',
    sharingDetailLine2: 'Révocable en un clic, à tout moment.',
    sharingDetailStat: 'Ex. : 3 séances partagées au coach.',
    graphTileAria: '{{metric}} : réticule interactif, données d’exemple',
    emgTooltipTime: 'Ex. il y a {{seconds}} s',
    emgTooltipActivity: 'activité relative : {{value}} %',
    barsTooltipLabel: 'Ex. Semaine {{week}}',
    barsTooltipValue: '{{value}} % du pic de la série',
    progressTooltipLabel: 'Ex. Semaine {{week}}',
    progressTooltipValue: 'indicateur relatif : {{value}}',
  },
  platform: {
    title: 'Bien plus qu’un capteur',
    intro:
      'Séances, comparaisons, coach IA, espace coach : l’application couvre tout votre entraînement — et rien de superflu.',
    aiTitle: 'Coach IA',
    aiText:
      'Posez vos questions, débriefez une séance, faites générer ou réviser un programme — à partir de vos données réelles. Le modèle est exécuté sur le serveur de l’instance : aucune donnée ne quitte l’instance, et chaque proposition reste une suggestion que vous validez.',
    aiPoint1: 'Débrief de séance, question libre et programme sur mesure.',
    aiPoint2: 'Propositions applicables : seule une suggestion que vous validez est appliquée.',
    aiPoint3: 'Consentement explicite et versionné, stocké côté serveur.',
    aiChatUser: 'Débriefie ma dernière séance',
    aiChatAssistant: 'Voici les points clés de votre séance, muscle par muscle.',
    aiChatChip: 'Proposition à valider',
    sessionsTitle: 'Séances & annotations',
    sessionsText:
      'Tout votre historique, filtrable et annoté : chaque séance conserve ses canaux, ses analyses et vos notes.',
    dashboardTitle: 'Tableau de bord',
    dashboardText:
      'Votre activité d’un coup d’œil : cartes, dernières séances et tendances, agrégées côté serveur.',
    comparisonTitle: 'Comparaison & équilibre',
    comparisonText:
      'Comparez deux séances, suivez vos courbes et l’équilibre gauche/droite — sans jamais forcer une conclusion que les conditions de mesure ne permettent pas.',
    insightsTitle: 'Insights & assistant',
    insightsText:
      'Les analyses avancées de chaque séance — muscle, mouvement, équilibre — présentées avec leurs réserves.',
    bodyWeightTitle: 'Poids de corps',
    bodyWeightText:
      'Vos pesées horodatées, un objectif atteignable et des rappels à votre rythme — strictement personnel.',
    coachSpaceTitle: 'Espace coach',
    coachSpaceText:
      'Un espace dédié pour suivre vos sportifs et vos équipes, avec l’accord de chacun.',
    importsTitle: 'Import CSV & rapports',
    importsText:
      'Importez des fichiers sans capteur, puis produisez des rapports et exports téléchargeables.',
    realtimeTitle: 'Temps réel',
    realtimeText:
      'L’état de vos séances et l’avancement de vos analyses se mettent à jour, sans recharger la page.',
    privacyTitle: 'Confidentialité & RGPD',
    privacyText:
      'Historique d’accès, export, suppression, consentements : la maîtrise de vos données reste la vôtre.',
  },
  audiences: {
    title: 'Pensé pour les sportifs comme pour les coachs',
    intro: 'Le même capteur, deux points de vue.',
    athletesLabel: 'Sportifs',
    coachesLabel: 'Coachs',
    athletesTitle: 'Des repères objectifs, séance après séance',
    athletesPoint1: 'Comparez vos séances et repérez vos tendances de charge.',
    athletesPoint2: 'Un indicateur indirect de fatigue pour doser la récupération.',
    athletesPoint3: 'Vos données restent privées tant que vous ne partagez rien.',
    coachesTitle: 'Une vue d’ensemble, avec l’accord de vos athlètes',
    coachesPoint1: 'Accédez aux séances partagées par vos athlètes, rien d’autre.',
    coachesPoint2: 'Suivez la charge relative de chacun pour adapter le programme.',
    coachesPoint3: 'Le partage est explicite et révocable à tout moment par l’athlète.',
  },
  data: {
    title: 'Vos données',
    titleAccent: 'vous appartiennent.',
    intro:
      'Par défaut, vos données sont privées. C’est vous qui décidez de ce qui est partagé, et avec qui.',
    sharingTitle: 'Partage explicite',
    sharingText:
      'Aucun partage sans votre action : chaque accès accordé à un coach est une décision consciente.',
    revocableTitle: 'Révocable à tout moment',
    revocableText: 'Retirez l’accès en un clic ; vous restez le seul propriétaire de vos données.',
    privateTitle: 'Privées par défaut',
    privateText:
      'Vos séances ne sont visibles que par vous, jusqu’à ce que vous décidiez l’inverse.',
    stats: [
      {
        value: '0',
        label: 'donnée partagée sans votre accord',
      },
      {
        value: '1 clic',
        label: 'pour révoquer un accès',
      },
      {
        value: '100 %',
        label: 'de vos données à vous',
      },
    ],
    visual: {
      module: 'Module',
      you: 'Vous',
      coach: 'Coach',
    },
  },
  compatibility: {
    title: 'Compatible avec votre matériel',
    intro:
      'Le module de capture est disponible aujourd’hui sur Mac ; les autres plateformes arrivent.',
    macLabel: 'Mac',
    windowsLabel: 'Windows',
    mobileLabel: 'Mobile',
    today: 'Aujourd’hui',
    soon: 'Bientôt',
  },
  pricing: {
    title: 'Tarifs',
    intro:
      'Le module de capture s’achète une seule fois. L’application propose trois formules, du gratuit au suivi d’équipe.',
    badge: 'Offre de lancement — indicative',
    billingLabel: 'Période de facturation',
    billingMonthly: 'Mensuel',
    billingAnnual: 'Annuel',
    annualHint: '≈ 4 mois offerts',
    perMonth: 'par mois',
    perYear: 'par an',
    freeNote: 'gratuit pour toujours',
    recommended: 'Recommandé',
    cta: 'Être averti au lancement',
    finePrint:
      'Prix indicatifs de l’offre de lancement, en euros TTC. L’inscription ouvre bientôt : rien n’est facturé avant le lancement.',
    tiers: {
      essential: {
        name: 'Essentiel',
        tagline: 'Découvrez l’analyse EMG, sans engagement.',
        priceMonthly: '0 €',
        priceAnnual: '0 €',
        features: [
          '3 séances analysées par mois',
          'Historique et tendances de charge',
          'Indicateurs d’effort et de fatigue indirecte',
        ],
      },
      athlete: {
        name: 'Athlète',
        tagline: 'Des repères objectifs, séance après séance.',
        priceMonthly: '9,90 €',
        priceAnnual: '79 €',
        equivalentAnnual: 'soit 6,58 €/mois',
        features: [
          'Séances analysées illimitées',
          'Graphiques détaillés et comparaisons de périodes',
          'Partage explicite avec vos coachs',
          'Indicateurs d’effort, de charge et de fatigue indirecte',
        ],
      },
      coach: {
        name: 'Coach',
        tagline: 'Suivez votre équipe, avec l’accord de chacun.',
        priceMonthly: '29 €',
        priceAnnual: '239 €',
        equivalentAnnual: 'soit 19,92 €/mois',
        features: [
          'Tout Athlète, pour vous-même',
          'Suivi de jusqu’à 5 athlètes',
          'Vue d’ensemble des séances partagées',
          'Charge relative par athlète',
        ],
      },
    },
  },
  faq: {
    title: 'Questions fréquentes',
    q1: 'De quoi ai-je besoin pour commencer ?',
    a1: 'Un Mac, le module de capture et l’application. L’installation est guidée : brancher le module, vérifier les électrodes, lancer une première séance.',
    q2: 'Est-ce un dispositif médical ?',
    a2: 'Non. {{app}} fournit des indicateurs d’effort et de charge à visée sportive ; la fatigue y est présentée comme un indicateur indirect, jamais comme une mesure physiologique ou médicale.',
    q3: 'Qui peut voir mes données ?',
    a3: 'Personne, par défaut. Vous pouvez partager des séances avec un coach de manière explicite, et révoquer cet accès à tout moment.',
    q4: 'Sur quelles plateformes fonctionne l’application ?',
    a4: 'Le module de capture est disponible aujourd’hui sur Mac. Windows et mobile arrivent prochainement.',
    q5: 'Combien ça coûte ?',
    a5: 'Le module de capture s’achète une fois. L’application propose trois formules : Essentiel (gratuit), Athlète (9,90 €/mois ou 79 €/an) et Coach (29 €/mois, jusqu’à 5 athlètes). Les prix affichés sont indicatifs et seront confirmés au lancement.',
    q6: 'Le coach IA a-t-il accès à mes données ?',
    a6: 'Seulement après votre consentement, qui est explicite et versionné : une divulgation liste les données transmises au modèle. Celui-ci est exécuté sur le serveur de l’instance — aucune donnée ne quitte l’instance — et ses propositions restent des suggestions que vous validez.',
  },
  finalCta: {
    title: 'Prêt à voir votre effort autrement ?',
    subtitle: 'L’inscription ouvre bientôt. Revenez nous voir.',
    ctaStart: 'Commencer',
    ctaLogin: 'Se connecter',
  },
  footer: {
    productTitle: 'Produit',
    legalTitle: 'Légal',
    contactTitle: 'Contact',
    mentions: 'Mentions légales',
    privacy: 'Politique de confidentialité',
    terms: 'Conditions générales d’utilisation',
    contactAction: 'Nous contacter',
    contactEmail: 'contact@emg.example',
    rights: '© {{year}} {{app}}. Tous droits réservés.',
    provisional: 'Site en préparation — contenus et tarifs provisoires.',
    photoCredit: 'Photos : Pexels (licence libre).',
  },
  legal: {
    updated: 'Dernière mise à jour : {{date}}',
    reviewNote:
      'Les textes de cette page sont en attente de validation par un professionnel du droit.',
    mentions: {
      title: 'Mentions légales',
      publisherTitle: 'Éditeur du site',
      publisherText:
        'Le présent site est édité par [Raison sociale], dont le siège social est situé au [Adresse]. Directeur de la publication : [Nom et prénom].',
      hostingTitle: 'Hébergement',
      hostingText: 'Le site est hébergé par [Nom de l’hébergeur], [Adresse de l’hébergeur].',
      ipTitle: 'Propriété intellectuelle',
      ipText:
        'L’ensemble des contenus du site (textes, visuels, code) est la propriété de son éditeur. Toute reproduction sans autorisation écrite préalable est interdite.',
      todoTitle: 'À confirmer par le responsable juridique',
      todoText:
        'Les champs entre crochets (raison sociale, adresse, nom du directeur de la publication, hébergeur) sont des placeholders non confirmés : ils doivent être remplacés par les coordonnées juridiques officielles avant publication.',
    },
    privacy: {
      title: 'Politique de confidentialité',
      dataTitle: 'Données collectées',
      dataText:
        'L’application collecte les données strictement nécessaires au service : compte utilisateur, séances d’entraînement enregistrées et leurs analyses. Aucune donnée n’est cédée à des tiers hors du cadre décrit ici.',
      sharingTitle: 'Partage avec un coach',
      sharingText:
        'Le partage de séances avec un coach est toujours explicite, limité aux éléments que vous choisissez, et révocable à tout moment depuis votre compte.',
      rightsTitle: 'Vos droits',
      rightsText:
        'Vous disposez d’un droit d’accès, de rectification et de suppression de vos données. Pour l’exercer, contactez-nous via l’adresse indiquée dans le pied de page.',
      conservationTitle: 'Conservation des données après suppression',
      conservationText:
        'À la demande de suppression de votre compte, vos données personnelles sont anonymisées et votre historique d’accès est conservé pour la sécurité et la traçabilité. La date de naissance et la date d’inscription sont conservées pour la traçabilité ; les durées précises de conservation doivent être confirmées par le responsable juridique avant publication.',
    },
    cgu: {
      title: 'Conditions générales d’utilisation',
      purposeTitle: 'Objet',
      purposeText:
        'Les présentes conditions régissent l’utilisation du service {{app}} par les utilisateurs inscrits, sportifs comme coachs.',
      useTitle: 'Utilisation du service',
      useText:
        'Le service fournit des indicateurs d’effort et de charge à visée sportive. Il ne constitue pas un dispositif médical et ne remplace ni un avis médical, ni une prescription personnalisée.',
      liabilityTitle: 'Responsabilité',
      liabilityText:
        'L’éditeur s’efforce d’assurer la disponibilité du service mais ne peut garantir l’absence totale d’interruptions. Les données de santé ne sont ni collectées, ni traitées par le service.',
    },
  },
  seo: {
    home: {
      title: '{{app}} — L’effort musculaire, enfin visible',
      description:
        'Capteur EMG et IMU, analyses en ligne, coach IA, comparaisons et espace coach. {{app}} transforme chaque séance d’entraînement en repères objectifs.',
    },
    mentions: {
      title: 'Mentions légales — {{app}}',
      description: 'Mentions légales du site {{app}}.',
    },
    privacy: {
      title: 'Politique de confidentialité — {{app}}',
      description: 'Comment vos données sont collectées, protégées et partagées sur {{app}}.',
    },
    cgu: {
      title: 'Conditions générales d’utilisation — {{app}}',
      description: 'Conditions d’utilisation du service {{app}}.',
    },
  },
}
