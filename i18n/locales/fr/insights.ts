// Pack partagé i18n — revue humaine obligatoire (frontend/docs/F25-i18n-multilingue.md). Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — INSIGHTS (fr).
export const insights = {
    title: 'Insights',
    description:
        'Lecture structurée de la séance : muscles, mouvement, indicateur de fatigue, équilibre gauche/droite et progression.',
    algorithmVersion: 'Version de l’algorithme {{version}}',
    side: {
        left: 'Gauche',
        right: 'Droit',
    },
    sufficiency: {
        sufficient: 'Données suffisantes',
        limited: 'Données limitées',
        insufficient: 'Données insuffisantes',
    },
    insufficientMessage:
        'Il n’y a pas assez de données pour calculer cet indicateur. Aucune interprétation n’est possible.',
    errors: {
        notCompleted:
            'La séance n’est pas terminée : les insights seront disponibles une fois l’analyse effectuée.',
        noRun: 'Aucune analyse disponible pour cette séance : les insights ne peuvent pas être calculés.',
    },
    cards: {
        muscle: {
            title: 'Activité musculaire',
            summary: 'Les trois canaux les plus actifs de la séance, par RMS moyen.',
            noMuscleDeclared: 'Muscle non déclaré',
            share: '{{value}} % du total du top 3',
        },
        movement: {
            title: 'Mouvement',
            summary: 'Répétitions et normes IMU sur la séance.',
            repetitionCount: 'Nombre de répétitions',
            angularSpeedMean: 'Vitesse angulaire moyenne',
            accelNormMean: 'Norme d’accélération moyenne',
            duration: 'Durée (s)',
        },
        fatigue: {
            title: 'Indicateur de fatigue',
            summary:
                'Indicateur indirect fondé sur la dérive de fréquence médiane entre première et deuxième moitié de séance — ce n’est pas une mesure physiologique.',
            drift: 'Dérive de fréquence médiane',
            directionLabel: 'Direction de la dérive',
            windowsUsed: 'Fenêtres analysées (par moitié)',
            direction: {
                increase: 'Dérive ascendante',
                decrease: 'Dérive descendante',
                stable: 'Stable',
            },
        },
        balance: {
            title: 'Équilibre gauche/droite',
            summary: 'Comparaison gauche/droite des muscles du placement déclaré.',
            left: 'Gauche',
            right: 'Droit',
            diff: 'Écart',
            notComparable:
                'Cette séance ne permet pas de comparer les deux côtés. Aucun écart chiffré n’est présenté.',
        },
        progress: {
            title: 'Progression vs séance précédente',
            summary: 'Comparabilité avec la séance analysée la plus récente.',
            level: 'Comparabilité',
            noPrevious: 'Aucune séance analysée antérieure à comparer.',
            reasonsTitle: 'Raisons',
        },
    },
    caveats: {
        setup_not_declared: 'Placement non déclaré : les analyses comparatives sont limitées.',
        no_applicable_calibration:
            'Aucune calibration applicable : valeurs non exprimées en % MVC.',
        low_signal_quality: 'Qualité du signal dégradée sur une partie de la séance.',
        artifact_sessions_present:
            'Séance(s) marquée(s) « artefact » : exclues de la courbe, à considérer avec prudence.',
        insufficient_windows: 'Pas assez de fenêtres temporelles pour calculer cet indicateur.',
        setup_not_detailed: 'Placement non détaillé : positions et distances non déclarées.',
        one_side_only: 'Un seul côté mesuré : écart gauche/droite non calculable.',
        no_previous_session: 'Aucune séance analysée antérieure à comparer.',
        setup_not_declared_a: 'Séance A : placement non déclaré.',
        setup_not_declared_b: 'Séance B : placement non déclaré.',
        no_applicable_calibration_a:
            'Séance A : aucune calibration applicable (valeurs non exprimées en % MVC).',
        no_applicable_calibration_b:
            'Séance B : aucune calibration applicable (valeurs non exprimées en % MVC).',
        device_model_mismatch: 'Modèles d’appareil différents entre les deux séances.',
        no_analyzed_session: 'Aucune séance analysée sur cette période.',
        unknown: 'Réserve signalée par le serveur ({{code}}).',
    },
    assistant: {
        title: 'Assistant',
        description:
            'Posez une question sur vos données d’entraînement : réponses structurées, jamais de texte libre.',
        disclaimer: 'Cet assistant aide à lire vos mesures. Il ne fournit pas de conseil médical.',
        privacyReminder: 'Vous interrogez les données de {{name}}, pas les vôtres.',
        placeholder: 'Posez une question sur votre entraînement…',
        submit: 'Poser la question',
        suggestionsTitle: 'Questions suggérées',
        suggestion: {
            muscle_load: 'Quels muscles ont été les plus sollicités ?',
            activity_evolution: 'Comment mon activité a-t-elle évolué ?',
            fatigue_trend: 'Quelle est ma tendance de fatigue ?',
            left_right_balance: 'Mon équilibre gauche/droite est-il bon ?',
            general: 'Résume ma dernière séance analysée',
        },
        context: {
            label: 'Contexte de la question',
            session: 'Cette séance',
            period: '30 derniers jours',
        },
        thinking: 'Analyse de votre question…',
        error: 'Votre question n’a pas pu être traitée.',
        retry: 'Réessayer',
        unsupported:
            'Je ne réponds qu’aux questions sur vos données d’entraînement (muscles, activité, indicateur de fatigue, équilibre gauche/droite).',
        medicalRefusal:
            'Je ne peux pas répondre aux questions de santé ou médicales. J’aide à lire vos mesures — pour toute préoccupation médicale, consultez un professionnel de santé.',
        sourcesTitle: 'Sources des données',
        source: {
            session: 'Séance',
            insights: 'Insights',
            progress: 'Progression',
            balance: 'Équilibre',
            muscles: 'Muscles',
            fatigue: 'Indicateur de fatigue',
            unknown: '{{source}}',
        },
        answers: {
            muscleLoad: 'Muscles les plus sollicités',
            activityEvolution: 'Évolution de l’activité',
            firstValue: 'Première valeur',
            lastValue: 'Dernière valeur',
            delta: 'Variation',
            pointsCount: 'Séances analysées : {{count}}',
            fatigueTrend: 'Tendance de fatigue (indicateur indirect)',
            balance: 'Équilibre gauche/droite',
            balancePeriod: 'Période : du {{start}} au {{end}}',
            general: 'Synthèse de la dernière séance analysée',
        },
    },
}
