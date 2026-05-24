import { useAuth } from '@/context/AuthContext';
import { useAppSettings } from '@/context/AppSettingsContext';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import api from '@/services/api';

// Base de datos local de autos populares
const POPULAR_CARS = [
  { marca: 'Honda', modelo: 'Civic' },
  { marca: 'Honda', modelo: 'Accord' },
  { marca: 'Honda', modelo: 'Pilot' },
  { marca: 'Honda', modelo: 'CR-V' },
  { marca: 'Honda', modelo: 'Odyssey' },
  { marca: 'Honda', modelo: 'HR-V' },
  
  { marca: 'Toyota', modelo: 'Corolla' },
  { marca: 'Toyota', modelo: 'Camry' },
  { marca: 'Toyota', modelo: 'RAV4' },
  { marca: 'Toyota', modelo: 'Tacoma' },
  { marca: 'Toyota', modelo: 'Hilux' },
  { marca: 'Toyota', modelo: 'Prius' },
  { marca: 'Toyota', modelo: 'Yaris' },
  
  { marca: 'Ford', modelo: 'Fiesta' },
  { marca: 'Ford', modelo: 'Focus' },
  { marca: 'Ford', modelo: 'Mustang' },
  { marca: 'Ford', modelo: 'Explorer' },
  { marca: 'Ford', modelo: 'Escape' },
  { marca: 'Ford', modelo: 'F-150' },
  
  { marca: 'Chevrolet', modelo: 'Aveo' },
  { marca: 'Chevrolet', modelo: 'Spark' },
  { marca: 'Chevrolet', modelo: 'Cruze' },
  { marca: 'Chevrolet', modelo: 'Malibu' },
  { marca: 'Chevrolet', modelo: 'Equinox' },
  { marca: 'Chevrolet', modelo: 'Suburban' },
  { marca: 'Chevrolet', modelo: 'Silverado' },
  { marca: 'Chevrolet', modelo: 'Onix' },
  
  { marca: 'Nissan', modelo: 'Sentra' },
  { marca: 'Nissan', modelo: 'Versa' },
  { marca: 'Nissan', modelo: 'Altima' },
  { marca: 'Nissan', modelo: 'Pathfinder' },
  { marca: 'Nissan', modelo: 'Kicks' },
  { marca: 'Nissan', modelo: 'March' },
  { marca: 'Nissan', modelo: 'Frontier' },
  
  { marca: 'Jeep', modelo: 'Wrangler' },
  { marca: 'Jeep', modelo: 'Cherokee' },
  { marca: 'Jeep', modelo: 'Grand Cherokee' },
  { marca: 'Jeep', modelo: 'Compass' },
  { marca: 'Jeep', modelo: 'Renegade' },
  
  { marca: 'Volkswagen', modelo: 'Golf' },
  { marca: 'Volkswagen', modelo: 'Jetta' },
  { marca: 'Volkswagen', modelo: 'Passat' },
  { marca: 'Volkswagen', modelo: 'Tiguan' },
  { marca: 'Volkswagen', modelo: 'Polo' },
  { marca: 'Volkswagen', modelo: 'Vento' },
  
  { marca: 'Kia', modelo: 'Rio' },
  { marca: 'Kia', modelo: 'Forte' },
  { marca: 'Kia', modelo: 'Sportage' },
  { marca: 'Kia', modelo: 'Sorento' },
  { marca: 'Kia', modelo: 'Soul' },
  
  { marca: 'Hyundai', modelo: 'Accent' },
  { marca: 'Hyundai', modelo: 'Elantra' },
  { marca: 'Hyundai', modelo: 'Tucson' },
  { marca: 'Hyundai', modelo: 'Santa Fe' },
  
  { marca: 'Mazda', modelo: 'Mazda 3' },
  { marca: 'Mazda', modelo: 'Mazda 6' },
  { marca: 'Mazda', modelo: 'CX-5' },
  { marca: 'Mazda', modelo: 'CX-30' },
  { marca: 'Mazda', modelo: 'CX-9' },
];

