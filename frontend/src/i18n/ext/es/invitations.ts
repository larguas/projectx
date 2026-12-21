// Brouillon i18n (es) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Traduit de frontend/src/i18n/ext/en — INVITATIONS (es).
export const invitations = {
  title: 'Invitaciones recibidas',
  description: 'Atletas te han propuesto darte acceso a sus datos.',
  columns: {
    scopes: 'Acceso propuesto',
    status: 'Estado',
    expiresAt: 'Expira el',
  },
  noExpiry: 'Sin límite de tiempo',
  from: 'Invitación de {{name}}',
  fromUnknown: 'Invitación recibida',
  acceptButton: 'Aceptar',
  accepting: 'Aceptando…',
  accepted: 'Invitación aceptada: este atleta aparece ahora en « Mis atletas ».',
  denyButton: 'Rechazar',
  denying: 'Rechazando…',
  denied: 'Invitación rechazada.',
  expiredNote: 'Esta invitación ha caducado y ya no se puede aceptar.',
  emptyTitle: 'Ninguna invitación todavía',
  emptyMessage: 'Cuando un atleta comparta sus datos contigo, la invitación aparecerá aquí.',
  errors: {
    grantExpired: 'Esta invitación ha caducado. Pide al atleta que cree una nueva compartición.',
    notFound: 'Esta invitación ya no existe.',
    forbidden: 'No puedes procesar esta invitación.',
    conflict: 'Esta invitación ya ha sido procesada.',
  },
}
