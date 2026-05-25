import { reverseGeocode } from '@/services/geocodingService'; // ← Mapbox + fallback Nominatim
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getDistanceMeters(
  lat1: number, lon1: number,
  lat2: number, lon2: number,
): number {
  const R  = 6371000;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const a  =
    Math.sin(Δφ / 2) ** 2 +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getBearing(
  lat1: number, lon1: number,
  lat2: number, lon2: number,
): number {
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y    = Math.sin(dLon) * Math.cos((lat2 * Math.PI) / 180);
  const x    =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function formatDistance(meters: number, useImperial: boolean): string {
  if (useImperial) {
    const miles = meters / 1609.34;
    if (miles < 0.1) return `${Math.round(meters * 3.281)} ft`;
    return `${miles.toFixed(1)} mi`;
  }
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

// ─── Props ───────────────────────────────────────────────────────────────────

interface Props {
  /**
   * Destino de navegación.
   * Ahora es OPCIONAL: si es null/undefined el overlay entra en
   * "modo libre" — muestra sólo la calle actual y el botón de detener.
   */
  destination?: { lat: number; lon: number; name: string } | null;
  location:     Location.LocationObject | null;
  useImperial?: boolean;
  onStop:       () => void;
}

// ─── Componente ──────────────────────────────────────────────────────────────

export default function DrivingOverlay({
  destination,
  location,
  useImperial = false,
  onStop,
}: Props) {
  const { theme, isDark } = useTheme();
  const styles            = makeStyles(theme, isDark);
  const { t }             = useTranslation();

  const arrowRotation  = useSharedValue(0);
  const lastGeocodedRef = useRef<{ lat: number; lon: number } | null>(null);

  const [distanceText, setDistanceText] = useState('');
  const [streetName,   setStreetName]   = useState('');

  useEffect(() => {
    if (!location) return;

    const { latitude: lat1, longitude: lon1 } = location.coords;

    // ── Con destino: calcular distancia y rumbo ──
    if (destination) {
      const { lat: lat2, lon: lon2 } = destination;
      const meters  = getDistanceMeters(lat1, lon1, lat2, lon2);
      const bearing = getBearing(lat1, lon1, lat2, lon2);
      setDistanceText(formatDistance(meters, useImperial));
      arrowRotation.value = withTiming(bearing, { duration: 400 });
    } else {
      // Modo libre: sin destino, no hay flecha ni distancia
      setDistanceText('');
    }

    // ── Reverse geocoding para nombre de calle (con o sin destino) ──
    reverseGeocode(lat1, lon1, lastGeocodedRef).then(result => {
      if (result?.road) setStreetName(result.road);
    });
  }, [location, destination]);

  const arrowStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${arrowRotation.value}deg` }],
  }));

  // ── Modo libre: tarjeta minimalista sin flecha ni distancia ──────────────
  if (!destination) {
    return (
      <>
        {/* Card "Conduciendo" — top-left */}
        <View style={styles.navCard}>
          <View style={styles.freeIconWrap}>
            <Ionicons name="car" size={22} color="#fff" />
          </View>
          <View style={styles.navInfo}>
            <Text style={styles.freeTitle}>{t('driving.freeMode')}</Text>
            {streetName.length > 0 && (
              <Text style={styles.streetText} numberOfLines={1}>
                {streetName}
              </Text>
            )}
          </View>
        </View>

        {/* Botón Detener — top-right */}
        <TouchableOpacity style={styles.stopBtn} onPress={onStop} activeOpacity={0.85}>
          <Ionicons name="stop" size={16} color="#fff" />
          <Text style={styles.stopText}>{t('driving.stop')}</Text>
        </TouchableOpacity>
      </>
    );
  }

  // ── Modo con destino: flecha animada + distancia ─────────────────────────
  return (
    <>
      <View style={styles.navCard}>
        <Animated.View style={[styles.arrowContainer, arrowStyle]}>
          <Ionicons name="arrow-up" size={36} color="#fff" />
        </Animated.View>
        <View style={styles.navInfo}>
          <Text style={styles.distanceText}>{distanceText}</Text>
          {streetName.length > 0 && (
            <Text style={styles.streetText} numberOfLines={1}>
              {streetName}
            </Text>
          )}
        </View>
      </View>

      <TouchableOpacity style={styles.stopBtn} onPress={onStop} activeOpacity={0.85}>
        <Ionicons name="stop" size={16} color="#fff" />
        <Text style={styles.stopText}>{t('driving.stop')}</Text>
      </TouchableOpacity>
    </>
  );
}

// ─── Estilos ─────────────────────────────────────────────────────────────────

const makeStyles = (theme: AppTheme, isDark: boolean) => {
  const navBg = isDark ? 'rgba(15,28,58,0.95)' : 'rgba(20,40,80,0.92)';

  return StyleSheet.create({
    navCard: {
      position:          'absolute',
      top:               60,
      left:              theme.spacing.screenH,
      flexDirection:     'row',
      alignItems:        'center',
      gap:               theme.spacing[3],
      backgroundColor:   navBg,
      borderRadius:      theme.borderRadius.lg,
      paddingVertical:   theme.spacing[3],
      paddingHorizontal: theme.spacing[4],
      zIndex:            theme.zIndex.sticky,
      maxWidth:          '55%',
      ...theme.shadows.xl,
    },
    arrowContainer: {
      width:          48,
      height:         48,
      alignItems:     'center',
      justifyContent: 'center',
    },
    // Ícono de coche para modo libre
    freeIconWrap: {
      width:           44,
      height:          44,
      borderRadius:    22,
      backgroundColor: 'rgba(255,255,255,0.15)',
      alignItems:      'center',
      justifyContent:  'center',
    },
    navInfo: {
      flex: 1,
      gap:  2,
    },
    distanceText: {
      ...theme.typography.styles.h3,
      color:      '#fff',
      fontWeight: '700',
    },
    freeTitle: {
      ...theme.typography.styles.label,
      color:      '#fff',
      fontWeight: '600',
    },
    streetText: {
      ...theme.typography.styles.caption,
      color:    'rgba(255,255,255,0.7)',
      fontSize: 11,
    },
    stopBtn: {
      position:          'absolute',
      top:               64,
      right:             theme.spacing.screenH,
      flexDirection:     'row',
      alignItems:        'center',
      gap:               theme.spacing[1.5],
      backgroundColor:   theme.colors.error,
      borderRadius:      theme.borderRadius.full,
      paddingVertical:   theme.spacing[2.5],
      paddingHorizontal: theme.spacing[4],
      zIndex:            theme.zIndex.sticky,
      ...theme.shadows.lg,
    },
    stopText: {
      ...theme.typography.styles.captionMedium,
      color:      '#fff',
      fontWeight: '600',
    },
  });
};