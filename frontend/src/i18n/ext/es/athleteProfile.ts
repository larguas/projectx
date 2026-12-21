// Brouillon i18n (es) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Traduit de frontend/src/i18n/ext/en — ATHLETEPROFILE (es).
export const athleteProfile = {
  title: 'Mi perfil de atleta',
  description: 'Tu información física y deportiva, utilizada para los análisis.',
  activateTitle: 'Activa tu perfil de atleta',
  activateMessage:
    'Crea tu perfil para seguir tus sesiones y compartir tus datos con tus entrenadores o tu equipo.',
  activateButton: 'Activar mi perfil de atleta',
  activating: 'Activando…',
  form: {
    dateOfBirthLabel: 'Fecha de nacimiento',
    sexLabel: 'Sexo',
    sexUnspecified: 'No especificado',
    sexMale: 'Hombre',
    sexFemale: 'Mujer',
    sexNonBinary: 'No binario',
    heightCmLabel: 'Altura (cm)',
    weightKgLabel: 'Peso (kg)',
    weightKgHint:
      'Este peso se registra como el pesaje de hoy en el seguimiento de peso — no hace falta introducirlo dos veces.',
    dominantSideLabel: 'Lado dominante',
    sideUnspecified: 'No especificado',
    sideLeft: 'Izquierdo',
    sideRight: 'Derecho',
    sportLabel: 'Deporte principal',
    notesLabel: 'Notas',
    notesPlaceholder: 'Lesiones, objetivos, contexto…',
  },
  save: 'Guardar',
  saving: 'Guardando…',
  saved: 'Perfil actualizado.',
  activated: 'Perfil de atleta activado.',
  validation: {
    dateOfBirthRequired: 'La fecha de nacimiento es obligatoria.',
    heightRange: 'La altura debe estar entre {{min}} y {{max}} cm.',
    weightRange: 'El peso debe estar entre {{min}} y {{max}} kg.',
  },
}
