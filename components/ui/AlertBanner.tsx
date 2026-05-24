import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export type AlertSeverity = 'alta' | 'media' | 'baja';

interface AlertBannerProps {
  /** Texto principal de la alerta */
  message   : string;
  /** Nivel de severidad — determina el color de fondo */
  severity  : AlertSeverity;
  /** Controla visibilidad externa */
  visible   : boolean;
  /** Callback al presionar el botón "X" */
  onDismiss : () => void;
  testID?   : string;
}

/** Mapa de severidad → color de fondo */
const SEVERITY_COLORS: Record<AlertSeverity, string> = {
  alta  : '#E53E3E',  // rojo
  media : '#F4B942',  // naranja-ámbar
  baja  : '#ECC94B',  // amarillo
};

/**
 * AlertBanner — UI-04 · UI-05
 * Componente de alerta en banda horizontal con indicador de color por severidad.
 */
const AlertBanner: React.FC<AlertBannerProps> = ({
  message,
  severity,
  visible,
  onDismiss,
  testID = 'alert-banner',
}) => {
  if (!visible) return null;

  const backgroundColor = SEVERITY_COLORS[severity];

  return (
    <View
      testID={testID}
      style={[styles.container, { backgroundColor }]}
      accessibilityRole="alert"
    >
      <Text testID={`${testID}-message`} style={styles.message} numberOfLines={2}>
        {message}
      </Text>

      <Pressable
        testID={`${testID}-dismiss`}
        onPress={onDismiss}
        accessibilityLabel="Cerrar alerta"
        style={({ pressed }) => [styles.closeButton, pressed && styles.closePressed]}
      >
        <Text style={styles.closeText}>✕</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection  : 'row',
    alignItems     : 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius   : 8,
    margin         : 8,
    elevation      : 4,
    shadowColor    : '#000',
    shadowOffset   : { width: 0, height: 2 },
    shadowOpacity  : 0.18,
    shadowRadius   : 4,
  },
  message: {
    flex      : 1,
    color     : '#fff',
    fontWeight: '600',
    fontSize  : 14,
  },
  closeButton: {
    marginLeft : 12,
    padding    : 6,
    borderRadius: 20,
  },
  closePressed: {
    opacity: 0.6,
  },
  closeText: {
    color   : '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
});

export default AlertBanner;
