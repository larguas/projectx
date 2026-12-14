/**
 * Chaînes communes (boutons, états, unités, statuses génériques).
 * Règle : tout texte visible passe par i18n — aucune chaîne en dur.
 */
export const common = {
  retry: 'Réessayer',
  cancel: 'Annuler',
  confirm: 'Confirmer',
  save: 'Enregistrer',
  create: 'Créer',
  delete: 'Supprimer',
  edit: 'Modifier',
  close: 'Fermer',
  back: 'Retour',
  next: 'Suivant',
  done: 'Terminé',
  loading: 'Chargement…',
  offline: 'Hors ligne — les données seront synchronisées à reconnexion',
  search: 'Rechercher',
  filter: 'Filtrer',
  all: 'Tous',
  none: 'Aucun',
  optional: 'facultatif',
  required: 'obligatoire',
  seeMore: 'Voir plus',
  seeLess: 'Voir moins',
  yes: 'Oui',
  no: 'Non',
  units: {
    percent: '%',
    milliseconds: 'ms',
    seconds: 's',
    minutes: 'min',
    hours: 'h',
    hertz: 'Hz',
    kilohertz: 'kHz',
    millivolts: 'mV',
    microvolts: 'µV',
    kilograms: 'kg',
    centimeters: 'cm',
  },
  /** Statuts de séance (miroir du backend). */
  sessionStatus: {
    created: 'Créée',
    recording: 'Enregistrement',
    paused: 'En pause',
    completed: 'Terminée',
    cancelled: 'Annulée',
    failed: 'Échec',
  },
  /** Statuts d'analyse (miroir du backend). */
  analysisStatus: {
    pending: 'En attente',
    running: 'En cours',
    succeeded: 'Succès',
    failed: 'Échec',
  },
  /** Niveaux de comparabilité (viennent du backend, jamais recalculés). */
  comparability: {
    identical: 'Identique',
    equivalent: 'Équivalent',
    approximate: 'Approximatif',
    different: 'Différent',
    unknown: 'Inconnu',
  },
};

export type CommonTranslations = typeof common;