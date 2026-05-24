import { useAuth } from '@/context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AuthBackground from '../ui/AuthBackground';
import ThemeToggle from './ThemeToggle';
import UserHeader from './UserHeader';

export default function SidebarMenu() {
  const { theme } = useTheme();
  const styles = makeStyles(theme);
  const { t } = useTranslation();
  const { user } = useAuth();
  const { selectedVehicle } = useAppSettings();

  return (
    <View style={styles.container}>

      {/* Background decorativo */}
      <AuthBackground />

      {/* Contenido */}
      <View style={styles.content}>
        <UserHeader userName={user?.nombre?.split(' ')[0] ?? undefined} avatarUrl={user?.avatar_url} />

        {selectedVehicle && (
          <View style={styles.vehiclePill}>
            <Ionicons name="car-sport" size={24} color={theme.colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.vehicleLabel}>Vehículo Activo</Text>
              <Text style={styles.vehicleName} numberOfLines={1}>
                {selectedVehicle.marca} {selectedVehicle.modelo} ({selectedVehicle.año})
              </Text>
            </View>
          </View>
        )}

        <View style={styles.divider} />

        <View style={styles.menuGroup}>
          <Pressable
            style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
            onPress={() => router.navigate('/SettingsScreen')}
          >
            <Ionicons name="settings-outline" size={theme.iconSize.md} color={theme.colors.text} />
            <Text style={styles.option}>{t('sidebar.settings')}</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
            onPress={() => router.navigate('/SelectVehicleScreen')}
          >
            <Ionicons name="car-outline" size={theme.iconSize.md} color={theme.colors.text} />
            <Text style={styles.option}>Cambiar Vehículo</Text>
          </Pressable>
        </View>

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <View style={styles.toggleLeft}>
            <Ionicons name="moon-outline" size={theme.iconSize.md} color={theme.colors.text} />
            <Text style={styles.option}>{t('sidebar.darkTheme')}</Text>
          </View>
          <ThemeToggle />
        </View>
      </View>

    </View>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.colors.background,
      position: 'relative',
    },
    content: {
      flex: 1,
      padding: theme.spacing[7],
      marginTop: theme.spacing[14],
      zIndex: theme.zIndex.raised,
    },
    vehiclePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing[3],
      backgroundColor: theme.colors.primaryMuted,
      borderRadius: theme.borderRadius.md,
      paddingVertical: theme.spacing[2.5],
      paddingHorizontal: theme.spacing[3.5],
      borderWidth: 1,
      borderColor: theme.colors.primaryBorder,
      marginTop: theme.spacing[4],
    },
    vehicleLabel: {
      fontSize: 10,
      fontWeight: '700',
      color: theme.colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    vehicleName: {
      fontSize: 14,
      fontWeight: '600',
      color: theme.colors.text,
      marginTop: 2,
    },
    menuGroup: {
      gap: theme.spacing[1.5],
    },
    menuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing[3.5],
      paddingVertical: theme.spacing[2.5],
      paddingHorizontal: theme.spacing[2],
      borderRadius: theme.borderRadius.sm,
    },
    menuItemPressed: {
      backgroundColor: theme.colors.primaryMuted,
    },
    option: {
      ...theme.typography.styles.subtitle,
      color: theme.colors.text,
    },
    toggleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: theme.spacing[2],
    },
    toggleLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing[3.5],
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
      marginVertical: theme.spacing.sectionGap,
    },
  });