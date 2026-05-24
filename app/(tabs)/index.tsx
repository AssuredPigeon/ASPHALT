import AsphaltMap, { AsphaltMapHandle } from '@/components/map/AsphaltMap';
import DrivingDestinationModal from '@/components/map/DrivingDestinationModal';
import DrivingOverlay from '@/components/map/DrivingOverlay';
import SearchBar from '@/components/map/SearchBar';
import SearchModal from '@/components/map/SearchModal';
import SelectedPlaceCard from '@/components/map/SelectedPlaceCard';
import TripInfoBar from '@/components/map/TripInfoBar';
import { SensorManager } from '@/components/Sensor/SensorManager';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, View, ScrollView, TouchableOpacity, Text, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useDrivingMode } from '../../context/DrivingModeContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from 'expo-router';
import api from '@/services/api';
import { useTheme } from '@/theme';

export default function HomeScreen() {
  const [location,     setLocation]     = useState<Location.LocationObject | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useAuth();

  // Ref del handle de AsphaltMap para navegar programáticamente
  const mapRef   = useRef<AsphaltMapHandle>(null);
  const watchRef = useRef<Location.LocationSubscription | null>(null);

  //  Estado modo conducción (contexto global) 
  const { isDriving, destination, startDriving, stopDriving, activeTripId, setActiveTripId } = useDrivingMode();
  
  //  Vehículo seleccionado 
  const { selectedVehicle, isLoaded } = useAppSettings();

  //  Modal de selección de destino 
  const [destModalVisible, setDestModalVisible] = useState(false);

  //  Lugar seleccionado desde SearchModal para mostrar SelectedPlaceCard 
  const [selectedPlace, setSelectedPlace] = useState<{
    lat:  number;
    lon:  number;
    name: string;
  } | null>(null);

  // Destino pre-cargado que pasa a DrivingDestinationModal cuando viene desde SelectedPlaceCard
  const [preselectedDest, setPreselectedDest] = useState<{
    lat: number; lon: number; name: string;
  } | null>(null);

  // Estados para búsqueda por categorías en el mapa
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [categoryPlaces, setCategoryPlaces] = useState<any[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);

  // Redirigir al registro si es la primera vez que abre la app
  useEffect(() => {
    if (isLoaded && !selectedVehicle) {
      router.replace('/SelectVehicleScreen');
    }
  }, [isLoaded, selectedVehicle]);

  useEffect(() => {
    startLocationTracking();
    return () => {
      watchRef.current?.remove();
    };
  }, []);

  const startLocationTracking = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status !== 'granted') {
      Alert.alert(
        t('map.permissionDenied'),
        t('map.permissionMessage'),
        [{ text: t('map.ok') }]
      );
      return;
    }

    watchRef.current = await Location.watchPositionAsync(
      {
        accuracy:         Location.Accuracy.BestForNavigation,
        timeInterval:     1000,
        distanceInterval: 1,
      },
      (newLocation) => setLocation(newLocation)
    );
  };

  // Abrir SearchModal
  const handleSearchActive = () => setModalVisible(true);

  // Navegar el mapa a la ubicación seleccionada
  const handleSelectLocation = (lat: number, lon: number, _name: string) => {
    mapRef.current?.navigateTo(lat, lon);
  };

  // Al tocar "Cómo llegar" en SearchModal → iniciar conducción directamente
  const handleNavigateTo = (lat: number, lon: number, name: string) => {
    handleStartDriving(lat, lon, name);
  };

  // Al tocar "Cómo llegar" en SelectedPlaceCard → iniciar conducción directamente
  const handleStartDrivingFromCard = (lat: number, lon: number, name: string) => {
    setSelectedPlace(null);
    handleStartDriving(lat, lon, name);
  };

  // Botón "Iniciar Modo Conducción" del SensorManager → abrir modal sin pre-carga
  const handleInitiateDriving = () => {
    setPreselectedDest(null);
    setDestModalVisible(true);
  };

  const categoriesList = [
    { name: t('search.categories.Hoteles'),     category: 'Hoteles',     icon: 'bed-outline' as const },
    { name: t('search.categories.Almuerzo'),    category: 'Almuerzo',    icon: 'restaurant-outline' as const },
    { name: t('search.categories.Gasolineras'), category: 'Gasolineras', icon: 'water-outline' as const },
    { name: t('search.categories.Cafeterías'),  category: 'Cafeterías',  icon: 'cafe-outline' as const },
  ];

  const CATEGORY_QUERIES: Record<string, string> = {
    Hoteles:     'hotel',
    Almuerzo:    'restaurant',
    Gasolineras: 'fuel',
    Cafeterías:  'cafe',
  };

  const handlePressCategory = async (category: string) => {
    // Si se presiona el mismo chip activo, se desactiva y limpian los marcadores
    if (activeCategory === category) {
      setActiveCategory(null);
      setCategoryPlaces([]);
      return;
    }

    setActiveCategory(category);
    setCategoryLoading(true);

    const lat = location?.coords.latitude ?? 32.5149;
    const lon = location?.coords.longitude ?? -117.0382;
    const radio = 1500; // 1.5 km de radio — igual a como lo hace Google Maps

    // Overpass API: consulta directa a la BD de OpenStreetMap por tipo de lugar
    // Es la única API que devuelve POIs reales por categoría dentro de un radio
    const OVERPASS_TAGS: Record<string, string> = {
      Hoteles:     'node["tourism"~"hotel|motel|hostel|guest_house"]',
      Almuerzo:    'node["amenity"~"restaurant|fast_food|food_court"]',
      Gasolineras: 'node["amenity"="fuel"]',
      Cafeterías:  'node["amenity"~"cafe|coffee_shop"]',
    };

    const tag = OVERPASS_TAGS[category] || `node["amenity"="${category}"]`;
    const overpassQuery = `
      [out:json][timeout:15];
      ${tag}(around:${radio},${lat},${lon});
      out body;
    `;

    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(overpassQuery)}`,
      });

      if (!res.ok) throw new Error(`Overpass error: ${res.status}`);

      const json = await res.json();
      const elements: any[] = json.elements ?? [];

      // Haversine para calcular distancia exacta en metros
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
          place_id: String(el.id),
          lat: String(el.lat),
          lon: String(el.lon),
          display_name: el.tags?.name ?? el.tags?.brand ?? 'Sin nombre',
          name:         el.tags?.name ?? el.tags?.brand ?? 'Sin nombre',
          category,
          distMeters: haversine(el.lat, el.lon),
        }))
        .sort((a, b) => a.distMeters - b.distMeters)
        .slice(0, 20); // Máximo 20 pines en el mapa — como Google Maps

      setCategoryPlaces(mapped);

      // Centrar el mapa en el lugar más cercano
      if (mapped.length > 0) {
        mapRef.current?.navigateTo(Number(mapped[0].lat), Number(mapped[0].lon));
      }
    } catch (e) {
      console.log('Error Overpass API:', e);
      setCategoryPlaces([]);
    } finally {
      setCategoryLoading(false);
    }
  };

  // Confirmar destino y arrancar modo conducción
  const handleStartDriving = async (lat: number, lon: number, name: string) => {
    setDestModalVisible(false);
    setPreselectedDest(null);
    startDriving({ lat, lon, name });
    mapRef.current?.navigateTo(lat, lon);

    // Registrar inicio de viaje en backend si está logueado y no es invitado
    if (user && user.id_usuario !== -1 && selectedVehicle) {
      try {
        const id_vehiculo = selectedVehicle.id_vehiculo;
        if (id_vehiculo) {
          const res = await api.post('/api/viajes', { id_vehiculo });
          if (res.data?.viaje?.id_viaje) {
            setActiveTripId(res.data.viaje.id_viaje);
          }
        }
      } catch (err) {
        console.error('Error starting trip on backend:', err);
      }
    }
  };

  // Detener modo conducción
  const handleStopDriving = async () => {
    const tripId = activeTripId;
    stopDriving();

    // Finalizar viaje en backend si corresponde
    if (user && user.id_usuario !== -1 && tripId) {
      try {
        // Enviar distancia aleatoria/simulada para la beta (ej. entre 2 y 15 km)
        const mockDist = parseFloat((Math.random() * 10 + 2).toFixed(1));
        await api.put(`/api/viajes/${tripId}/end`, { distancia_km: mockDist });
      } catch (err) {
        console.error('Error ending trip on backend:', err);
      }
    }
  };

  const { theme } = useTheme();

  return (
    <View testID="screen-map" style={styles.container}>

      {/* Mapa principal — isDriving sube los botones GPS/capas para no solapar el panel */}
      <AsphaltMap 
        ref={mapRef} 
        location={location} 
        isDriving={isDriving} 
        categoryPlaces={categoryPlaces}
        onSelectPlace={(lat, lon, name) => setSelectedPlace({ lat, lon, name })}
      />

      {/* SearchBar — se oculta durante el modo conducción */}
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
              <ActivityIndicator 
                size="small" 
                color={theme.colors.primary} 
                style={{ marginRight: 10 }} 
              />
            )}
            {categoriesList.map((item) => {
              const isSelected = activeCategory === item.category;
              return (
                <TouchableOpacity
                  key={item.category}
                  style={[
                    styles.categoryChip,
                    isSelected && styles.categoryChipActive,
                  ]}
                  activeOpacity={0.8}
                  onPress={() => handlePressCategory(item.category)}
                >
                  <Ionicons 
                    name={item.icon} 
                    size={15} 
                    color={isSelected ? '#ffffff' : theme.colors.text} 
                  />
                  <Text style={[
                    styles.categoryChipText,
                    isSelected && styles.categoryChipTextActive,
                  ]}>
                    {item.name}
                  </Text>
                  {isSelected && (
                    <Ionicons name="close" size={14} color="#ffffff" style={{ marginLeft: 2 }} />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </>
      )}

      {/* Overlay de navegación activa (flecha + botón Detener) */}
      {isDriving && destination && (
        <DrivingOverlay
          destination={destination}
          location={location}
          onStop={handleStopDriving}
        />
      )}

      {/* Tarjeta de lugar seleccionado con "Cómo llegar" */}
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

      {/* Panel inferior: SensorManager + TripInfoBar */}
      <View style={styles.overlay}>
        <SensorManager
          location={location}
          isDriving={isDriving}
          onInitiateDriving={handleInitiateDriving}
        />

        {/* Barra de info del viaje — solo en modo conducción */}
        {isDriving && destination && (
          <TripInfoBar
            destination={destination}
            location={location}
          />
        )}
      </View>

      {/* Modal de selección de destino */}
      <DrivingDestinationModal
        visible={destModalVisible}
        onClose={() => setDestModalVisible(false)}
        onStart={handleStartDriving}
        location={location}
        preselected={preselectedDest}
      />

      {/* Modal de búsqueda general — oculto durante modo conducción */}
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
  container: {
    flex: 1,
  },
  overlay: {
    position:          'absolute',
    bottom:            0,
    left:              0,
    right:             0,
    paddingHorizontal: 10,
    paddingBottom:     20,
    zIndex:            10,
    gap:               0, // TripInfoBar y SensorManager tienen su propio margen
  },
  // Tarjeta de lugar: anclada justo por encima del panel inferior
  placeCardWrapper: {
    position:          'absolute',
    bottom:            150, // Por encima del overlay inferior
    left:              12,
    right:             12,
    zIndex:            20,
  },
  categoryScroll: {
    position: 'absolute',
    top: 115,
    left: 0,
    right: 0,
    zIndex: 100,
    height: 40,
  },
  categoryScrollContent: {
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 8,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.85)',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    gap: 6,
  },
  categoryChipActive: {
    backgroundColor: '#00D4FF',
    borderColor: '#00D4FF',
  },
  categoryChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  categoryChipTextActive: {
    color: '#000000',
    fontWeight: '700',
  },
});