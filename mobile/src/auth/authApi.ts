import { api, toApiError } from '@/api/client';
import { saveRefreshToken } from '@/auth/tokenStorage';
import { useSessionStore } from '@/auth/sessionStore';

/**
 * Appels d'authentification (miroir de `frontend/src/features/authentication/
 * authApi.ts`) : login, register, mot de passe oublié / réinitialisation,
 * vérification e-mail. Chaque succès authentifié persiste le refresh et
 * connecte le store de session.
 */

/** Corps de réponse de `POST /auth/register/` (profil aplati + paire JWT). */
export interface RegisterResponse {
  id: string;
  email: string;
  first_name?: string;
  last_name?: string;
  is_active: boolean;
  access: string;
  refresh: string;
  [key: string]: unknown;
}

export interface TokenPair {
  access: string;
  refresh: string;
}

/** Persiste la paire et connecte le store de session. */
async function establishSession(pair: TokenPair, user: RegisterResponse): Promise<void> {
  await saveRefreshToken(pair.refresh);
  useSessionStore.getState().signIn(pair.access, user as never);
}

/** Connexion par e-mail + mot de passe. Renvoie la paire ou lève une ApiError. */
export async function login(email: string, password: string): Promise<TokenPair> {
  const { data, error, response } = await api.POST('/api/v1/auth/login/', {
    body: { email, password },
  });
  if (error || !data) throw toApiError(response.status, error);

  // On connecte la session AVANT de charger le profil : le middleware du
  // client lit le jeton d'accès dans le store — sans lui, le
  // `GET /users/me/` part sans en-tête `Authorization` (401) et le store
  // reçoit un profil vide, ce qui rend `useMyAthlete` incapable de retrouver
  // l'athlète (dashboard à zéro). Ordre identique au frontend (`loginRequest`).
  await saveRefreshToken(data.refresh);
  useSessionStore.getState().signIn(data.access, {} as never);

  // Best-effort : le profil alimente la correspondance email de
  // `useMyAthlete` (le frontend refuse la connexion si ce appel échoue ;
  // ici la session reste connectée et un redémarrage la restaure proprement).
  const me = await api.GET('/api/v1/users/me/');
  if (me.data) {
    useSessionStore.getState().setUser(me.data);
  }
  return data;
}

/** Inscription : crée le compte, connecte la session, renvoie le profil. */
export async function register(params: {
  email: string;
  password: string;
  first_name?: string;
  last_name?: string;
}): Promise<RegisterResponse> {
  const { data, error, response } = await api.POST('/api/v1/auth/register/', {
    body: params,
  });
  if (error || !data) throw toApiError(response.status, error);

  await establishSession(data, data);
  return data;
}

/** Demande de réinitialisation (réponse identique que le compte existe ou non). */
export async function requestPasswordReset(email: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/auth/password/forgot/', {
    body: { email },
  });
  if (error) throw toApiError(response.status, error);
}

/** Réinitialisation avec le jeton signé reçu par e-mail (usage unique). */
export async function resetPassword(uid: string, token: string, newPassword: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/auth/password/reset/', {
    body: { uid, token, new_password: newPassword },
  });
  if (error) throw toApiError(response.status, error);
}

/** Vérification d'adresse e-mail avec le jeton reçu. */
export async function verifyEmail(token: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/auth/email/verify/', {
    body: { token },
  });
  if (error) throw toApiError(response.status, error);
}

/** Renvoi du lien de vérification (réponse identique existe/ou non). */
export async function resendVerification(email: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/auth/email/resend/', {
    body: { email },
  });
  if (error) throw toApiError(response.status, error);
}