import AsphaltMap, { AsphaltMapHandle } from '@/components/map/AsphaltMap';
import DrivingDestinationModal from '@/components/map/DrivingDestinationModal';
import DrivingOverlay from '@/components/map/DrivingOverlay';
import SearchBar from '@/components/map/SearchBar';
import SearchModal from '@/components/map/SearchModal';
import SelectedPlaceCard from '@/components/map/SelectedPlaceCard';
import TripInfoBar from '@/components/map/TripInfoBar';
import { SensorManager } from '@/components/Sensor/SensorManager';
import api from '@/services/api';
import { useTheme } from '@/theme';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../../context/AuthContext';
import { useDrivingMode } from '../../context/DrivingModeContext';

export default function HomeScreen() {
  const [location,     setLocation]     = useState<Location.LocationObject | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useAuth();

  const mapRef   = useRef<AsphaltMapHandle>(null);
  const watchRef = useRef<Location.LocationSubscription | null>(null);

  const { isDriving, destination, startDriving, stopDriving, activeTripId, setActiveTripId } = useDrivingMode();
  const { selectedVehicle, isLoaded } = useAppSettings();

  const [destModalVisible, setDestModalVisible] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<{
    lat: number; lon: number; name: string;
  } | null>(null);
  const [preselectedDest, setPreselectedDest] = useState<{
    lat: number; lon: number; name: string;
  } | null>(null);

  const [activeCategory,  setActiveCategory]  = useState<string | null>(null);
  const [categoryPlaces,  setCategoryPlaces]  = useState<any[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);

  useEffect(() => {
    if (isLoaded && !selectedVehicle) {
      router.replace('/SelectVehicleScreen');
    }
  }, [isLoaded, selectedVehicle]);

  useEffect(() => {
    startLocationTracking();
    return () => { watchRef.current?.remove(); };
  }, []);

  const startLocationTracking = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(t('map.permissionDenied'), t('map.permissionMessage'), [{ text: t('map.ok') }]);
      return;
    }
    watchRef.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 1 },
      (newLocation) => setLocation(newLocation)
    );
  };

  const handleSearchActive = () => setModalVisible(true);

  const handleSelectLocation = (lat: number, lon: number, _name: string) => {
    mapRef.current?.navigateTo(lat, lon);
  };

  const handleNavigateTo = (lat: number, lon: number, name: string) => {
    handleStartDriving(lat, lon, name);
  };

  const handleStartDrivingFromCard = (lat: number, lon: number, name: string) => {
    setSelectedPlace(null);
    handleStartDriving(lat, lon, name);
  };

  // Botón "Iniciar Modo Conducción" del SensorManager → abrir modal
  const handleInitiateDriving = () => {
    setPreselectedDest(null);
    setDestModalVisible(true);
  };

  // ── Iniciar conducción CON destino ────────────────────────────────────────
  const handleStartDriving = async (lat: number, lon: number, name: string) => {
    setDestModalVisible(false);
    setPreselectedDest(null);
    startDriving({ lat, lon, name });
    mapRef.current?.navigateTo(lat, lon);

    if (user && user.id_usuario !== -1 && selectedVehicle) {
      try {
        const id_vehiculo = selectedVehicle.id_vehiculo;
        if (id_vehiculo) {
          const res = await api.post('/api/viajes', { id_vehiculo });
          if (res.data?.viaje?.id_viaje) setActiveTripId(res.data.viaje.id_viaje);
        }
      } catch (err) {
        console.error('Error starting trip on backend:', err);
      }
    }
  };

  // ── Iniciar conducción SIN destino (modo libre) ───────────────────────────
  const handleStartDrivingFree = async () => {
    setDestModalVisible(false);
    setPreselectedDest(null);
    startDriving();   // sin argumentos → destination = null

    if (user && user.id_usuario !== -1 && selectedVehicle) {
      try {
        const id_vehiculo = selectedVehicle.id_vehiculo;
        if (id_vehiculo) {
          const res = await api.post('/api/viajes', { id_vehiculo });
          if (res.data?.viaje?.id_viaje) setActiveTripId(res.data.viaje.id_viaje);
        }
      } catch (err) {
        console.error('Error starting trip on backend:', err);
      }
    }
  };

  // ── Detener conducción ────────────────────────────────────────────────────
  const handleStopDriving = async () => {
    const tripId = activeTripId;
    stopDriving();

    if (user && user.id_usuario !== -1 && tripId) {
      try {
        const mockDist = parseFloat((Math.random() * 10 + 2).toFixed(1));
        await api.put(`/api/viajes/${tripId}/end`, { distancia_km: mockDist });
      } catch (err) {
        console.error('Error ending trip on backend:', err);
      }
    }
  };

  const categoriesList = [
    { name: t('search.categories.Hoteles'),     category: 'Hoteles',     icon: 'bed-outline' as const },
    { name: t('search.categories.Almuerzo'),    category: 'Almuerzo',    icon: 'restaurant-outline' as const },
    { name: t('search.categories.Gasolineras'), category: 'Gasolineras', icon: 'water-outline' as const },
    { name: t('search.categories.Cafeterías'),  category: 'Cafeterías',  icon: 'cafe-outline' as const },
  ];

  const handlePressCategory = async (category: string) => {
    if (activeCategory === category) {
      setActiveCategory(null);
      setCategoryPlaces([]);
      return;
    }
    setActiveCategory(category);
    setCategoryLoading(true);

    const lat   = location?.coords.latitude  ?? 32.5149;
    const lon   = location?.coords.longitude ?? -117.0382;
    const radio = 1500;

    const OVERPASS_TAGS: Record<string, string> = {
      Hoteles:     'node["tourism"~"hotel|motel|hostel|guest_house"]',
      Almuerzo:    'node["amenity"~"restaurant|fast_food|food_court"]',
      Gasolineras: 'node["amenity"="fuel"]',
      Cafeterías:  'node["amenity"~"cafe|coffee_shop"]',
    };

    const tag = OVERPASS_TAGS[category] || `node["amenity"="${category}"]`;
    const overpassQuery = `[out:json][timeout:15];\n${tag}(around:${radio},${lat},${lon});\nout body;`;

    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(overpassQuery)}`,
      });
      if (!res.ok) throw new Error(`Overpass error: ${res.status}`);

      const json     = await res.json();
      const elements: any[] = json.elements ?? [];

      const haversine = (plat: number, plon: number) => {
        const R = 6371000;
        const dLat = (plat - lat) * Math.PI / 180;
        const dLon = (plon - lon) * Math.PI / 180;
        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(lat * Math.PI / 180) * Math.cos(plat * Math.PI / 180) *
          Math.sin(dLon / 2) ** 2;
        return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
      };

      const mapped = elements
        .filter(el => el.lat && el.lon)
        .map(el => ({
          place_id:     String(el.id),
          lat:          String(el.lat),
          lon:          String(el.lon),
          display_name: el.tags?.name ?? el.tags?.brand ?? 'Sin nombre',
          name:         el.tags?.name ?? el.tags?.brand ?? 'Sin nombre',
          category,
          distMeters:   haversine(el.lat, el.lon),
        }))
        .sort((a, b) => a.distMeters - b.distMeters)
        .slice(0, 20);

      setCategoryPlaces(mapped);
      if (mapped.length > 0) mapRef.current?.navigateTo(Number(mapped[0].lat), Number(mapped[0].lon));
    } catch (e) {
      console.log('Error Overpass API:', e);
      setCategoryPlaces([]);
    } finally {
      setCategoryLoading(false);
    }
  };

  const { theme, isDark } = useTheme();

  // Estilos de chips dependientes del tema (no pueden ir en StyleSheet estático)
  const chipStyle = {
    base: {
      backgroundColor: isDark ? 'rgba(30,41,59,0.88)' : 'rgba(255,255,255,0.92)',
      borderColor:     isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)',
    },
    active: {
      backgroundColor: theme.colors.primary,
      borderColor:     theme.colors.primary,
    },
    text: {
      color: isDark ? '#FFFFFF' : theme.colors.text,
    },
    textActive: {
      color: isDark ? '#000000' : '#FFFFFF',
    },
  };

  return (
    <View testID="screen-map" style={styles.container}>

      <AsphaltMap
        ref={mapRef}
        location={location}
        isDriving={isDriving}
        categoryPlaces={categoryPlaces}
        onSelectPlace={(lat, lon, name) => setSelectedPlace({ lat, lon, name })}
      />

      {!isDriving && (
        <>
          <SearchBar onActivate={handleSearchActive} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.categoryScroll}
            contentContainerStyle={styles.categoryScrollContent}
          >
            {categoryLoading && (
              <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginRight: 10 }} />
            )}
            {categoriesList.map((item) => {
              const isSelected = activeCategory === item.category;
              return (
                <TouchableOpacity
                  key={item.category}
                  style={[
                    styles.categoryChip,
                    isSelected ? chipStyle.active : chipStyle.base,
                  ]}
                  activeOpacity={0.8}
                  onPress={() => handlePressCategory(item.category)}
                >
                  <Ionicons
                    name={item.icon}
                    size={15}
                    color={isSelected ? chipStyle.textActive.color : chipStyle.text.color}
                  />
                  <Text style={[
                    styles.categoryChipText,
                    isSelected ? chipStyle.textActive : chipStyle.text,
                  ]}>
                    {item.name}
                  </Text>
                  {isSelected && (
                    <Ionicons name="close" size={14} color={chipStyle.textActive.color} style={{ marginLeft: 2 }} />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </>
      )}

      {/* Overlay de navegación — visible en modo conducción, con o sin destino */}
      {isDriving && (
        <DrivingOverlay
          destination={destination ?? undefined}
          location={location}
          onStop={handleStopDriving}
        />
      )}

      {selectedPlace && !isDriving && (
        <View style={styles.placeCardWrapper}>
          <SelectedPlaceCard
            name={selectedPlace.name}
            lat={selectedPlace.lat}
            lon={selectedPlace.lon}
            onClose={() => setSelectedPlace(null)}
            onStartDriving={handleStartDrivingFromCard}
          />
        </View>
      )}

      <View style={styles.overlay}>
        <SensorManager
          location={location}
          isDriving={isDriving}
          onInitiateDriving={handleInitiateDriving}
        />

        {/* TripInfoBar solo si hay destino */}
        {isDriving && destination && (
          <TripInfoBar destination={destination} location={location} />
        )}
      </View>

      {/* Modal de destino — ahora con onStartFree conectado */}
      <DrivingDestinationModal
        visible={destModalVisible}
        onClose={() => setDestModalVisible(false)}
        onStart={handleStartDriving}
        onStartFree={handleStartDrivingFree}
        location={location}
        preselected={preselectedDest}
      />

      {!isDriving && (
        <SearchModal
          visible={modalVisible}
          onClose={() => setModalVisible(false)}
          onSelectLocation={handleSelectLocation}
          onNavigateTo={handleNavigateTo}
          location={location}
        />
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  overlay: {
    position:          'absolute',
    bottom:            0,
    left:              0,
    right:             0,
    paddingHorizontal: 10,
    paddingBottom:     20,
    zIndex:            10,
    gap:               0,
  },
  placeCardWrapper: {
    position: 'absolute',
    bottom:   150,
    left:     12,
    right:    12,
    zIndex:   20,
  },
  categoryScroll: {
    position: 'absolute',
    top:      115,
    left:     0,
    right:    0,
    zIndex:   100,
    height:   40,
  },
  categoryScrollContent: {
    paddingHorizontal: 16,
    alignItems:        'center',
    gap:               8,
  },
  categoryChip: {
    flexDirection:     'row',
    alignItems:        'center',
    paddingVertical:   6,
    paddingHorizontal: 12,
    borderRadius:      20,
    borderWidth:       1,
    gap:               6,
  },
  categoryChipText: {
    fontSize:   12,
    fontWeight: '600',
  },
});