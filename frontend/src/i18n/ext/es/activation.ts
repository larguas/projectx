// Brouillon i18n (es) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Traduit de frontend/src/i18n/ext/en — ACTIVATION (es).
export const activation = {
  title: 'Autorizar una app',
  description:
    'Introduce el código que muestra la app para concederle acceso a tu cuenta. Nunca se te pedirá tu contraseña dentro de la app.',
  clientUnknown: 'Una app está solicitando acceso a tu cuenta.',
  clientKnown: '¿Autorizar {{name}}?',
  clientTypePcAgent: 'Módulo PC',
  clientTypeMobile: 'App móvil',
  clientMeta: '{{type}} · v{{version}}',
  codeLabel: 'Código de activación',
  codePlaceholder: 'XXXX-XXXX',
  cancel: 'Cancelar',
  approve: 'Autorizar',
  deny: 'Denegar',
  approving: 'Autorizando…',
  denying: 'Denegando…',
  successTitle: 'App autorizada',
  successMessage: 'La app ya puede conectarse a tu cuenta. Puedes cerrar esta página.',
  deniedTitle: 'Solicitud denegada',
  deniedMessage: 'La solicitud no ha sido autorizada. La app puede solicitar un nuevo código.',
  retryWithAnotherCode: 'Inténtalo de nuevo con otro código',
  errors: {
    invalidCode: 'Este código no es válido o es desconocido.',
    expired:
      'Este código ha caducado. Solicita un nuevo código en la app y luego inténtalo de nuevo.',
    conflict: 'Esta solicitud ya ha sido procesada.',
    unauthenticated: 'Tu sesión ha caducado. Vuelve a iniciar sesión e inténtalo de nuevo.',
    rateLimited: 'Demasiados intentos: inténtalo de nuevo en un minuto.',
    network: 'No se ha podido contactar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
    server: 'Ha ocurrido un error del servidor. Inténtalo de nuevo en un momento.',
  },
}
