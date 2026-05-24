import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface OnboardingPermissionProps {
  /** Función que se invoca al aceptar el permiso de ubicación */
  requestPermission : () => void | Promise<void>;
  /** Función que se invoca al rechazar / saltar */
  onSkip?           : () => void;
  testID?           : string;
}

/**
 * OnboardingPermission — UI-02
 * Pantalla de onboarding que solicita al usuario acceso a su ubicación GPS.
 * Vialix necesita el permiso para la detección colaborativa de baches.
 */
const OnboardingPermission: React.FC<OnboardingPermissionProps> = ({
  requestPermission,
  onSkip,
  testID = 'onboarding-permission',
}) => {
  return (
    <View testID={testID} style={styles.container}>
      {/* Ícono representativo */}
      <Text style={styles.icon}>📍</Text>

      <Text style={styles.title}>
        Vialix necesita tu ubicación
      </Text>

      <Text style={styles.description}>
        Para detectar y reportar baches en tiempo real necesitamos acceder
        a tu GPS. Tus coordenadas se anonimizan antes de almacenarse.
      </Text>

      {/* UI-02: El botón que llama a requestPermission() */}
      <Pressable
        testID={`${testID}-allow-btn`}
        onPress={requestPermission}
        accessibilityLabel="Permitir acceso a ubicación"
        style={({ pressed }) => [styles.allowButton, pressed && styles.allowPressed]}
      >
        <Text style={styles.allowText}>Permitir</Text>
      </Pressable>

      {onSkip && (
        <Pressable
          testID={`${testID}-skip-btn`}
          onPress={onSkip}
          style={styles.skipButton}
        >
          <Text style={styles.skipText}>Ahora no</Text>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex           : 1,
    alignItems     : 'center',
    justifyContent : 'center',
    paddingHorizontal: 32,
    backgroundColor: '#0F1A2E',
  },
  icon: {
    fontSize    : 64,
    marginBottom: 24,
  },
  title: {
    fontSize    : 22,
    fontWeight  : '700',
    color       : '#FFFFFF',
    textAlign   : 'center',
    marginBottom: 12,
  },
  description: {
    fontSize    : 15,
    color       : '#A0AEC0',
    textAlign   : 'center',
    lineHeight  : 22,
    marginBottom: 36,
  },
  allowButton: {
    backgroundColor: '#4C8DFF',
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius   : 12,
    marginBottom   : 16,
    width          : '100%',
    alignItems     : 'center',
  },
  allowPressed: {
    opacity: 0.8,
  },
  allowText: {
    color     : '#fff',
    fontSize  : 16,
    fontWeight: '700',
  },
  skipButton: {
    padding: 8,
  },
  skipText: {
    color   : '#718096',
    fontSize: 14,
  },
});

export default OnboardingPermission;
