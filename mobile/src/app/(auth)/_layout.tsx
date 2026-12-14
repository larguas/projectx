import { Redirect, Stack } from 'expo-router';

import { useAuth } from '@/auth/useAuth';

/**
 * Pile d'authentification (login, register, mot de passe oublié, réinit.,
 * vérification e-mail). Si une session est déjà active, on redirige vers les
 * onglets — c'est le « SessionGate » côté déconnecté.
 */
export default function AuthLayout() {
  const { isAuthenticated, isRestoring } = useAuth();

  // Pendant la restauration : on n'affiche rien (le splash couvre).
  if (isRestoring) {
    return null;
  }

  if (isAuthenticated) {
    return <Redirect href="/(tabs)" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="register" />
      <Stack.Screen name="forgot-password" />
      <Stack.Screen name="reset-password" />
      <Stack.Screen name="verify-email" />
    </Stack>
  );
}