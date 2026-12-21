// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — BILLING (fr).
export const billing = {
  description:
    'Votre offre, vos quotas et vos actions. Les lectures restent disponibles même en cas de quota dépassé.',
  offerCardTitle: 'Offre actuelle',
  offerCard: {
    period: 'Période du {{start}} au {{end}}',
    periodFrom: 'Période à partir du {{start}}',
    renews: 'Renouvellement le {{date}}',
    cancels: 'Annulation prévue le {{date}}',
    ended: 'Période terminée le {{date}}',
  },
  quotaTitle: 'Quotas',
  quotaDescription:
    'Suivi en temps réel avec avertissement avant le dépassement. Les lectures restent disponibles.',
  gauges: {
    athletesTitle: 'Athlètes',
    sessionsTitle: 'Séances ce mois-ci',
    storageTitle: 'Stockage',
    unlimitedLabel: 'Illimité',
    unlimitedNote: 'Aucun plafond pour cette offre.',
    warningMessage: 'Vous êtes proche du plafond.',
    exceededMessage: 'Plafond atteint — les lectures restent disponibles.',
  },
  actionsTitle: 'Actions',
  cancelButton: 'Annuler l’abonnement',
  cancelLoading: 'Annulation…',
  changeOffer: 'Comparer les offres',
  resumeButton: 'Reprendre l’abonnement',
  resumeLoading: 'Reprise en cours…',
  resumeConflict:
    'Impossible de reprendre pour le moment. Vérifiez votre offre ou choisissez une nouvelle formule.',
  resumeErrorLink: 'Comparer les offres',
  offerEnded: 'Votre abonnement a pris fin. Vous pouvez choisir une nouvelle offre.',
  emptyTitle: 'Aucune offre active',
  emptyMessage: 'Aucune offre n’est associée à votre compte. Explorez les formules pour commencer.',
  emptyCta: 'Comparer les offres',
  errorTitle: 'Chargement impossible',
  errorMessage: 'Impossible de charger votre abonnement pour le moment.',
  degradedNotice:
    'Votre abonnement a des problèmes de paiement — vos données restent consultables.',
  degraded: {
    title: 'Abonnement en difficulté',
    message:
      'Votre abonnement est {{status}}. Votre compte reste consultable, mais pensez à régulariser votre situation.',
    link: 'Gérer mon abonnement',
  },
  cancelSuccessToast: 'Abonnement annulé. Il reste actif jusqu’à la fin de la période.',
  resumeSuccessToast: 'Abonnement repris.',
  cancelConfirmTitle: 'Annuler l’abonnement ?',
  cancelConfirmMessage:
    'L’abonnement restera actif jusqu’au {{date}}. Rien n’est annulé avant cette date.',
  cancelConfirmMessageNoDate: 'L’abonnement restera actif jusqu’à la fin de la période en cours.',
  cancelDialogCancel: 'Garder mon abonnement',
  cancelConfirmButton: 'Confirmer l’annulation',
  upgradePrompt: {
    badge: 'Encore plus',
    title: 'Débloquez ceci avec une offre supérieure',
    message: 'Votre offre actuelle ne couvre pas cet accès.',
    cta: 'Voir les offres',
  },
  entitlement: {
    title: 'Votre offre n’inclut pas cette section',
    message: 'L’entitlement « {{entitlement}} » nécessite une offre supérieure.',
  },
  entitlementError: {
    title: 'Vérification des droits impossible',
    message:
      'Impossible de vérifier votre abonnement pour le moment. Vérifiez votre connexion et réessayez.',
  },
  status: {
    trialing: 'Période d’essai',
    active: 'Actif',
    past_due: 'Paiement en retard',
    canceled: 'Annulé',
    expired: 'Expiré',
  },
  return: {
    successTitle: 'Paiement en cours de traitement',
    successMessage:
      'Le paiement est hébergé par notre prestataire : rien n’a été transféré par l’application. Votre offre sera mise à jour dès confirmation.',
    successProcessing: 'Le paiement est encore en cours de traitement.',
    successNotConfigured: 'Le paiement est encore en cours de configuration.',
    successCta: 'Voir mon abonnement',
    cancelTitle: 'Paiement annulé',
    cancelMessage: 'Rien n’a été prélevé. Vous pouvez revenir aux tarifs quand vous voulez.',
    cancelCta: 'Voir les tarifs',
  },
}
