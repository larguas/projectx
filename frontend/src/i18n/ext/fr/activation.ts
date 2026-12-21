// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — ACTIVATION (fr).
export const activation = {
  title: 'Autoriser une application',
  description:
    'Saisissez le code affiché par l’application pour lui accorder l’accès à votre compte. Votre mot de passe n’est jamais demandé dans l’application.',
  clientUnknown: 'Une application demande l’accès à votre compte.',
  clientKnown: 'Autoriser {{name}} ?',
  clientTypePcAgent: 'Module PC',
  clientTypeMobile: 'Application mobile',
  clientMeta: '{{type}} · v{{version}}',
  codeLabel: 'Code d’activation',
  codePlaceholder: 'XXXX-XXXX',
  cancel: 'Annuler',
  approve: 'Autoriser',
  deny: 'Refuser',
  approving: 'Autorisation en cours…',
  denying: 'Refus en cours…',
  successTitle: 'Application autorisée',
  successMessage:
    'L’application peut maintenant se connecter à votre compte. Vous pouvez fermer cette page.',
  deniedTitle: 'Demande refusée',
  deniedMessage: 'La demande n’a pas été autorisée. L’application pourra demander un nouveau code.',
  retryWithAnotherCode: 'Réessayer avec un autre code',
  errors: {
    invalidCode: 'Ce code est invalide ou inconnu.',
    expired: 'Ce code a expiré. Demandez un nouveau code dans l’application, puis réessayez.',
    conflict: 'Cette demande a déjà été traitée.',
    unauthenticated: 'Votre session a expiré. Reconnectez-vous puis réessayez.',
    rateLimited: 'Trop de tentatives : réessayez dans une minute.',
    network: 'Impossible de contacter le serveur. Vérifiez votre connexion puis réessayez.',
    server: 'Une erreur est survenue côté serveur. Réessayez dans un instant.',
  },
}
