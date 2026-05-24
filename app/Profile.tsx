import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/theme';
import type { Badge } from '@/types/badge';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BadgeGrid from '../components/ui/BadgeGrid';
import HistoryCard from '../components/ui/HistoryCard';
import { useAppSettings } from '@/context/AppSettingsContext';
import api from '@/services/api';
import React, { useEffect, useState } from 'react';

// badges estaticas
const FALLBACK_BADGES: Badge[] = [
  { id: 1, icon: 'navigate', earned: true },
  { id: 2, icon: 'search', earned: true },
  { id: 3, icon: 'star', earned: true },
  { id: 4, icon: 'lock-closed', earned: false },
]

const FALLBACK_REPORTS = [
  { id: '1', street: 'Blvd. Agua Caliente', time: 'Hace 2 horas', status: 'confirmado' as const },
  { id: '2', street: 'Av. Revolución', time: 'Ayer', status: 'confirmado' as const },
]

const FALLBACK_TRIPS = [
  { id: '1', route: 'Casa → Trabajo', date: 'Hoy, 7:42 AM', km: '12.4 km' },
]

// Items visibles en el resumen antes del "Ver más"
const REPORTS_PREVIEW = 2
const TRIPS_PREVIEW = 1

export default function ProfileScreen() {
  const router = useRouter() // navegación
  const { theme } = useTheme()
  const { colors, typography, spacing, borderRadius } = theme
  const insets = useSafeAreaInsets() // El posicionamiento de capa
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const { units } = useAppSettings();

  const [previewReports, setPreviewReports] = useState<any[]>([])
  const [previewTrips, setPreviewTrips] = useState<any[]>([])
  const [earnedBadges, setEarnedBadges] = useState<Badge[]>([])

  useEffect(() => {
    const fetchProfileData = async () => {
      // Si es invitado o no hay usuario, cargar fallbacks de prueba locales
      if (!user || user.id_usuario === -1) {
        setPreviewReports(FALLBACK_REPORTS);
        
        const isImperial = units === 'mi';
        const convertedTrips = FALLBACK_TRIPS.map(t => {
          const rawKm = 12.4;
          const distStr = isImperial 
            ? `${(rawKm * 0.621371).toFixed(1)} mi` 
            : `${rawKm.toFixed(1)} km`;
          return { ...t, km: distStr };
        });
        setPreviewTrips(convertedTrips);
        
        setEarnedBadges(FALLBACK_BADGES.filter(b => b.earned));
        return;
      }

      try {
        // 1. Obtener viajes (GET /api/viajes)
        const tripsRes = await api.get('/api/viajes');
        const tripsList = (tripsRes.data?.viajes || []).slice(0, TRIPS_PREVIEW);
        const mappedTrips = tripsList.map((v: any) => {
          const isImperial = units === 'mi';
          const distStr = isImperial 
            ? `${(Number(v.distancia_km || 0) * 0.621371).toFixed(1)} mi` 
            : `${Number(v.distancia_km || 0).toFixed(1)} km`;

          return {
            id: String(v.id_viaje),
            route: `Viaje en ${v.marca || 'Vehículo'} ${v.modelo || ''}`,
            date: v.inicio_timestamp ? new Date(v.inicio_timestamp).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : 'Sin fecha',
            km: distStr,
          };
        });
        setPreviewTrips(mappedTrips.length > 0 ? mappedTrips : FALLBACK_TRIPS);

        // 2. Obtener reportes (GET /api/users/contributions)
        const reportsRes = await api.get('/api/users/contributions');
        const reportsList = (reportsRes.data?.contributions || []).slice(0, REPORTS_PREVIEW);
        const mappedReports = reportsList.map((r: any) => {
          return {
            id: String(r.id_anomalia),
            street: r.calle_nombre || `Bache en lat:${Number(r.latitud).toFixed(3)}`,
            time: r.fecha ? new Date(r.fecha).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : 'Sin fecha',
            status: r.estado === 'reportado' ? 'pendiente' : r.estado || 'pendiente',
          };
        });
        setPreviewReports(mappedReports.length > 0 ? mappedReports : FALLBACK_REPORTS);

        // 3. Obtener insignias (GET /api/gamificacion/badges)
        try {
          const badgesRes = await api.get('/api/gamificacion/badges');
          const badgesList = badgesRes.data?.badges || [];
          const mappedBadges = badgesList.map((b: any, idx: number) => ({
            id: b.id_insignia || idx,
            icon: b.icono || 'star',
            earned: true,
          }));
          setEarnedBadges(mappedBadges.length > 0 ? mappedBadges : FALLBACK_BADGES.filter(b => b.earned));
        } catch (e) {
          setEarnedBadges(FALLBACK_BADGES.filter(b => b.earned));
        }

      } catch (err) {
        console.error('Error fetching profile stats:', err);
        setPreviewReports(FALLBACK_REPORTS);
        setPreviewTrips(FALLBACK_TRIPS);
        setEarnedBadges(FALLBACK_BADGES.filter(b => b.earned));
      }
    };

    fetchProfileData();
  }, [user, units]);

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
            <TouchableOpacity
              style={[styles.iconBtn, { borderRadius: borderRadius.button, borderColor: colors.border }]}
              activeOpacity={0.7}
            >
            </TouchableOpacity>
          </View>

          {/* AVATAR + NOMBRE + EDITAR */}
          <View style={[styles.centered, { marginBottom: spacing[8] }]}>
            <View style={[styles.avatar, { borderColor: colors.primaryBorder, marginBottom: spacing[3], overflow: 'hidden' }]}>
              {user?.avatar_url ? (
                <Image
                  source={{ uri: user.avatar_url }}
                  style={{ width: 88, height: 88, borderRadius: 44 }}
                />
              ) : (
                <Ionicons name="person" size={40} color={colors.primary} />
              )}
            </View>
            <Text style={{
              color: colors.text,
              fontFamily: typography.fontFamily.extraBold,
              fontSize: typography.fontSize['2xl'],
              marginBottom: 2,
            }}>
              {user?.nombre ?? t('guest.button')}
            </Text>
            <Text style={{
              color: colors.textSecondary,
              fontFamily: typography.fontFamily.regular,
              fontSize: typography.fontSize.sm,
              marginBottom: spacing[4],
            }}>
              {user?.fecha_registro
                ? `${t('profile.joinedPrefix')} ${Math.max(0, Math.floor((Date.now() - new Date(user.fecha_registro).getTime()) / 86400000))} ${t('profile.joinedSuffix')}`
                : t('profile.joined')}
            </Text>
            <TouchableOpacity
              onPress={() => router.navigate('/EditProfile' as any)}
              style={[styles.editBtn, { borderRadius: borderRadius.button, borderColor: colors.border }]}
              activeOpacity={0.7}
            >
              <Ionicons name="pencil-outline" size={14} color={colors.textSecondary} />
              <Text style={{
                color: colors.textSecondary,
                fontFamily: typography.fontFamily.medium,
                fontSize: typography.fontSize.sm,
              }}>
                {t('profile.editProfile')}
              </Text>
            </TouchableOpacity>
          </View>

          {/* INSIGNIAS (solo ganadas) */}
          <View style={{ marginBottom: spacing[5] }}>
            <View style={[styles.row, { marginBottom: spacing[2] }]}>
              <Text style={{
                color: colors.text,
                fontFamily: typography.fontFamily.bold,
                fontSize: typography.fontSize.md,
              }}>
                {t('profile.unlockedBadges')}
              </Text>
              {/* Ver TODAS incluyendo bloqueadas */}
              <TouchableOpacity onPress={() => router.navigate('/Badges' as any)}>
                <Text style={{
                  color: colors.textSecondary,
                  fontFamily: typography.fontFamily.medium,
                  fontSize: typography.fontSize.sm,
                }}>
                  {t('profile.seeAll')}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={{
              color: colors.textSecondary,
              fontFamily: typography.fontFamily.regular,
              fontSize: typography.fontSize.xs,
              marginBottom: spacing[3],
            }}>
              {t('profile.badgesHint')}
            </Text>
            {/* Solo muestra badges ganadas, sin candados */}
            <BadgeGrid badges={earnedBadges} />
          </View>

          <View style={[styles.divider, { backgroundColor: colors.divider, marginVertical: spacing[5] }]} />

          {/* HISTORIAL DE REPORTES */}
          <View style={{ marginBottom: spacing[5] }}>
            <View style={[styles.row, { marginBottom: spacing[1] }]}>
              <Text style={{
                color: colors.text,
                fontFamily: typography.fontFamily.bold,
                fontSize: typography.fontSize.md,
              }}>
                {t('profile.reportsHistory')}
              </Text>
              <TouchableOpacity onPress={() => router.navigate('/ReportsHistory' as any)}>
                <Text style={{
                  color: colors.textSecondary,
                  fontFamily: typography.fontFamily.medium,
                  fontSize: typography.fontSize.sm,
                }}>
                  {t('profile.seeMore')}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={{
              color: colors.textSecondary,
              fontFamily: typography.fontFamily.regular,
              fontSize: typography.fontSize.xs,
              marginBottom: spacing[3],
            }}>
              {t('profile.lastReport')}
            </Text>
            <View style={[styles.cardContainer, {
              backgroundColor: colors.backgroundSecondary,
              borderColor: colors.border,
              borderRadius: borderRadius.lg,
            }]}>
              {previewReports.map((r, i) => (
                <View key={r.id} style={i < previewReports.length - 1 ? styles.borderBottom : undefined}>
                  <HistoryCard
                    type="report"
                    title={r.street}
                    subtitle={r.time}
                    right={r.status}
                    status={r.status}
                  />
                </View>
              ))}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.divider, marginVertical: spacing[5] }]} />

          {/* HISTORIAL DE VIAJES */}
          <View style={{ marginBottom: spacing[7] }}>
            <View style={[styles.row, { marginBottom: spacing[1] }]}>
              <Text style={{
                color: colors.text,
                fontFamily: typography.fontFamily.bold,
                fontSize: typography.fontSize.md,
              }}>
                {t('profile.tripsHistory')}
              </Text>
              <TouchableOpacity onPress={() => router.navigate('/TripsHistory')}>
                <Text style={{
                  color: colors.textSecondary,
                  fontFamily: typography.fontFamily.medium,
                  fontSize: typography.fontSize.sm,
                }}>
                  {t('profile.seeMore')}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={{
              color: colors.textSecondary,
              fontFamily: typography.fontFamily.regular,
              fontSize: typography.fontSize.xs,
              marginBottom: spacing[3],
            }}>
              {t('profile.lastTrip')}
            </Text>
            <View style={[styles.cardContainer, {
              backgroundColor: colors.backgroundSecondary,
              borderColor: colors.border,
              borderRadius: borderRadius.lg,
            }]}>
              {previewTrips.map((t2, i) => (
                <View key={t2.id} style={i < previewTrips.length - 1 ? styles.borderBottom : undefined}>
                  <HistoryCard
                    type="trip"
                    title={t2.route}
                    subtitle={t2.date}
                    right={t2.km}
                  />
                </View>
              ))}
            </View>
          </View>

          {/* CERRAR SESIÓN */}
          <TouchableOpacity
            style={[styles.signOutBtn, { borderRadius: borderRadius.button, backgroundColor: colors.error ?? '#E53E3E' }]}
            activeOpacity={0.85}
            onPress={async () => {
              await logout();
              router.replace('/login');
            }}
          >
            <Ionicons name="log-out-outline" size={20} color="#fff" />
            <Text style={{ color: '#fff', fontFamily: typography.fontFamily.bold, fontSize: typography.fontSize.base }}>
              {t('profile.signOut')}
            </Text>
          </TouchableOpacity>

        </View>
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  centered: { alignItems: 'center' },
  iconBtn: {
    width: 38, height: 38,
    backgroundColor: 'rgba(0,0,0,0.04)',
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 88, height: 88,
    borderRadius: 44,
    backgroundColor: '#E8EEF8',
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 9,
    backgroundColor: 'rgba(0,0,0,0.04)',
    borderWidth: 1,
  },
  divider: { height: 1 },
  cardContainer: { borderWidth: 1, overflow: 'hidden' },
  borderBottom: { borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.06)' },
  signOutBtn: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 8,
  },
})