// Extension web — namespaces non partagés. Source : frontend/src/i18n/en + mobile/src/i18n/locales/en — INVITATIONS (en).
export const invitations = {
  title: 'Received invitations',
  description: 'Athletes have proposed to give you access to their data.',
  columns: {
    scopes: 'Proposed access',
    status: 'Status',
    expiresAt: 'Expires on',
  },
  noExpiry: 'No time limit',
  from: 'Invitation from {{name}}',
  fromUnknown: 'Received invitation',
  acceptButton: 'Accept',
  accepting: 'Accepting…',
  accepted: 'Invitation accepted: this athlete now appears in “My athletes”.',
  denyButton: 'Decline',
  denying: 'Declining…',
  denied: 'Invitation declined.',
  expiredNote: 'This invitation has expired and can no longer be accepted.',
  emptyTitle: 'No invitation yet',
  emptyMessage: 'When an athlete shares their data with you, the invitation will appear here.',
  errors: {
    grantExpired: 'This invitation has expired. Ask the athlete to create a new share.',
    notFound: 'This invitation no longer exists.',
    forbidden: 'You cannot process this invitation.',
    conflict: 'This invitation has already been processed.',
  },
}
