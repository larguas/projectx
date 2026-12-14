/**
 * Common strings (buttons, states, units, generic statuses).
 * Rule: all visible text goes through i18n — no hard-coded strings.
 */
export const common = {
  retry: 'Retry',
  cancel: 'Cancel',
  confirm: 'Confirm',
  save: 'Save',
  create: 'Create',
  delete: 'Delete',
  edit: 'Edit',
  close: 'Close',
  back: 'Back',
  next: 'Next',
  done: 'Done',
  loading: 'Loading…',
  offline: 'Offline — data will be synced once reconnected',
  search: 'Search',
  filter: 'Filter',
  all: 'All',
  none: 'None',
  optional: 'optional',
  required: 'required',
  seeMore: 'See more',
  seeLess: 'See less',
  yes: 'Yes',
  no: 'No',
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
  /** Session statuses (mirrors the backend). */
  sessionStatus: {
    created: 'Created',
    recording: 'Recording',
    paused: 'Paused',
    completed: 'Completed',
    cancelled: 'Cancelled',
    failed: 'Failed',
  },
  /** Analysis statuses (mirrors the backend). */
  analysisStatus: {
    pending: 'Pending',
    running: 'Running',
    succeeded: 'Succeeded',
    failed: 'Failed',
  },
  /** Comparability levels (come from the backend, never recomputed). */
  comparability: {
    identical: 'Identical',
    equivalent: 'Equivalent',
    approximate: 'Approximate',
    different: 'Different',
    unknown: 'Unknown',
  },
};

export type CommonTranslations = typeof common;