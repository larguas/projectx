import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { env } from '@/lib/env';

/**
 * Écran de démarrage (affiché pendant l'initialisation i18n + session, avant
 * le premier routage). Fond sombre « signature », logo texte + spinner.
 */
export function BootScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.logo}>{env.appName}</Text>
      <ActivityIndicator size="small" color="#a3e635" style={styles.spinner} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#07080c',
  },
  logo: {
    color: '#f4f5f7',
    fontSize: 40,
    fontWeight: '700',
    letterSpacing: -1,
  },
  spinner: {
    marginTop: 24,
  },
});