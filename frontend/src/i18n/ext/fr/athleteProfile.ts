// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — ATHLETEPROFILE (fr).
export const athleteProfile = {
  title: 'Mon profil sportif',
  description: 'Vos informations physiques et sportives, utilisées pour les analyses.',
  activateTitle: 'Activez votre profil sportif',
  activateMessage:
    'Créez votre profil pour suivre vos séances et partager vos données avec vos coachs ou votre équipe.',
  activateButton: 'Activer mon profil sportif',
  activating: 'Activation en cours…',
  form: {
    dateOfBirthLabel: 'Date de naissance',
    sexLabel: 'Sexe',
    sexUnspecified: 'Non précisé',
    sexMale: 'Homme',
    sexFemale: 'Femme',
    sexNonBinary: 'Non binaire',
    heightCmLabel: 'Taille (cm)',
    weightKgLabel: 'Poids (kg)',
    weightKgHint:
      'Ce poids s’enregistre comme pesée du jour dans le suivi « Poids » — pas besoin de le ressaisir.',
    dominantSideLabel: 'Côté dominant',
    sideUnspecified: 'Non précisé',
    sideLeft: 'Gauche',
    sideRight: 'Droite',
    sportLabel: 'Sport principal',
    notesLabel: 'Notes',
    notesPlaceholder: 'Blessures, objectifs, contexte…',
  },
  save: 'Enregistrer',
  saving: 'Enregistrement en cours…',
  saved: 'Profil mis à jour.',
  activated: 'Profil sportif activé.',
  validation: {
    dateOfBirthRequired: 'La date de naissance est obligatoire.',
    heightRange: 'La taille doit être comprise entre {{min}} et {{max}} cm.',
    weightRange: 'Le poids doit être compris entre {{min}} et {{max}} kg.',
  },
}
