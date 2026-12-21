// Pack partagé i18n — revue humaine obligatoire (frontend/docs/F25-i18n-multilingue.md). Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — ANALYTICS (fr).
export const analytics = {
    side: {
        left: 'Gauche',
        right: 'Droit',
    },
    imuLabel: 'IMU',
    header: {
        algorithmVersion: 'Algorithme v{{version}}',
        processedAt: 'Traité le {{date}}',
    },
    runSelector: {
        ariaLabel: 'Choisir une analyse parmi l’historique',
        pinned: 'Épinglée',
        triggerAuto: 'automatique',
        triggerUser: 'retraitement manuel',
    },
    running: {
        title: 'Analyse en cours…',
        message:
            'Le traitement de la séance est en cours. Les indicateurs s’afficheront dès sa fin ; vous pouvez suivre l’état depuis cet onglet.',
    },
    pending: {
        title: 'Analyse en attente…',
        message: 'La séance a été enregistrée : le traitement démarre dans un instant.',
    },
    failed: {
        title: 'Échec de l’analyse',
        defaultMessage:
            'Le traitement de la séance a échoué sans message précis. Vous pouvez relancer le retraitement.',
        retry: 'Relancer le retraitement',
    },
    noRuns: {
        title: 'Aucune analyse pour cette séance',
        message:
            "Cette séance n'a pas encore produit de résultats d'analyse (séance incomplète ou non traitée).",
    },
    loadingTitle: 'Chargement de l’analyse…',
    metrics: {
        rms: {
            label: 'RMS',
            description:
                'Racine carrée de la moyenne des carrés — amplitude globale de l’activité du muscle.',
        },
        mav: {
            label: 'MAV',
            description: 'Valeur absolue moyenne — amplitude moyenne du signal sur la séance.',
        },
        iemg: {
            label: 'iEMG',
            description:
                'EMG intégrée — activité cumulée dans le temps, sensible au volume d’activation.',
        },
        peak: {
            label: 'Peak',
            description: 'Amplitude de pic maximale atteinte pendant la séance.',
        },
        mean_frequency: {
            label: 'Fréquence moyenne',
            description: 'Fréquence moyenne du spectre du signal.',
        },
        median_frequency: {
            label: 'Fréquence médiane',
            description:
                'Indicateur indirect souvent suivi pour observer la fatigue ; ce n’est pas une mesure physiologique.',
        },
        zero_crossing: {
            label: 'Passage à zéro',
            description:
                'Nombre de franchissements de zéro par seconde — lié à la fréquence du signal.',
        },
        waveform_length: {
            label: 'Longueur d’onde',
            description:
                'Somme des différences absolues entre échantillons consécutifs — forme globale du signal.',
        },
        active_duration: {
            label: 'Durée active',
            description: 'Temps total pendant lequel ce canal a été actif.',
        },
        activation_ratio: {
            label: 'Rapport d’activation',
            description: 'Part de la séance pendant laquelle le muscle était actif.',
        },
        repetition_count: {
            label: 'Répétitions',
            description:
                'Nombre de répétitions détectées ; les annotations manuelles font référence.',
        },
    },
    quality: {
        title: 'Qualité du signal',
        score: 'Score {{score}}/100',
        good: 'Bonne qualité globale du signal.',
        degraded: 'Qualité dégradée sur une partie de la séance.',
        poor: 'Qualité insuffisante : les indicateurs sont à interpréter avec prudence.',
        alertsTitle: 'Alertes',
        rangesTitle: 'Plages problématiques',
    },
    provenance: {
        trigger: 'Traçabilité',
        title: 'Traçabilité du traitement',
        description:
            'Paramètres et contexte enregistrés par le serveur pour ce run — rien n’est recalculé côté interface.',
        algorithmVersion: 'Version de l’algorithme',
        filters: 'Filtrage',
        sampleRate: 'Fréquence d’échantillonnage',
        deviceModel: 'Modèle de capteur',
        calibration: 'Calibration',
        setup: 'Placement',
        protocolVersion: 'Version du protocole',
        processedAt: 'Date de traitement',
        notAvailable: 'Non renseignée',
    },
    reprocess: {
        trigger: 'Retraiter',
        title: 'Retraiter la séance',
        description:
            'Un nouveau run est lancé avec les paramètres ci-dessous ; les analyses précédentes sont conservées.',
        mvcWindowLabel: 'Fenêtre glissante MVC (ms)',
        mvcWindowDescription:
            'Durée de la fenêtre utilisée pour la référence MVC (défaut serveur : 500 ms).',
        errors: {
            mvcWindowRequired: 'Indiquez une durée en millisecondes.',
            mvcWindowInt: 'Valeur entière attendue.',
            mvcWindowMin: 'Minimum : 100 ms.',
            mvcWindowMax: 'Maximum : 2000 ms.',
        },
        submit: 'Lancer le retraitement',
        submitting: 'Lancement…',
        success: 'Retraitement lancé.',
    },
    table: {
        title: 'Indicateurs détaillés',
        exportCsv: 'Exporter en CSV',
        channel: 'Muscle / côté',
        metric: 'Indicateur',
        value: 'Valeur',
        unit: 'Unité',
        mvc: '% MVC',
    },
    caveats: {
        setup_not_declared: 'Placement non déclaré : les analyses comparatives sont limitées.',
        no_applicable_calibration:
            'Aucune calibration applicable : valeurs non exprimées en % MVC.',
        low_signal_quality: 'Qualité du signal dégradée sur une partie de la séance.',
        bandpass_disabled:
            'Passe-bande désactivé : fréquence d’échantillonnage trop basse pour le filtre par défaut — features spectrales non calculées.',
        unknown: 'Réserve signalée par le serveur ({{code}}).',
    },
}
