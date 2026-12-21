// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — INVITATIONS (fr).
export const invitations = {
  title: 'Invitations reçues',
  description: 'Des sportifs vous proposent d’accéder à leurs données.',
  columns: {
    scopes: 'Accès proposés',
    status: 'Statut',
    expiresAt: 'Expire le',
  },
  noExpiry: 'Sans limite de durée',
  from: 'Invitation de {{name}}',
  fromUnknown: 'Invitation reçue',
  acceptButton: 'Accepter',
  accepting: 'Acceptation en cours…',
  accepted: 'Invitation acceptée : ce sportif apparaît dans « Mes sportifs ».',
  denyButton: 'Refuser',
  denying: 'Refus en cours…',
  denied: 'Invitation refusée.',
  expiredNote: 'Cette invitation a expiré et ne peut plus être acceptée.',
  emptyTitle: 'Aucune invitation pour le moment',
  emptyMessage: 'Quand un sportif partagera ses données avec vous, l’invitation apparaîtra ici.',
  errors: {
    grantExpired: 'Cette invitation a expiré. Demandez au sportif de créer un nouveau partage.',
    notFound: 'Cette invitation n’existe plus.',
    forbidden: 'Vous ne pouvez pas traiter cette invitation.',
    conflict: 'Cette invitation a déjà été traitée.',
  },
}