const SUSPENSIONS = [
  { id: 'blanda', name: 'Suave / Confort', icon: 'cushion', desc: 'Filtra vibraciones leves. Requiere umbral más bajo.' },
  { id: 'normal', name: 'Estándar', icon: 'car-connected', desc: 'Firmeza equilibrada por defecto para uso diario.' },
  { id: 'deportiva', name: 'Rígida / Deportiva', icon: 'speedometer', desc: 'Transmite baches con fuerza. Requiere mayor umbral.' },
  { id: 'neumática', name: 'Adaptativa / Neumática', icon: 'airbag', desc: 'Suspensión inteligente autorregulada.' },
] as const;

// Generar lista de años (de 2026 a 1995)
const YEARS = Array.from({ length: 2026 - 1995 + 1 }, (_, i) => 2026 - i);

export default function SelectVehicleScreen() {
  const router = useRouter();
  const { theme, isDark } = useTheme();
  const styles = makeStyles(theme, isDark);
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { user } = useAuth();
  const { selectedVehicle, setSetting } = useAppSettings();

  // Estados del registro
  const [searchQuery, setSearchQuery] = useState('');
  const [filteredCars, setFilteredCars] = useState<typeof POPULAR_CARS>([]);
  const [selectedCar, setSelectedCar] = useState<{ marca: string; modelo: string } | null>(null);
  
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [suspension, setSuspension] = useState<'blanda' | 'normal' | 'deportiva' | 'neumática'>('normal');
  const [loading, setLoading] = useState(false);

  // Inicializar si ya tiene uno seleccionado para editar
  useEffect(() => {
    if (selectedVehicle) {
      setSelectedCar({ marca: selectedVehicle.marca, modelo: selectedVehicle.modelo });
      setSearchQuery(`${selectedVehicle.marca} ${selectedVehicle.modelo}`);
      setSelectedYear(selectedVehicle.año);
      setSuspension(selectedVehicle.tipo_suspension);
    }
  }, [selectedVehicle]);

  const handleSearch = (text: string) => {
    setSearchQuery(text);
    setSelectedCar(null); // Resetear selección al tipear

    if (text.length < 2) {
      setFilteredCars([]);
      return;
    }

    const filtered = POPULAR_CARS.filter(car => {
      const fullString = `${car.marca} ${car.modelo}`.toLowerCase();
      return fullString.includes(text.toLowerCase());
    }).slice(0, 5);

    setFilteredCars(filtered);
  };

  const handleSelectCar = (car: { marca: string; modelo: string }) => {
    setSelectedCar(car);
    setSearchQuery(`${car.marca} ${car.modelo}`);
    setFilteredCars([]);
    Keyboard.dismiss();
  };

  const handleCustomCar = () => {
    // Si no está en la lista, permite registrar lo que escribió
    if (searchQuery.trim().length > 3) {
      const parts = searchQuery.trim().split(' ');
      const marca = parts[0] || 'Vehículo';
      const modelo = parts.slice(1).join(' ') || 'Personalizado';
      setSelectedCar({ marca, modelo });
      setFilteredCars([]);
      Keyboard.dismiss();
    }
  };

  const handleSave = async () => {
    if (!selectedCar || !selectedYear) return;

    setLoading(true);
    const vehiclePayload = {
      marca: selectedCar.marca,
      modelo: selectedCar.modelo,
      año: selectedYear,
      tipo_suspension: suspension,
    };

    try {
      let registeredId: number | undefined;

      // Solo sincronizar con backend si está logueado y no es invitado (-1)
      if (user && user.id_usuario !== -1) {
        try {
          const res = await api.post('/api/vehiculos', vehiclePayload);
          if (res.data?.vehiculo?.id_vehiculo) {
            registeredId = res.data.vehiculo.id_vehiculo;
          }
        } catch (backendErr) {
          console.log('Error guardando vehículo en backend (usando fallback local):', backendErr);
        }
      }

      // Guardar en la configuración local persistida
      setSetting('selectedVehicle', {
        ...vehiclePayload,
        id_vehiculo: registeredId,
      });

      // Redirigir a la pantalla principal
      router.replace('/(tabs)');
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const isFormValid = selectedCar && selectedYear;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
      
      {/* Header */}
      <View style={styles.header}>
        {selectedVehicle && (
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.7}>
            <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
          </TouchableOpacity>
        )}
        <Text style={styles.headerTitle}>
          {selectedVehicle ? 'Editar Vehículo' : 'Selecciona tu Auto'}
        </Text>
        {selectedVehicle && <View style={{ width: 40 }} />}
      </View>

      <ScrollView 
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        <Text style={styles.subtitle}>
          ASPHALT calibra el acelerómetro y detector de baches según la suspensión de tu coche para darte datos perfectos.
        </Text>

        {/* 1. BUSCADOR DE MARCA Y MODELO */}
        <Text style={styles.sectionTitle}>1. Escribe la marca y modelo</Text>
        <View style={[styles.inputContainer, selectedCar && styles.inputContainerSelected]}>
          <Ionicons 
            name={selectedCar ? "checkmark-circle" : "search-outline"} 
            size={20} 
            color={selectedCar ? theme.colors.success : theme.colors.textSecondary} 
          />
          <TextInput
            placeholder="Ej. Honda Pilot o Toyota Corolla"
            placeholderTextColor={theme.colors.inputPlaceholder}
            style={styles.input}
            value={searchQuery}
            onChangeText={handleSearch}
            selectionColor={theme.colors.primary}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => { setSearchQuery(''); setSelectedCar(null); setFilteredCars([]); }}>
              <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>

        {/* Resultados de búsqueda */}
        {filteredCars.length > 0 && (
          <View style={styles.resultsCard}>
            {filteredCars.map((car, idx) => (
              <TouchableOpacity
                key={idx}
                style={[styles.resultItem, idx < filteredCars.length - 1 && styles.resultDivider]}
                onPress={() => handleSelectCar(car)}
                activeOpacity={0.7}
              >
                <Ionicons name="car-outline" size={18} color={theme.colors.textSecondary} />
                <Text style={styles.resultText}>{car.marca} {car.modelo}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Auto personalizado */}
        {!selectedCar && searchQuery.trim().length > 3 && filteredCars.length === 0 && (
          <TouchableOpacity style={styles.customCarBtn} onPress={handleCustomCar} activeOpacity={0.8}>
            <Ionicons name="add-circle-outline" size={18} color={theme.colors.primary} />
            <Text style={styles.customCarText}>Usar "{searchQuery.trim()}" como mi vehículo</Text>
          </TouchableOpacity>
        )}

        {/* 2. SELECTOR DE AÑO */}
        <Text style={styles.sectionTitle}>2. Selecciona el año</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.yearScroll}
        >
          {YEARS.map(year => {
            const isSelected = selectedYear === year;
            return (
              <TouchableOpacity
                key={year}
                style={[styles.yearChip, isSelected && styles.yearChipSelected]}
                onPress={() => setSelectedYear(year)}
                activeOpacity={0.8}
              >
                <Text style={[styles.yearText, isSelected && styles.yearTextSelected]}>
                  {year}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* BOTÓN GUARDAR */}
        <TouchableOpacity
          style={[styles.saveBtn, !isFormValid && styles.saveBtnDisabled]}
          onPress={handleSave}
          disabled={!isFormValid || loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark" size={20} color="#fff" />
              <Text style={styles.saveBtnText}>
                {selectedVehicle ? 'Guardar Cambios' : 'Confirmar y Comenzar'}
              </Text>
            </>
          )}
        </TouchableOpacity>

      </ScrollView>
    </View>
  );
}

const makeStyles = (theme: AppTheme, isDark: boolean) => {
  const cardBg = isDark ? 'rgba(30, 41, 59, 0.7)' : '#FFFFFF';
  
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.colors.background,
      paddingHorizontal: theme.spacing.screenH,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
    },
    backBtn: {
      padding: 6,
      borderRadius: theme.borderRadius.sm,
      backgroundColor: theme.colors.surfaceSecondary,
    },
    headerTitle: {
      ...theme.typography.styles.h2,
      color: theme.colors.text,
      flex: 1,
      textAlign: 'center',
    },
    subtitle: {
      ...theme.typography.styles.body,
      color: theme.colors.textSecondary,
      textAlign: 'center',
      marginBottom: 24,
      lineHeight: 20,
    },
    sectionTitle: {
      ...theme.typography.styles.label,
      color: theme.colors.primary,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: 20,
      marginBottom: 10,
    },
    inputContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      backgroundColor: theme.colors.inputBackground,
      borderRadius: theme.borderRadius.input,
      borderWidth: 1,
      borderColor: theme.colors.inputBorder,
      paddingHorizontal: theme.spacing[3],
      height: 52,
    },
    inputContainerSelected: {
      borderColor: theme.colors.success,
      borderWidth: 1.5,
    },
    input: {
      flex: 1,
      color: theme.colors.text,
      ...theme.typography.styles.body,
    },
    resultsCard: {
      backgroundColor: cardBg,
      borderRadius: theme.borderRadius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      marginTop: 6,
      overflow: 'hidden',
      ...theme.shadows.md,
    },
    resultItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 14,
      paddingHorizontal: 16,
    },
    resultDivider: {
      borderBottomWidth: 0.5,
      borderBottomColor: theme.colors.divider,
    },
    resultText: {
      ...theme.typography.styles.body,
      color: theme.colors.text,
    },
    customCarBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.colors.primaryMuted,
      borderRadius: theme.borderRadius.md,
      borderWidth: 1,
      borderColor: theme.colors.primaryBorder,
      paddingVertical: 12,
      paddingHorizontal: 16,
      marginTop: 8,
    },
    customCarText: {
      ...theme.typography.styles.captionMedium,
      color: theme.colors.primary,
    },
    yearScroll: {
      gap: 8,
      paddingVertical: 4,
    },
    yearChip: {
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderRadius: theme.borderRadius.full,
      backgroundColor: theme.colors.surfaceSecondary,
      borderWidth: 1,
      borderColor: theme.colors.border,
      minWidth: 70,
      alignItems: 'center',
    },
    yearChipSelected: {
      backgroundColor: theme.colors.primary,
      borderColor: theme.colors.primary,
    },
    yearText: {
      ...theme.typography.styles.captionMedium,
      color: theme.colors.textSecondary,
      fontWeight: '600',
    },
    yearTextSelected: {
      color: '#ffffff',
    },
    suspensionContainer: {
      gap: 12,
    },
    suspensionCard: {
      backgroundColor: cardBg,
      borderRadius: theme.borderRadius.lg,
      borderWidth: 1,
      borderColor: theme.colors.border,
      padding: 16,
      ...theme.shadows.sm,
    },
    suspensionCardSelected: {
      borderColor: theme.colors.primary,
      borderWidth: 1.5,
      backgroundColor: isDark ? 'rgba(30, 64, 175, 0.15)' : 'rgba(238, 243, 255, 0.6)',
    },
    suspensionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
    },
    suspensionIconBg: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: theme.colors.surfaceSecondary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    suspensionIconBgSelected: {
      backgroundColor: theme.colors.primary,
    },
    suspensionName: {
      ...theme.typography.styles.subtitle,
      color: theme.colors.text,
      fontWeight: '700',
      marginBottom: 2,
    },
    suspensionNameSelected: {
      color: theme.colors.primary,
    },
    suspensionDesc: {
      ...theme.typography.styles.caption,
      color: theme.colors.textSecondary,
      fontSize: 12,
      lineHeight: 16,
    },
    saveBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      backgroundColor: theme.colors.primary,
      borderRadius: theme.borderRadius.full,
      height: 54,
      marginTop: 32,
      ...theme.shadows.md,
    },
    saveBtnDisabled: {
      backgroundColor: theme.colors.surfaceSecondary,
      opacity: 0.6,
    },
    saveBtnText: {
      ...theme.typography.styles.label,
      color: '#ffffff',
      fontWeight: '700',
      fontSize: 16,
    },
  });
};
