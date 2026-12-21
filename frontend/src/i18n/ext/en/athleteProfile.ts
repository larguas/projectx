// Extension web — namespaces non partagés. Source : frontend/src/i18n/en + mobile/src/i18n/locales/en — ATHLETEPROFILE (en).
export const athleteProfile = {
  title: 'My athlete profile',
  description: 'Your physical and sport information, used for the analyses.',
  activateTitle: 'Activate your athlete profile',
  activateMessage:
    'Create your profile to track your sessions and share your data with your coaches or team.',
  activateButton: 'Activate my athlete profile',
  activating: 'Activating…',
  form: {
    dateOfBirthLabel: 'Date of birth',
    sexLabel: 'Sex',
    sexUnspecified: 'Not specified',
    sexMale: 'Male',
    sexFemale: 'Female',
    sexNonBinary: 'Non-binary',
    heightCmLabel: 'Height (cm)',
    weightKgLabel: 'Weight (kg)',
    weightKgHint:
      'This weight is recorded as today’s weigh-in in the weight tracking — no need to enter it twice.',
    dominantSideLabel: 'Dominant side',
    sideUnspecified: 'Not specified',
    sideLeft: 'Left',
    sideRight: 'Right',
    sportLabel: 'Main sport',
    notesLabel: 'Notes',
    notesPlaceholder: 'Injuries, goals, context…',
  },
  save: 'Save',
  saving: 'Saving…',
  saved: 'Profile updated.',
  activated: 'Athlete profile activated.',
  validation: {
    dateOfBirthRequired: 'Date of birth is required.',
    heightRange: 'Height must be between {{min}} and {{max}} cm.',
    weightRange: 'Weight must be between {{min}} and {{max}} kg.',
  },
}
