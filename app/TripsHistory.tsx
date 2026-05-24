import { useTheme } from '@/theme'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import HistoryCard from '../components/ui/HistoryCard'
import { useAuth } from '@/context/AuthContext'
import { useAppSettings } from '@/context/AppSettingsContext'
import api from '@/services/api'
import React, { useEffect, useState } from 'react'

const MOCK_TRIPS = [
  { id: '1', route: 'Casa → Trabajo',           date: 'Hoy, 7:42 AM',    km: 12.4 },
  { id: '2', route: 'Plaza Río → Mesa de Otay', date: 'Ayer, 6:15 PM',   km: 8.7  },
  { id: '3', route: 'Trabajo → Casa',            date: 'Ayer, 5:00 PM',   km: 12.1 },
  { id: '4', route: 'Centro → Playas',           date: 'Hace 2 días',     km: 18.3 },
  { id: '5', route: 'Garita → Centro',           date: 'Hace 3 días',     km: 9.5  },
]

type TripItem = {
  id: string;
  route: string;
  date: string;
  km: number;
};

export default function TripsHistoryScreen() {
  const router = useRouter()
  const { theme } = useTheme()
  const { colors, typography, spacing, borderRadius } = theme
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const { user } = useAuth()
  const { units } = useAppSettings()

  const [trips, setTrips] = useState<TripItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchTrips = async () => {
      // Si es invitado, usar mocks locales
      if (!user || user.id_usuario === -1) {
        setTrips(MOCK_TRIPS);
        setLoading(false);
        return;
      }

      try {
        const res = await api.get('/api/viajes');
        const list = res.data?.viajes || [];
        const mapped = list.map((v: any) => {
          const dateStr = v.inicio_timestamp
            ? new Date(v.inicio_timestamp).toLocaleDateString('es-MX', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'Sin fecha';
          
          return {
            id: String(v.id_viaje),
            route: `Viaje en ${v.marca || 'Vehículo'} ${v.modelo || ''}`,
            date: dateStr,
            km: Number(v.distancia_km || 0),
          };
        });
        setTrips(mapped);
      } catch (err) {
        console.error('Error fetching trips:', err);
        setTrips(MOCK_TRIPS); // Fallback
      } finally {
        setLoading(false);
      }
    };

    fetchTrips();
  }, [user]);

  // Convertir acumulados
  const isImperial = units === 'mi';
  const totalRawKm = trips.reduce((acc, item) => acc + item.km, 0);
  const totalDisplay = isImperial ? (totalRawKm * 0.621371).toFixed(1) : totalRawKm.toFixed(1);
  const unitLabel = isImperial ? 'mi' : 'km';

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
      >
        <View style={{ paddingHorizontal: spacing.screenH, paddingTop: 16 }}>

          {/* HEADER */}
          <View style={[styles.row, { marginBottom: spacing[7] }]}>
            <TouchableOpacity
              onPress={() => router.back()}
              style={[styles.iconBtn, { borderRadius: borderRadius.button, borderColor: colors.border }]}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
            <Text style={{
              color: colors.text,
              fontFamily: typography.fontFamily.bold,
              fontSize: typography.fontSize.lg,
            }}>
              {t('trips.title')}
            </Text>
            <View style={{ width: 38 }} />
          </View>

          {/* Resumen total */}
          <View style={[styles.summaryCard, {
            backgroundColor: colors.primaryMuted ?? '#EEF3FF',
            borderColor: colors.primaryBorder,
            borderRadius: borderRadius.lg,
            marginBottom: spacing[5],
          }]}>
            <View style={styles.summaryItem}>
              <Text style={{
                color: colors.primary,
                fontFamily: typography.fontFamily.extraBold,
                fontSize: typography.fontSize['2xl'],
              }}>
                {trips.length}
              </Text>
              <Text style={{
                color: colors.textSecondary,
                fontFamily: typography.fontFamily.regular,
                fontSize: typography.fontSize.xs,
              }}>
                {t('trips.trips')}
              </Text>
            </View>
            <View style={[styles.summaryDivider, { backgroundColor: colors.primaryBorder }]} />
            <View style={styles.summaryItem}>
              <Text style={{
                color: colors.primary,
                fontFamily: typography.fontFamily.extraBold,
                fontSize: typography.fontSize['2xl'],
              }}>
                {totalDisplay}
              </Text>
              <Text style={{
                color: colors.textSecondary,
                fontFamily: typography.fontFamily.regular,
                fontSize: typography.fontSize.xs,
              }}>
                {t('trips.totalKm')} ({unitLabel})
              </Text>
            </View>
          </View>

          {/* Lista completa */}
          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 24 }} />
          ) : (
            <View style={[styles.cardContainer, {
              backgroundColor: colors.backgroundSecondary,
              borderColor: colors.border,
              borderRadius: borderRadius.lg,
            }]}>
              {trips.map((trip, i) => {
                const distText = isImperial 
                  ? `${(trip.km * 0.621371).toFixed(1)} mi` 
                  : `${trip.km.toFixed(1)} km`;

                return (
                  <View key={trip.id} style={i < trips.length - 1 ? styles.borderBottom : undefined}>
                    <HistoryCard
                      type="trip"
                      title={trip.route}
                      subtitle={trip.date}
                      right={distText}
                    />
                  </View>
                );
              })}
            </View>
          )}

        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container:     { flex: 1 },
  row:           { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  iconBtn: {
    width: 38, height: 38,
    backgroundColor: 'rgba(0,0,0,0.04)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: {
    flexDirection: 'row',
    padding: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  summaryItem:    { alignItems: 'center', flex: 1 },
  summaryDivider: { width: 1, height: 36 },
  cardContainer:  { borderWidth: 1, overflow: 'hidden' },
  borderBottom:   { borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.06)' },
})