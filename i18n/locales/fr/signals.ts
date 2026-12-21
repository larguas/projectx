// Pack partagé i18n — revue humaine obligatoire (frontend/docs/F25-i18n-multilingue.md). Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — SIGNALS (fr).
export const signals = {
    resize: {
        ariaLabel: 'Redimensionner la hauteur du graphique',
    },
    resolution: {
        indicator: 'Affichage décimé : min/max par pixel ({{count}} buckets)',
    },
    range: {
        duration: 'durée {{duration}}',
    },
    layers: {
        ariaLabel: 'Couches et canaux à afficher',
        all: 'Tous',
        none: 'Aucun',
        overlay: 'Superposer les canaux',
        normalize: 'Normaliser l’axe (÷ max par canal)',
        normalizeWarning:
            'Les amplitudes deviennent comparables entre canaux ; les valeurs absolues ne sont plus représentées.',
    },
    dataTypes: {
        emg_raw: 'EMG brut',
        emg_rectified: 'EMG redressé',
        emg_envelope: 'Enveloppe EMG',
        imu_accel: 'Accélération (IMU)',
        imu_gyro: 'Gyroscope (IMU)',
    },
    annotations: {
        title: 'Annotations',
        set_start: 'Début de série',
        set_end: 'Fin de série',
        rep_start: 'Début de répétition',
        rep_end: 'Fin de répétition',
        note: 'Note',
        artifact: 'Artefact',
        sync_pulse: 'Pulsation de synchronisation',
    },
    states: {
        refreshing: 'Mise à jour des signaux…',
        notCompletedTitle: 'Signaux non disponibles',
        notCompletedMessage:
            'Les signaux s’affichent pendant l’enregistrement et une fois la séance terminée. Cette séance n’a pas d’enregistrement exploitable (créée, annulée ou échouée).',
        noDataTitle: 'Aucun signal enregistré',
        noDataMessage: 'Cette séance ne contient aucun flux de données à afficher.',
        channelUnavailable: 'Données indisponibles pour ce canal.',
        waitingFirstDataTitle: 'En attente des premiers blocs…',
        waitingFirstDataMessage:
            'Le signal s’affichera ici dès que des données seront reçues pendant l’enregistrement.',
    },
    plot: {
        ariaLabel:
            'Graphique du signal {{label}} — flèches : déplacer le curseur, molette ou +/− : zoomer, Maj + glisser : déplacer la fenêtre, double-clic ou Échap : réinitialiser',
    },
    minimap: {
        ariaLabel:
            'Vue d’ensemble de la séance — flèches : déplacer la fenêtre, +/− : zoomer, Début/Fin : début ou fin, Échap : toute la séance',
    },
    export: {
        button: 'Exporter en PNG',
    },
    devices: {
        title: 'Alignement multi-appareils (décalages horloge)',
        offset: '{{name}} : {{offset}} ms',
    },
    summary: {
        label: 'Résumé des signaux affichés',
        channel:
            '{{label}} : minimum {{min}}, maximum {{max}}{{unitsPart}} sur une durée de {{duration}}.',
        unitsPart: ' ({{units}})',
    },
}
