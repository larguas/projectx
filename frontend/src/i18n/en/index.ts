import type { Translation } from '../fr'

/** Ressources anglaises (même forme que le français, garanti par les types). */
export const en: { translation: Translation } = {
  translation: {
    home: {
      title: 'Welcome',
      description:
        'The application foundation is in place: screens will arrive with upcoming features.',
    },
    notFound: {
      title: 'Page not found',
      description: 'The page you requested does not exist or has been moved.',
      backHome: 'Back to home',
    },
    language: {
      label: 'Change language',
      fr: 'Français',
      en: 'English',
    },
    devStatus: {
      eyebrow: 'Development',
      title: 'Dev stack status',
      description:
        'Local diagnostics: backend health, versions and endpoint availability. Development environment only.',
      apiSection: 'API',
      checks: {
        app: 'Application',
        database: 'Database',
        redis: 'Redis',
      },
      versionsSection: 'Versions',
      schemaVersion: 'OpenAPI schema',
      protocolVersion: 'Acquisition protocol',
      unknownVersion: '—',
      userSection: 'Logged-in user',
      notConnected: 'Not logged in (no token provided).',
      tokenLabel: 'Access token (optional)',
      tokenHint:
        'Paste a JWT access token to probe protected endpoints. Kept in this browser only, never used outside this page.',
      tokenSave: 'Save',
      tokenClear: 'Clear',
      endpointsSection: 'Backend availability',
      endpointsHint:
        '“Absent” endpoints correspond to backend features that are not ready yet; they feed the mock list (docs/MOCKS.md).',
      columns: {
        endpoint: 'Endpoint',
        path: 'Path',
        feature: 'Feature',
        status: 'Status',
      },
      statuses: {
        present: 'Present',
        absent: 'Absent',
        protected: 'Protected',
        error: 'Error',
      },
      endpoints: {
        health: 'API health',
        usersMe: 'User profile',
        athletes: 'Athletes',
        coaches: 'Coaches',
        accessGrants: 'Access grants',
        devices: 'Devices',
        deviceModels: 'Device models',
        exercises: 'Exercises',
        muscles: 'Muscles',
        workouts: 'Workouts',
        setups: 'Setups',
        sessions: 'Sessions',
      },
      loading: 'Probing the backend…',
      errorTitle: 'The probe failed',
      retry: 'Retry',
    },
  },
}
