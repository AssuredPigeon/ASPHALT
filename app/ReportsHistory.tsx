import { useTheme } from '@/theme'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import HistoryCard from '../components/ui/HistoryCard'
import { useAuth } from '@/context/AuthContext'
import api from '@/services/api'
import React, { useEffect, useState } from 'react'

const MOCK_REPORTS = [
  { id: '1', street: 'Blvd. Agua Caliente', time: 'Hace 2 horas',  status: 'confirmado' as const  },
  { id: '2', street: 'Av. Revolución',       time: 'Ayer',          status: 'confirmado' as const  },
  { id: '3', street: 'Calle 5ta',            time: 'Hace 3 días',   status: 'pendiente' as const   },
  { id: '4', street: 'Blvd. Díaz Ordaz',     time: 'Hace 5 días',   status: 'confirmado' as const },
  { id: '5', street: 'Av. Tecnológico',      time: 'Hace 1 semana', status: 'pendiente' as const   },
]

type ReportItem = {
  id: string;
  street: string;
  time: string;
  status: 'confirmado' | 'pendiente' | 'resuelto';
};

export default function ReportsHistoryScreen() {
  const router = useRouter()
  const { theme } = useTheme()
  const { colors, typography, spacing, borderRadius } = theme
  const insets = useSafeAreaInsets()
  const { t } = useTranslation()
  const { user } = useAuth()

  const [reports, setReports] = useState<ReportItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchReports = async () => {
      if (!user || user.id_usuario === -1) {
        setReports(MOCK_REPORTS);
        setLoading(false);
        return;
      }

      try {
        const res = await api.get('/api/users/contributions');
        const list = res.data?.contributions || [];
        const mapped = list.map((r: any) => {
          const dateStr = r.fecha 
            ? new Date(r.fecha).toLocaleDateString('es-MX', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'Sin fecha';
          
          return {
            id: String(r.id_anomalia),
            street: r.calle_nombre || `${r.tipo_nombre || 'Bache'} en lat:${Number(r.latitud).toFixed(4)}`,
            time: dateStr,
            status: r.estado === 'reportado' ? 'pendiente' : r.estado || 'pendiente',
          };
        });
        setReports(mapped);
      } catch (err) {
        console.error('Error fetching reports:', err);
        setReports(MOCK_REPORTS);
      } finally {
        setLoading(false);
      }
    };

    fetchReports();
  }, [user]);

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
              {t('reports.title')}
            </Text>
            <View style={{ width: 38 }} />
          </View>

          {/* Subtítulo */}
          <Text style={{
            color: colors.textSecondary,
            fontFamily: typography.fontFamily.regular,
            fontSize: typography.fontSize.sm,
            marginBottom: spacing[4],
          }}>
            {t('reports.total', { count: reports.length })}
          </Text>

          {/* Lista completa */}
          {loading ? (
            <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 24 }} />
          ) : (
            <View style={[styles.cardContainer, {
              backgroundColor: colors.backgroundSecondary,
              borderColor: colors.border,
              borderRadius: borderRadius.lg,
            }]}>
              {reports.map((r, i) => (
                <View key={r.id} style={i < reports.length - 1 ? styles.borderBottom : undefined}>
                  <HistoryCard
                    type="report"
                    title={r.street}
                    subtitle={r.time}
                    right={r.status}
                    status={r.status as 'confirmado' | 'pendiente' | 'resuelto'}
                  />
                </View>
              ))}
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
  cardContainer: { borderWidth: 1, overflow: 'hidden' },
  borderBottom:  { borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.06)' },
})