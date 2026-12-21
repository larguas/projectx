// Brouillon i18n (es) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Traduit de frontend/src/i18n/ext/en — AUTH (es).
export const auth = {
  login: {
    title: 'Iniciar sesión',
    description: 'Accede a tu espacio de entrenamiento.',
    emailLabel: 'Dirección de correo',
    emailPlaceholder: 'tu@ejemplo.com',
    passwordLabel: 'Contraseña',
    submit: 'Iniciar sesión',
    submitting: 'Iniciando sesión…',
    forgotLink: '¿Olvidaste tu contraseña?',
    noAccount: '¿Aún no tienes cuenta?',
    registerLink: 'Crear una cuenta',
  },
  register: {
    title: 'Crear una cuenta',
    description: 'Sigue tus sesiones de EMG y compara tu progresión.',
    firstNameLabel: 'Nombre',
    lastNameLabel: 'Apellidos',
    emailLabel: 'Dirección de correo',
    passwordLabel: 'Contraseña',
    submit: 'Crear mi cuenta',
    submitting: 'Creando tu cuenta…',
    successTitle: 'Revisa tu bandeja de entrada',
    successMessage:
      'Se ha enviado un correo de verificación a {{email}}. Haz clic en el enlace para activarla.',
    resendButton: 'Reenviar el correo',
    resending: 'Reenviando…',
    resendSent: 'Correo reenviado, revisa tu bandeja de entrada.',
    haveAccount: '¿Ya tienes una cuenta?',
    loginLink: 'Iniciar sesión',
  },
  forgotPassword: {
    title: 'Contraseña olvidada',
    description:
      'Introduce tu dirección de correo: si existe una cuenta, le enviaremos un enlace de restablecimiento.',
    emailLabel: 'Dirección de correo',
    submit: 'Enviar el enlace',
    submitting: 'Enviando…',
    successTitle: 'Revisa tu bandeja de entrada',
    successMessage:
      'Si existe una cuenta para {{email}}, acabamos de enviarle un enlace de restablecimiento. El enlace es válido durante una hora.',
    backToLogin: 'Volver a iniciar sesión',
  },
  resetPassword: {
    title: 'Nueva contraseña',
    description: 'Elige una nueva contraseña para tu cuenta.',
    passwordLabel: 'Nueva contraseña',
    confirmPasswordLabel: 'Confirma la contraseña',
    submit: 'Guardar la contraseña',
    submitting: 'Guardando…',
    successTitle: 'Contraseña actualizada',
    successMessage: 'Tu contraseña se ha cambiado. Ya puedes iniciar sesión.',
    loginLink: 'Iniciar sesión',
    invalidToken:
      'Este enlace de restablecimiento no es válido o ha caducado. Solicita uno nuevo desde « Contraseña olvidada ».',
  },
  verifyEmail: {
    title: 'Verificando tu correo',
    verifying: 'Verificando…',
    successTitle: 'Correo verificado',
    successMessage:
      'Tu dirección está confirmada. Ya puedes iniciar sesión y acceder a todas las funciones.',
    loginLink: 'Iniciar sesión',
    invalidToken:
      'Este enlace de verificación no es válido o ha caducado (24 horas). Solicita uno nuevo desde la página de registro.',
  },
  validation: {
    email: 'Dirección de correo no válida.',
    passwordMinLength: 'La contraseña debe tener al menos {{count}} caracteres.',
    passwordMismatch: 'Las dos contraseñas no coinciden.',
    required: 'Este campo es obligatorio.',
  },
  errors: {
    invalidCredentials: 'Dirección de correo o contraseña incorrectos.',
    network: 'No se ha podido contactar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
    server: 'Se ha producido un error del servidor. Inténtalo de nuevo en un momento.',
    rateLimited: 'Demasiadas solicitudes: inténtalo de nuevo en un minuto.',
  },
}
