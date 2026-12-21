// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — AUTH (fr).
export const auth = {
  login: {
    title: 'Connexion',
    description: 'Accédez à votre espace d’entraînement.',
    emailLabel: 'Adresse e-mail',
    emailPlaceholder: 'vous@exemple.fr',
    passwordLabel: 'Mot de passe',
    submit: 'Se connecter',
    submitting: 'Connexion en cours…',
    forgotLink: 'Mot de passe oublié ?',
    noAccount: 'Pas encore de compte ?',
    registerLink: 'Créer un compte',
  },
  register: {
    title: 'Créer un compte',
    description: 'Suivez vos séances EMG et comparez votre progression.',
    firstNameLabel: 'Prénom',
    lastNameLabel: 'Nom',
    emailLabel: 'Adresse e-mail',
    passwordLabel: 'Mot de passe',
    submit: 'Créer mon compte',
    submitting: 'Création du compte…',
    successTitle: 'Vérifiez votre boîte mail',
    successMessage:
      'Un e-mail de vérification a été envoyé à {{email}}. Cliquez sur le lien pour activer votre compte.',
    resendButton: 'Renvoyer l’e-mail',
    resending: 'Renvoi en cours…',
    resendSent: 'E-mail renvoyé, vérifiez votre boîte mail.',
    haveAccount: 'Déjà un compte ?',
    loginLink: 'Se connecter',
  },
  forgotPassword: {
    title: 'Mot de passe oublié',
    description:
      'Indiquez votre adresse e-mail : si un compte existe, nous y enverrons un lien de réinitialisation.',
    emailLabel: 'Adresse e-mail',
    submit: 'Envoyer le lien',
    submitting: 'Envoi en cours…',
    successTitle: 'Vérifiez votre boîte mail',
    successMessage:
      'Si un compte existe pour {{email}}, un lien de réinitialisation vient d’y être envoyé. Le lien reste valable une heure.',
    backToLogin: 'Retour à la connexion',
  },
  resetPassword: {
    title: 'Nouveau mot de passe',
    description: 'Choisissez un nouveau mot de passe pour votre compte.',
    passwordLabel: 'Nouveau mot de passe',
    confirmPasswordLabel: 'Confirmer le mot de passe',
    submit: 'Enregistrer le mot de passe',
    submitting: 'Enregistrement en cours…',
    successTitle: 'Mot de passe mis à jour',
    successMessage: 'Votre mot de passe a bien été modifié. Vous pouvez vous connecter.',
    loginLink: 'Se connecter',
    invalidToken:
      'Ce lien de réinitialisation est invalide ou a expiré. Demandez un nouveau lien depuis « Mot de passe oublié ».',
  },
  verifyEmail: {
    title: 'Vérification de votre e-mail',
    verifying: 'Vérification en cours…',
    successTitle: 'E-mail vérifié',
    successMessage:
      'Votre adresse est confirmée. Vous pouvez maintenant vous connecter et accéder à toutes les fonctions.',
    loginLink: 'Se connecter',
    invalidToken:
      'Ce lien de vérification est invalide ou a expiré (24 heures). Demandez un nouveau lien depuis la page d’inscription.',
  },
  validation: {
    email: 'Adresse e-mail invalide.',
    passwordMinLength: 'Le mot de passe doit contenir au moins {{count}} caractères.',
    passwordMismatch: 'Les deux mots de passe ne correspondent pas.',
    required: 'Ce champ est obligatoire.',
  },
  errors: {
    invalidCredentials: 'Adresse e-mail ou mot de passe incorrect.',
    network: 'Impossible de contacter le serveur. Vérifiez votre connexion puis réessayez.',
    server: 'Une erreur est survenue côté serveur. Réessayez dans un instant.',
    rateLimited: 'Trop de demandes : réessayez dans une minute.',
  },
}
