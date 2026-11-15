/** Ressources françaises (langue par défaut). */
export const fr = {
  translation: {
    common: {
      close: 'Fermer',
      retry: 'Réessayer',
      loading: 'Chargement…',
      notifications: 'Notifications',
    },
    dataTable: {
      empty: 'Aucun élément à afficher.',
      pagination: 'Pagination',
      pageInfo: 'Page {{page}} sur {{pageCount}}',
      previous: 'Précédent',
      next: 'Suivant',
      sortAscending: 'Tri croissant',
      sortDescending: 'Tri décroissant',
      sortNone: 'Non trié',
    },
    sessionStatus: {
      created: 'Créée',
      recording: 'Enregistrement',
      completed: 'Terminée',
      cancelled: 'Annulée',
      failed: 'Échec',
    },
    analysisStatus: {
      pending: 'En attente',
      running: 'Analyse en cours',
      succeeded: 'Réussie',
      failed: 'Échec',
    },
    comparability: {
      identical: 'Identique',
      equivalent: 'Équivalente',
      approximate: 'Approximative',
      different: 'Différente',
      unknown: 'Inconnue',
    },
    caveats: {
      title: 'Réserves de lecture',
      ariaLabel: 'Réserves à prendre en compte pour cette comparaison',
    },
    emptyState: {
      defaultTitle: 'Rien à afficher pour le moment',
    },
    errorState: {
      defaultTitle: 'Une erreur est survenue',
      defaultMessage: 'Impossible de charger ces données. Vérifiez votre connexion puis réessayez.',
    },
    statCard: {
      increase: 'En hausse',
      decrease: 'En baisse',
      stable: 'Stable',
      sparklineLabel: 'Tendance sur la période',
    },
    chartCard: {
      legend: 'Légende du graphique',
    },
    // Authentification et coque d'application (F05).
    session: {
      restoring: 'Chargement de votre session…',
    },
    auth: {
      login: {
        title: 'Connexion',
        description: 'Accédez à votre espace d’entraînement.',
        emailLabel: 'Adresse e-mail',
        emailPlaceholder: 'vous@exemple.fr',
        passwordLabel: 'Mot de passe',
        submit: 'Se connecter',
        submitting: 'Connexion en cours…',
        forgotLink: 'Mot de passe oublié ?',
        noAccount: 'Pas encore de compte ?',
        registerLink: 'Créer un compte',
      },
      register: {
        title: 'Créer un compte',
        description: 'Suivez vos séances EMG et comparez votre progression.',
        firstNameLabel: 'Prénom',
        lastNameLabel: 'Nom',
        emailLabel: 'Adresse e-mail',
        passwordLabel: 'Mot de passe',
        submit: 'Créer mon compte',
        submitting: 'Création du compte…',
        successTitle: 'Vérifiez votre boîte mail',
        successMessage:
          'Un e-mail de vérification a été envoyé à {{email}}. Cliquez sur le lien pour activer votre compte.',
        resendButton: 'Renvoyer l’e-mail',
        resending: 'Renvoi en cours…',
        resendSent: 'E-mail renvoyé, vérifiez votre boîte mail.',
        haveAccount: 'Déjà un compte ?',
        loginLink: 'Se connecter',
      },
      forgotPassword: {
        title: 'Mot de passe oublié',
        description:
          'Indiquez votre adresse e-mail : si un compte existe, nous y enverrons un lien de réinitialisation.',
        emailLabel: 'Adresse e-mail',
        submit: 'Envoyer le lien',
        submitting: 'Envoi en cours…',
        successTitle: 'Vérifiez votre boîte mail',
        successMessage:
          'Si un compte existe pour {{email}}, un lien de réinitialisation vient d’y être envoyé. Le lien reste valable une heure.',
        backToLogin: 'Retour à la connexion',
      },
      resetPassword: {
        title: 'Nouveau mot de passe',
        description: 'Choisissez un nouveau mot de passe pour votre compte.',
        passwordLabel: 'Nouveau mot de passe',
        confirmPasswordLabel: 'Confirmer le mot de passe',
        submit: 'Enregistrer le mot de passe',
        submitting: 'Enregistrement en cours…',
        successTitle: 'Mot de passe mis à jour',
        successMessage: 'Votre mot de passe a bien été modifié. Vous pouvez vous connecter.',
        loginLink: 'Se connecter',
        invalidToken:
          'Ce lien de réinitialisation est invalide ou a expiré. Demandez un nouveau lien depuis « Mot de passe oublié ».',
      },
      verifyEmail: {
        title: 'Vérification de votre e-mail',
        verifying: 'Vérification en cours…',
        successTitle: 'E-mail vérifié',
        successMessage:
          'Votre adresse est confirmée. Vous pouvez maintenant vous connecter et accéder à toutes les fonctions.',
        loginLink: 'Se connecter',
        invalidToken:
          'Ce lien de vérification est invalide ou a expiré (24 heures). Demandez un nouveau lien depuis la page d’inscription.',
      },
      validation: {
        email: 'Adresse e-mail invalide.',
        passwordMinLength: 'Le mot de passe doit contenir au moins {{count}} caractères.',
        passwordMismatch: 'Les deux mots de passe ne correspondent pas.',
        required: 'Ce champ est obligatoire.',
      },
      errors: {
        invalidCredentials: 'Adresse e-mail ou mot de passe incorrect.',
        network: 'Impossible de contacter le serveur. Vérifiez votre connexion puis réessayez.',
        server: 'Une erreur est survenue côté serveur. Réessayez dans un instant.',
        rateLimited: 'Trop de demandes : réessayez dans une minute.',
      },
    },
    appShell: {
      loading: 'Chargement de l’application…',
      nav: {
        label: 'Navigation principale',
        dashboard: 'Tableau de bord',
        sessions: 'Séances',
        athletes: 'Sportifs',
        devices: 'Appareils',
        exercises: 'Exercices',
        placements: 'Placements',
        comparisons: 'Comparaisons',
        reports: 'Rapports',
        settings: 'Paramètres',
      },
      sidebar: {
        collapse: 'Réduire la barre latérale',
        expand: 'Déplier la barre latérale',
      },
      topbar: {
        openMenu: 'Ouvrir la navigation',
        signOut: 'Se déconnecter',
        signingOut: 'Déconnexion…',
        appearance: 'Apparence',
        athleteSlot: 'Sélecteur d’athlète (à venir)',
        notifications: 'Notifications (à venir)',
        themeSystem: 'Système',
        themeLight: 'Clair',
        themeDark: 'Sombre',
      },
      unverifiedBanner: {
        title: 'Adresse e-mail non vérifiée',
        message:
          'Le partage et l’export des données restent indisponibles tant que votre adresse n’est pas confirmée.',
        resendButton: 'Renvoyer l’e-mail de vérification',
        sent: 'E-mail renvoyé, vérifiez votre boîte mail.',
      },
    },
    appDashboard: {
      title: 'Tableau de bord',
      welcome: 'Bonjour, {{name}}',
      placeholderTitle: 'Bienvenue dans votre espace',
      placeholderMessage:
        'Le contenu du tableau de bord arrive dans une prochaine étape. En attendant, explorez la navigation.',
    },
    errors: {
      offlineBanner: 'Vous êtes hors ligne : les mises à jour reprendront au retour du réseau.',
      networkToast: 'Impossible de contacter le serveur. Vérifiez votre connexion.',
      permissionDeniedTitle: 'Accès refusé',
      permissionDeniedMessage:
        'Votre compte ne dispose pas des droits nécessaires pour cette action.',
      boundaryTitle: 'Une erreur est survenue',
      boundaryMessage:
        'Cette page a rencontré un problème inattendu. Rechargez-la ou revenez au tableau de bord.',
      reload: 'Recharger la page',
      backToDashboard: 'Retour au tableau de bord',
    },
    // Site vitrine (F04) — textes provisoires, à faire relire par la rédaction
    // (TODO(copy)) ; le nom du produit vient de VITE_APP_NAME (`{{app}}`).
    marketing: {
      nav: {
        skipToContent: 'Aller au contenu principal',
        sectionsLabel: 'Sections du site',
        product: 'Produit',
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
        title: 'L’effort musculaire, enfin visible.',
        subtitle:
          '{{app}} relie un capteur léger à votre ordinateur : activité des muscles, mouvement, analyses en ligne. Des repères objectifs pour chaque séance.',
        ctaStart: 'Commencer',
        ctaLogin: 'Se connecter',
      },
      howItWorks: {
        title: 'Comment ça marche',
        intro: 'Trois étapes, sans configuration compliquée.',
        step1Title: 'Brancher le capteur',
        step1Text:
          'Le module se connecte à votre Mac et reçoit le signal musculaire en temps réel.',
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
        progressText:
          'Vos indicateurs s’accumulent séance après séance pour révéler les tendances.',
        sharingTitle: 'Partage maîtrisé',
        sharingText: 'Donnez accès à votre coach comme vous le souhaitez : explicite et révocable.',
      },
      preview: {
        title: 'Un aperçu de l’application',
        intro:
          'Maquette construite avec les vrais composants — données fictives pour la démonstration.',
        stats: {
          volumeLabel: 'Volume cette semaine',
          volumeUnit: 'h',
          volumeDelta: '+1 h vs semaine dernière',
          loadLabel: 'Charge relative (indicateur indirect)',
          loadUnit: '%',
          loadDelta: '-12 % vs semaine dernière',
          sessionsLabel: 'Séances analysées',
          sessionsDelta: '+2 cette semaine',
        },
        signalTitle: 'Activité musculaire',
        signalSubtitle: 'Séance du 12 nov. — épaule droite (données fictives)',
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
        title: 'Vos données vous appartiennent',
        intro:
          'Par défaut, vos données sont privées. C’est vous qui décidez de ce qui est partagé, et avec qui.',
        sharingTitle: 'Partage explicite',
        sharingText:
          'Aucun partage sans votre action : chaque accès accordé à un coach est une décision consciente.',
        revocableTitle: 'Révocable à tout moment',
        revocableText:
          'Retirez l’accès en un clic ; vous restez le seul propriétaire de vos données.',
        privateTitle: 'Privées par défaut',
        privateText:
          'Vos séances ne sont visibles que par vous, jusqu’à ce que vous décidiez l’inverse.',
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
        intro: 'Les formules et les prix seront annoncés au lancement.',
        badge: 'À venir',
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
        a5: 'Les tarifs et les modalités d’accès seront annoncés au lancement.',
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
        // Domaine réservé (RFC 2606) en attendant l'adresse définitive. TODO(copy)
        contactEmail: 'contact@emg.example',
        rights: '© {{year}} {{app}}. Tous droits réservés.',
        provisional: 'Site en préparation — contenus et tarifs provisoires.',
      },
      legal: {
        updated: 'Dernière mise à jour : {{date}}',
        provisionalNotice:
          'Ce document est un modèle provisoire, à faire valider par un professionnel du droit avant publication.',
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
            'Capteur EMG et IMU, analyses en ligne, partage maîtrisé avec votre coach. {{app}} transforme chaque séance d’entraînement en repères objectifs.',
        },
        mentions: {
          title: 'Mentions légales — {{app}}',
          description: 'Mentions légales du site {{app}} (modèle provisoire).',
        },
        privacy: {
          title: 'Politique de confidentialité — {{app}}',
          description:
            'Comment vos données sont collectées, protégées et partagées sur {{app}} (modèle provisoire).',
        },
        cgu: {
          title: 'Conditions générales d’utilisation — {{app}}',
          description: 'Conditions d’utilisation du service {{app}} (modèle provisoire).',
        },
      },
    },
    notFound: {
      title: 'Page introuvable',
      description: 'La page demandée n’existe pas ou a été déplacée.',
      backHome: 'Retour à l’accueil',
    },
    language: {
      // Le libellé visible (langue cible) doit être contenu dans le nom
      // accessible (règle axe label-content-name-mismatch).
      switchTo: 'Passer en {{language}}',
      fr: 'Français',
      en: 'English',
    },
    designDemo: {
      eyebrow: 'Développement',
      title: 'Design system « Apple »',
      description:
        'Tous les composants et états du design system, en clair et en sombre. Réservé à l’environnement de développement.',
      themeLabel: 'Thème',
      themes: {
        system: 'Système',
        light: 'Clair',
        dark: 'Sombre',
      },
      tokens: {
        title: 'Tokens',
        description: 'Couleurs, rayons, ombres et palettes de graphiques (tokens.css).',
        colors: 'Couleurs',
        radii: 'Rayons',
        shadows: 'Ombres',
        chartPalette: 'Palettes de graphiques',
        categorical: 'Catégorielle (8)',
        sequential: 'Séquentielle (5)',
      },
      typography: {
        title: 'Typographie',
        description: 'Pile système d’abord, Inter auto-hébergée en repli ; tailles fluides.',
        display: 'Titre d’affichage (display)',
        pageTitle: 'Titre de page (title)',
        sectionTitle: 'Titre de section (heading)',
        subheading: 'Sous-titre (subheading)',
        body: 'Texte courant : une information principale par carte, beaucoup d’espace.',
        small: 'Petit texte secondaire, pour les mentions et aides.',
      },
      buttons: {
        title: 'Boutons',
        description: 'Variantes, tailles, icônes et état désactivé.',
        primary: 'Primaire',
        secondary: 'Secondaire',
        ghost: 'Discret',
        destructive: 'Destructif',
        withIcon: 'Avec icône',
        iconOnly: 'Icône seule',
        small: 'Petit',
        large: 'Grand',
        disabled: 'Désactivé',
      },
      formControls: {
        title: 'Champs de formulaire',
        description: 'Contrôles liés à React Hook Form + Zod : libellé, aide, erreur.',
        nameLabel: 'Nom de la séance',
        namePlaceholder: 'Ex. Tirés 5 × 5',
        nameHelp: 'Visible par les coachs autorisés.',
        nameError: 'Ce champ est obligatoire.',
        messageLabel: 'Notes',
        messagePlaceholder: 'Commentaires, ressentis…',
        sensorLabel: 'Capteur',
        sensorPlaceholder: 'Choisir un capteur…',
        sensors: {
          chest: 'Pectoraux',
          triceps: 'Triceps',
          quadriceps: 'Quadriceps',
        },
        notificationsLabel: 'Recevoir les notifications',
        frequencyLabel: 'Fréquence de mesure',
        frequencies: {
          hourly: 'Horaire',
          daily: 'Quotidienne',
          weekly: 'Hebdomadaire',
        },
        thresholdLabel: 'Seuil d’alerte (% MVC)',
        periodLabel: 'Période',
        periods: {
          week: 'Semaine',
          month: 'Mois',
          year: 'Année',
        },
        submit: 'Enregistrer la séance',
      },
      overlays: {
        title: 'Calques et navigation',
        description:
          'Onglets, accordéon, dialogues, panneaux, menus et infobulles (Échap pour fermer).',
        tabsLabel: 'Onglets',
        tabSessions: 'Séances',
        tabSignals: 'Signaux',
        tabReports: 'Rapports',
        tabContent: 'Contenu de l’onglet « {{tab}} ».',
        accordionLabel: 'Accordéon',
        questionA: 'Pourquoi une comparaison est-elle marquée « approximative » ?',
        answerA:
          'Les capteurs, placements ou durées diffèrent légèrement entre les séances ; le niveau exact est calculé par le backend.',
        questionB: 'Comment sont présentées les valeurs en % MVC ?',
        answerB:
          'Elles ne s’affichent que si le backend les fournit, avec leurs réserves de lecture.',
        dialogOpen: 'Ouvrir le dialogue',
        dialogTitle: 'Supprimer la séance ?',
        dialogDescription:
          'Cette action est irréversible : les données de la séance seront définitivement supprimées.',
        dialogCancel: 'Annuler',
        dialogConfirm: 'Supprimer',
        sheetOpen: 'Ouvrir le panneau latéral',
        sheetTitle: 'Détails de l’athlète',
        sheetDescription: 'Informations et réglages du profil actif.',
        popoverOpen: 'Filtres',
        popoverTitle: 'Filtres de la vue',
        popoverDescription: 'Appliqués à la vue courante.',
        menuLabel: 'Options',
        menuItemDuplicate: 'Dupliquer',
        menuItemRename: 'Renommer',
        menuItemDelete: 'Supprimer',
        tooltipTrigger: 'Survolez-moi',
        tooltipText: 'Infobulle au survol et au focus clavier.',
      },
      feedback: {
        title: 'Retour visuel',
        description: 'Badges, squelettes, progression, séparateur, avatar et toasts.',
        badgesLabel: 'Badges',
        badgeVariants: {
          default: 'Défaut',
          primary: 'Primaire',
          secondary: 'Secondaire',
          outline: 'Contour',
          success: 'Succès',
          warning: 'Alerte',
          destructive: 'Destructif',
        },
        skeletonLabel: 'Squelette de chargement',
        progressLabel: 'Progression du traitement (65 %)',
        toastOpen: 'Afficher un toast',
        toastTitle: 'Séance enregistrée',
        toastDescription: 'Les données ont bien été transmises au backend.',
      },
      business: {
        title: 'Composants métier',
        description:
          'Briques réutilisables des écrans : indicateurs, graphiques, statuts, comparabilité et réserves.',
        sessionStatuses: 'Statuts de séance',
        analysisStatuses: 'Statuts d’analyse',
        comparabilityLabel: 'Comparabilité',
        caveatsLabel: 'Réserves (exemple)',
        caveatA: 'Capteurs différents entre les deux séances.',
        caveatB: 'Durées inégales : le volume total n’est pas comparable directement.',
        caveatC: 'La fatigue est un indicateur indirect, pas une mesure physiologique.',
        statCardsLabel: 'Cartes d’indicateurs',
        stats: {
          volume: 'Volume hebdomadaire',
          volumeUnit: 'min',
          volumeDelta: '+12 % vs semaine dernière',
          fatigue: 'Indice de fatigue (indirect)',
          fatigueUnit: '/ 100',
          fatigueDelta: '+8 pts vs semaine dernière',
          peakPower: 'Puissance de pointe',
          peakPowerUnit: 'W',
        },
        chartsLabel: 'Cartes de graphique',
        chartTitle: 'Volume par jour',
        chartDescription: 'Minutes d’effort, 7 derniers jours.',
        legendCurrent: 'Semaine courante',
        legendPrevious: 'Semaine précédente',
        days: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
        chartLoading: 'État chargement',
        chartError: 'État erreur',
        chartEmpty: 'État vide',
        emptyChartMessage: 'Aucune donnée sur cette période.',
        emptyChartAction: 'Élargir la période',
        tableLabel: 'Table de données',
        tableDescription:
          'Tri intra-page, pagination alignée sur le backend (page / count) et version cartes sur mobile.',
        columns: {
          name: 'Séance',
          date: 'Date',
          status: 'Statut',
        },
        sessions: [
          'Tirés 5 × 5 — pectoraux',
          'Échauffement + tirés courts',
          'Séries progressives triceps',
          'Maintien isométrique',
          'Test de référence quadriceps',
        ],
        dates: ['12 nov. 2026', '11 nov. 2026', '8 nov. 2026', '5 nov. 2026', '3 nov. 2026'],
      },
    },
    devStatus: {
      eyebrow: 'Développement',
      title: 'État de la pile de dev',
      description:
        'Diagnostic local : état du backend, versions et disponibilité des endpoints. Réservé à l’environnement de développement.',
      apiSection: 'API',
      checks: {
        app: 'Application',
        database: 'Base de données',
        redis: 'Redis',
      },
      versionsSection: 'Versions',
      schemaVersion: 'Schéma OpenAPI',
      protocolVersion: 'Protocole d’acquisition',
      unknownVersion: '—',
      userSection: 'Utilisateur connecté',
      notConnected: 'Non connecté (aucun jeton fourni).',
      tokenLabel: 'Jeton d’accès (optionnel)',
      tokenHint:
        'Collez un jeton d’accès JWT pour sonder les endpoints protégés. Conservé dans ce navigateur uniquement, jamais utilisé hors de cette page.',
      tokenSave: 'Enregistrer',
      tokenClear: 'Effacer',
      endpointsSection: 'Disponibilité du backend',
      endpointsHint:
        'Les endpoints « Absents » correspondent à des features backend pas encore prêtes ; ils alimentent la liste des mocks (docs/MOCKS.md).',
      columns: {
        endpoint: 'Endpoint',
        path: 'Chemin',
        feature: 'Feature',
        status: 'État',
      },
      statuses: {
        present: 'Présent',
        absent: 'Absent',
        protected: 'Protégé',
        error: 'Erreur',
      },
      endpoints: {
        health: 'Santé de l’API',
        usersMe: 'Profil utilisateur',
        athletes: 'Athlètes',
        coaches: 'Coaches',
        accessGrants: 'Autorisations d’accès',
        devices: 'Capteurs',
        deviceModels: 'Modèles de capteurs',
        exercises: 'Exercices',
        muscles: 'Muscles',
        workouts: 'Programmes',
        setups: 'Placements',
        sessions: 'Séances',
      },
      loading: 'Sondage du backend…',
      errorTitle: 'Le sondage a échoué',
      retry: 'Réessayer',
    },
  },
} as const

/** Remplace les littéraux par `string` tout en conservant l'arbre de clés. */
type Stringify<T> = {
  [K in keyof T]: T[K] extends string ? string : Stringify<T[K]>
}

/** Forme des ressources ; les autres langues doivent la respecter. */
export type Translation = Stringify<typeof fr.translation>
