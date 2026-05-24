import api from '@/services/api';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { LocationObject } from 'expo-location';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import MapView, { Polyline, Region, Marker } from 'react-native-maps';

import { SoundMode, useDrivingMode } from '../../context/DrivingModeContext';
import { useMapSettings } from '../../context/MapSettingsContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import StreetQualityLayer, { CalleEstado } from './StreetQualityLayer';

// Define la forma
export type AsphaltMapHandle = {
  navigateTo: (lat: number, lon: number) => void;
};

// Tendrá esos parámetros
interface Props {
  location:   LocationObject | null;
  isDriving?: boolean;   // Cuando conduce, los botones laterales suben para no solapar el panel
  categoryPlaces?: any[];
  onSelectPlace?: (lat: number, lon: number, name: string) => void;
}

// Función que devuelve arreglo con info de calles
async function fetchStreetsFromAPI(region: Region): Promise<CalleEstado[]> {
  // Limites del mapa
  const south = region.latitude - region.latitudeDelta / 2;
  const north = region.latitude + region.latitudeDelta / 2;
  const west = region.longitude - region.longitudeDelta / 2;
  const east = region.longitude + region.longitudeDelta / 2;
  // Simplificar geometrías según el zoom (delta grande = zoom lejano)
  const simplify = region.latitudeDelta > 0.05 ? 0.001
    : region.latitudeDelta > 0.02 ? 0.0005
      : 0;
  const limit = region.latitudeDelta > 0.05 ? 150
    : region.latitudeDelta > 0.02 ? 200
      : 300;
  const { data } = await api.get('/api/calles/viewport', {
    params: { south, north, west, east, limit, simplify },
  });

  return data.calles;  // Ya viene en el formato que espera StreetQualityLayer
}

// Obtiene la ruta real entre dos puntos usando OSRM (OpenStreetMap routing)
// Devuelve array de coordenadas { latitude, longitude } para dibujar la Polyline
async function fetchRoute(
  fromLat: number, fromLon: number,
  toLat:   number, toLon:   number
): Promise<{ latitude: number; longitude: number }[]> {
  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
    `${fromLon},${fromLat};${toLon},${toLat}` +
    `?overview=full&geometries=geojson`;

  const res  = await fetch(url, { headers: { 'Accept': 'application/json' } });
  const data = await res.json();

  if (data.code !== 'Ok' || !data.routes?.[0]) return [];

  // OSRM devuelve [lon, lat] — invertimos a { latitude, longitude }
  return (data.routes[0].geometry.coordinates as [number, number][]).map(
    ([lon, lat]) => ({ latitude: lat, longitude: lon })
  );
}

// Tipo de capa activa del menú flotante
// "none"    sin ninguna capa activada
// "heatmap" muestra el mapa de calor de calidad vial
// "3d"      inclina la cámara para mostrar edificios en perspectiva
type LayerMode = 'none' | 'heatmap' | '3d';

// Vista activa durante conducción
// "close"  zoom cercano con pitch 3D
// "route"  zoom lejano para ver toda la ruta
type DriveView = 'close' | 'route';

// Leyenda
const LEYENDA = [
  { color: 'rgba(50,  220, 90,  0.85)', label: 'Bueno (76–100)' },
  { color: 'rgba(245, 205, 30,  0.85)', label: 'Regular (51–75)' },
  { color: 'rgba(255, 150, 50,  0.88)', label: 'Malo (26–50)' },
  { color: 'rgba(255, 90,  90,  0.95)', label: 'Crítico (0–25)' },
];

// Iconos y colores del modo de sonido — igual que imagen 1
const SOUND_CONFIG: Record<SoundMode, { icon: string; color: string }> = {
  narration: { icon: 'volume-high',   color: '#4C8DFF' },  // Azul — narración completa
  alerts:    { icon: 'volume-medium', color: '#F59E0B' },  // Amarillo — solo alertas
  mute:      { icon: 'volume-mute',   color: '#EF4444' },  // Rojo — silencio
};

// Ciclo del botón de sonido: narración -> alertas -> silencio -> narración
const SOUND_CYCLE: SoundMode[] = ['narration', 'alerts', 'mute'];

// Componente que recibe un prop y se controla mediante ref
const AsphaltMap = forwardRef<AsphaltMapHandle, Props>(({ location, isDriving = false, categoryPlaces = [], onSelectPlace }, ref) => {
  const { theme, isDark } = useTheme();
  const styles = makeStyles(theme, isDark, isDriving);

  // Lee la preferencia de vista del contexto compartido con Settings
  const { mapView, setMapView } = useMapSettings();

  // Lee el estado de audio y el destino desde el contexto de conducción
  const { soundMode, setSoundMode, destination } = useDrivingMode();

  // Lee la configuración global de volumen y voz
  const { voiceVolume } = useAppSettings();

  const mapRef = useRef<MapView>(null); // Guarda ref y es null de momento
  const lastLocationRef = useRef<LocationObject | null>(null); // Guarda la última locación conocida y es null de momento
  const regionRef = useRef<Region | null>(null); // Guarda la región actual visible y es null de momento
  const cacheRef = useRef<Map<string, CalleEstado[]>>(new Map());
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [followUser, setFollowUser] = useState(true);  // Controla si sigue al usuario o no
  const [menuOpen, setMenuOpen] = useState(false);  // controla visibilidad del menú de capas
  const [activeLayer, setActiveLayer] = useState<LayerMode>('none'); // define la capa activa
  const [calles, setCalles] = useState<CalleEstado[]>([]); // Calles que se mostrarán
  const [loading, setLoading] = useState(false); // UI de carga

  // Estados de alertas activas
  const lastAlertTimeRef = useRef<number>(0);
  const alertedAnomaliesRef = useRef<Set<number>>(new Set());
  const [activeAlert, setActiveAlert] = useState<{ id: number; msg: string } | null>(null);

  // Coordenadas de la ruta calculada por OSRM — se dibuja como Polyline sobre el mapa
  const [routeCoords, setRouteCoords] = useState<{ latitude: number; longitude: number }[]>([]);

  // Consultar baches cercanos en conducción para síntesis de voz y banners visuales
  useEffect(() => {
    if (!isDriving || !location) {
      if (activeAlert) setActiveAlert(null);
      return;
    }

    const checkNearbyPotholes = async () => {
      const now = Date.now();
      // Polling inteligente cada 5.5 segundos
      if (now - lastAlertTimeRef.current < 5500) return;
      lastAlertTimeRef.current = now;

      try {
        const { latitude, longitude } = location.coords;
        const res = await api.get('/api/anomalias/nearby', {
          params: {
            lat: latitude,
            lng: longitude,
            radio: 150, // Radio de 150 metros
          }
        });

        const nearby = res.data?.anomalias || [];
        // Buscar un bache severo/moderado no alertado aún
        const target = nearby.find((anom: any) => {
          const id = anom.id_anomalia;
          return !alertedAnomaliesRef.current.has(id);
        });

        if (target) {
          const id = target.id_anomalia;
          const dist = Math.round(target.distancia_metros);
          const typeName = target.tipo_nombre || 'Bache';
          const msg = `¡Precaución! ${typeName} ${target.severidad} a ${dist} metros.`;

          alertedAnomaliesRef.current.add(id);
          setActiveAlert({ id, msg });

          // Disparar TTS por voz si no está silenciado
          if (soundMode === 'narration' || soundMode === 'alerts') {
            import('expo-speech').then((Speech) => {
              Speech.stop();
              Speech.speak(msg, {
                language: 'es-MX',
                volume: voiceVolume,
              });
            });
          }

          // Desvanecer el banner después de 4.5 segundos
          setTimeout(() => {
            setActiveAlert(prev => prev?.id === id ? null : prev);
          }, 4500);
        }
      } catch (err) {
        console.log('Error al consultar baches en ruta:', err);
      }
    };

    checkNearbyPotholes();
  }, [location, isDriving, soundMode, voiceVolume]);

  // Vista activa durante conducción: 'close' (3D cerca) o 'route' (todo el trayecto)
  const [driveView, setDriveView] = useState<DriveView>('close');

  // Derivados para hacer el JSX más legible
  const heatmapVisible = activeLayer === 'heatmap';
  const is3D = activeLayer === '3d';

  // Ruta: calcular cuando inicia la conducción o cambia el destino 
  useEffect(() => {
    if (!isDriving || !location || !destination) {
      setRouteCoords([]); // Limpiar ruta al salir del modo conducción
      return;
    }

    fetchRoute(
      location.coords.latitude,
      location.coords.longitude,
      destination.lat,
      destination.lon
    )
      .then(coords => setRouteCoords(coords))
      .catch(() => setRouteCoords([]));
  }, [isDriving, destination]); // Solo recalcula al cambiar destino, no en cada posición GPS

  // Vista cercana en conducción: pitch 75 + zoom urbano 
  const enterCloseView = () => {
    setDriveView('close');
    setFollowUser(true);
    if (!location) return;
    mapRef.current?.animateCamera(
      {
        center:   { latitude: location.coords.latitude, longitude: location.coords.longitude },
        pitch:    75,
        altitude: 350,
        zoom:     18,
      },
      { duration: 800 }
    );
  };

  // Vista lejana en conducción: encuadra toda la ruta 
  const enterRouteView = () => {
    setDriveView('route');
    setFollowUser(false);
    if (!location || !destination) return;

    // Calcular el centro entre posición actual y destino
    const midLat = (location.coords.latitude  + destination.lat) / 2;
    const midLon = (location.coords.longitude + destination.lon) / 2;

    // Delta para ver ambos puntos con margen
    const deltaLat = Math.abs(location.coords.latitude  - destination.lat) * 1.5;
    const deltaLon = Math.abs(location.coords.longitude - destination.lon) * 1.5;

    mapRef.current?.animateToRegion(
      {
        latitude:      midLat,
        longitude:     midLon,
        latitudeDelta:  Math.max(deltaLat, 0.05),
        longitudeDelta: Math.max(deltaLon, 0.05),
      },
      900
    );
    mapRef.current?.animateCamera({ pitch: 0 }, { duration: 600 });
  };

  // Al entrar al modo conducción, activar la vista cercana por defecto
  useEffect(() => {
    if (isDriving) {
      // Pequeño delay para que el mapa esté listo antes de animar
      setTimeout(() => enterCloseView(), 400);
    }
  }, [isDriving]);

  // Ciclar al siguiente modo de sonido
  const cycleSound = () => {
    const currentIdx = SOUND_CYCLE.indexOf(soundMode);
    const nextIdx    = (currentIdx + 1) % SOUND_CYCLE.length;
    setSoundMode(SOUND_CYCLE[nextIdx]);
  };

  // Reacciona al cambio de mapView desde Settings.
  useEffect(() => {
    if (mapView === '3d') {
      // Settings activó 3D = reflejarlo en el menú del mapa también
      setActiveLayer('3d');
      mapRef.current?.animateCamera({ pitch: 75, altitude: 400 }, { duration: 900 });
    } else {
      // Settings activó 2D = limpiar el 3D del menú y aplanar cámara
      if (activeLayer === '3d') setActiveLayer('none');
      mapRef.current?.animateCamera({ pitch: 0, altitude: 1500 }, { duration: 600 });
    }
  }, [mapView]);

  // Fetch geometría desde el backend
  const loadStreets = async (region: Region) => {
    // Si el zoom es muy lejano, no cargar calles (evita lag)
    if (region.latitudeDelta > 0.04) {
      setCalles([]);
      return;
    }

    const key = [
      region.latitude.toFixed(3),
      region.longitude.toFixed(3),
      region.latitudeDelta.toFixed(3),
    ].join(',');

    if (cacheRef.current.has(key)) {
      setCalles(cacheRef.current.get(key)!);
      return;
    }

    try {
      const data = await fetchStreetsFromAPI(region);
      cacheRef.current.set(key, data);
      setCalles(prev => {
        // Combinar calles nuevas con las existentes (sin duplicados)
        const ids = new Set(data.map(c => c.id_calle));
        const kept = prev.filter(c => !ids.has(c.id_calle));
        return [...kept, ...data];
      });
    } catch (e) {
      // Silencioso - mantiene las calles que ya tenía
    }
  };

  // Al activar heatmap, cargar de inmediato
  useEffect(() => {
    if (!heatmapVisible) return;
    const region = regionRef.current ?? (location ? {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
      latitudeDelta: 0.02,
      longitudeDelta: 0.02,
    } : null);
    if (region) loadStreets(region);
  }, [heatmapVisible]);

  // Al mover el mapa con heatmap activo, recargar con debounce
  const handleRegionChange = (region: Region) => {
    regionRef.current = region;
    if (!heatmapVisible) return;

    // Limpiar si zoom muy lejano
    if (region.latitudeDelta > 0.04) {
      setCalles([]);
      return;
    }

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => loadStreets(region), 300);
  };

  // Vista 3D: pitch 75 grados para ver los edificios en perspectiva pronunciada.
  // altitude 400 acerca la cámara para que los edificios sean más notorios.
  const enter3D = () => {
    mapRef.current?.animateCamera(
      { pitch: 75, altitude: 400 },
      { duration: 900 }
    );
  };

  // Al salir del 3D se restablece pitch 0 para volver a la vista aérea plana.
  // Si Settings tiene el 3D activo, se respeta y no se aplana.
  const exit3D = () => {
    const targetPitch = mapView === '3d' ? 75 : 0;
    const targetAltitude = mapView === '3d' ? 400 : 1500;
    mapRef.current?.animateCamera(
      { pitch: targetPitch, altitude: targetAltitude },
      { duration: 600 }
    );
  };

  // Selección de capa desde el menú flotante.
  // Si el usuario toca la capa que ya está activa, la desactiva.
  const selectLayer = (mode: LayerMode) => {
    setMenuOpen(false);

    if (activeLayer === mode) {
      if (mode === '3d') {
        exit3D();
        setMapView('2d');   // sincroniza contexto y Settings se entera
      }
      setActiveLayer('none');
      return;
    }

    if (activeLayer === '3d') exit3D();

    setActiveLayer(mode);
    if (mode === '3d') {
      enter3D();
      setMapView('3d'); // sincroniza contexto y Settings se entera
    }
  };

  // Imperative handle
  useImperativeHandle(ref, () => ({
    navigateTo: (lat: number, lon: number) => {
      setFollowUser(false);
      mapRef.current?.animateToRegion(
        { latitude: lat, longitude: lon, latitudeDelta: 0.01, longitudeDelta: 0.01 },
        1000
      );
    },
  }));

  // Map styles
  const lightMapStyle = [
    { elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#c9e6ff' }] },
  ];
  const darkMapStyle = [
    { elementType: 'geometry', stylers: [{ color: '#2b2b2b' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#bdbdbd' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#3a3a3a' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#1e3a5f' }] },
  ];

  // Seguimiento GPS
  const getDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371000, r = (v: number) => v * Math.PI / 180;
    const dLat = r(lat2 - lat1), dLon = r(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const getRegion = (loc: LocationObject): Region => {
    const speed = loc.coords.speed ?? 0;
    const delta = speed > 25 ? 0.02 : speed > 15 ? 0.01 : 0.005;
    return { latitude: loc.coords.latitude, longitude: loc.coords.longitude, latitudeDelta: delta, longitudeDelta: delta };
  };

  useEffect(() => {
    if (!location || !followUser) return;
    const last = lastLocationRef.current;
    if (last && getDistance(last.coords.latitude, last.coords.longitude, location.coords.latitude, location.coords.longitude) < 15) return;
    lastLocationRef.current = location;
    const region = getRegion(location);
    mapRef.current?.animateToRegion(region, 500);
    regionRef.current = region;
  }, [location, followUser]);

  const goToUser = () => {
    if (!location) return;
    lastLocationRef.current = null;
    setFollowUser(true);
    mapRef.current?.animateToRegion(getRegion(location), 500);
  };
  const handleUserPan = () => setFollowUser(false);

  // El mapa está en 3D si el menú del mapa lo activó O si Settings lo tiene en '3d'
  const mapIs3D = is3D || mapView === '3d';

  return (
    <>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFillObject}
        mapType={Platform.OS === 'ios' ? (isDark ? 'mutedStandard' : 'standard') : 'standard'}
        {...(Platform.OS === 'android' && { customMapStyle: isDark ? darkMapStyle : lightMapStyle })}
        showsUserLocation
        showsMyLocationButton={false}
        showsBuildings       // habilita edificios 3D nativos del mapa
        rotateEnabled
        pitchEnabled
        showsCompass
        compassOffset={{ x: 0, y: 150 }}
        onPanDrag={handleUserPan}
        followsUserLocation={false}
        onRegionChangeComplete={handleRegionChange}
        onPoiClick={(e) => {
          const { coordinate, name } = e.nativeEvent;
          onSelectPlace?.(coordinate.latitude, coordinate.longitude, name);
        }}
      >
        <StreetQualityLayer calles={calles} visible={heatmapVisible} />

        {/* Ruta iluminada — solo visible durante el modo conducción */}
        {isDriving && routeCoords.length > 1 && (
          <>
            {/* Sombra exterior de la ruta para mayor contraste */}
            <Polyline
              coordinates={routeCoords}
              strokeColor="rgba(0,0,0,0.25)"
              strokeWidth={10}
              lineJoin="round"
              lineCap="round"
            />
            {/* Línea principal azul brillante */}
            <Polyline
              coordinates={routeCoords}
              strokeColor="#2E8FFF"
              strokeWidth={7}
              lineJoin="round"
              lineCap="round"
            />
          </>
        )}

        {/* Marcadores de búsqueda de categorías (Hoteles, Restaurantes, etc) */}
        {!isDriving && categoryPlaces.map((place, idx) => {
          const lat = Number(place.lat);
          const lon = Number(place.lon);
          if (isNaN(lat) || isNaN(lon)) return null;

          let iconName: any = 'location-on';
          if (place.category === 'Hoteles') iconName = 'hotel';
          else if (place.category === 'Almuerzo') iconName = 'restaurant';
          else if (place.category === 'Gasolineras') iconName = 'local-gas-station';
          else if (place.category === 'Cafeterías') iconName = 'local-cafe';

          return (
            <Marker
              key={place.place_id ?? `cat-${idx}`}
              coordinate={{ latitude: lat, longitude: lon }}
              onPress={() => onSelectPlace?.(lat, lon, place.display_name ?? place.name ?? 'Lugar')}
            >
              <View style={styles.categoryMarker}>
                <MaterialIcons name={iconName} size={15} color="#fff" />
              </View>
            </Marker>
          );
        })}
      </MapView>

      {/* Capa transparente que cierra el menú al tocar fuera de él */}
      {menuOpen && (
        <TouchableWithoutFeedback onPress={() => setMenuOpen(false)}>
          <View style={StyleSheet.absoluteFillObject} />
        </TouchableWithoutFeedback>
      )}

      {/* Spinner mientras carga la API */}
      {heatmapVisible && loading && (
        <View style={styles.loadingBadge}>
          <ActivityIndicator size="small" color={theme.colors.primary} />
          <Text style={styles.loadingText}>Cargando calles…</Text>
        </View>
      )}

      {/* GPS */}
      <Pressable
        onPress={goToUser}
        style={({ pressed }) => [styles.gpsButton, pressed && styles.gpsButtonPressed]}
      >
        <MaterialIcons
          name={followUser ? 'gps-fixed' : 'gps-not-fixed'}
          size={24}
          color={followUser ? theme.colors.primary : theme.colors.textSecondary}
        />
      </Pressable>

      {/* Botones exclusivos del modo conducción: vista + sonido en pill vertical */}
      {isDriving && (
        <View style={styles.drivingPill}>

          {/* Vista cercana 3D */}
          <Pressable
            onPress={enterCloseView}
            style={({ pressed }) => [
              styles.pillBtn,
              driveView === 'close' && styles.pillBtnActive,
              pressed && styles.pillBtnPressed,
            ]}
          >
            <Ionicons
              name="navigate"
              size={22}
              color={driveView === 'close' ? theme.colors.primary : theme.colors.textSecondary}
            />
          </Pressable>

          <View style={styles.pillDivider} />

          {/* Vista lejana — toda la ruta */}
          <Pressable
            onPress={enterRouteView}
            style={({ pressed }) => [
              styles.pillBtn,
              driveView === 'route' && styles.pillBtnActive,
              pressed && styles.pillBtnPressed,
            ]}
          >
            <Ionicons
              name="map-outline"
              size={22}
              color={driveView === 'route' ? theme.colors.primary : theme.colors.textSecondary}
            />
          </Pressable>

          <View style={styles.pillDivider} />

          {/* Botón de audio — cicla entre narración, alertas y silencio */}
          <Pressable
            onPress={cycleSound}
            style={({ pressed }) => [styles.pillBtn, pressed && styles.pillBtnPressed]}
          >
            <Ionicons
              name={SOUND_CONFIG[soundMode].icon as any}
              size={22}
              color={SOUND_CONFIG[soundMode].color}
            />
          </Pressable>

        </View>
      )}

      {/* Menú flotante de capas, aparece a la izquierda del botón layers */}
      {menuOpen && (
        <View style={styles.layerMenu}>

          <Pressable
            onPress={() => selectLayer('heatmap')}
            style={({ pressed }) => [
              styles.menuItem,
              heatmapVisible && styles.menuItemActive,
              pressed && styles.menuItemPressed,
            ]}
          >
            <View style={[styles.menuIcon, heatmapVisible && styles.menuIconActive]}>
              <MaterialIcons
                name="whatshot"
                size={18}
                color={heatmapVisible ? theme.colors.primary : theme.colors.textSecondary}
              />
            </View>
            <Text style={[styles.menuLabel, heatmapVisible && styles.menuLabelActive]}>
              Mapa de calor
            </Text>
            {heatmapVisible && (
              <MaterialIcons name="check" size={14} color={theme.colors.primary} />
            )}
          </Pressable>

          <View style={styles.menuDivider} />

          <Pressable
            onPress={() => selectLayer('3d')}
            style={({ pressed }) => [
              styles.menuItem,
              is3D && styles.menuItemActive,
              pressed && styles.menuItemPressed,
            ]}
          >
            <View style={[styles.menuIcon, is3D && styles.menuIconActive]}>
              <MaterialIcons
                name="view-in-ar"
                size={18}
                color={is3D ? theme.colors.primary : theme.colors.textSecondary}
              />
            </View>
            <Text style={[styles.menuLabel, is3D && styles.menuLabelActive]}>
              Vista 3D
            </Text>
            {is3D && (
              <MaterialIcons name="check" size={14} color={theme.colors.primary} />
            )}
          </Pressable>

        </View>
      )}

      {/* Botón layers: siempre visible — el heatmap también es útil durante la conducción */}
      <Pressable
          onPress={() => setMenuOpen(p => !p)}
          style={({ pressed }) => [
            styles.heatmapButton,
            (menuOpen || activeLayer !== 'none') && styles.heatmapButtonActive,
            pressed && styles.heatmapButtonPressed,
          ]}
        >
          <MaterialIcons
            name="layers"
            size={24}
            color={(menuOpen || activeLayer !== 'none') ? theme.colors.primary : theme.colors.textSecondary}
          />
        </Pressable>

      {/* Leyenda de colores, visible solo cuando el heatmap está activo */}
      {heatmapVisible && (
        <View style={styles.legend}>
          <Text style={styles.legendTitle}>Estado de calles</Text>
          {LEYENDA.map(item => (
            <View key={item.label} style={styles.legendRow}>
              <View style={[styles.legendDot, { backgroundColor: item.color }]} />
              <Text style={styles.legendLabel}>{item.label}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Badge que indica que el mapa está en 3D, ya sea por el menú o por Settings */}
      {mapIs3D && !isDriving && (
        <View style={styles.badge3D}>
          <Text style={styles.badge3DText}>3D</Text>
        </View>
      )}

      {/* Banner de alerta visual en tiempo real de baches en el mapa */}
      {activeAlert && (
        <View style={styles.alertBanner}>
          <Ionicons name="warning" size={22} color="#fff" />
          <Text style={styles.alertBannerText} numberOfLines={2}>
            {activeAlert.msg}
          </Text>
        </View>
      )}
    </>
  );
});

export default AsphaltMap;

// Estilos
const makeStyles = (theme: AppTheme, isDark: boolean, isDriving: boolean = false) => {
  const panel    = isDark ? 'rgba(26,39,68,0.96)' : 'rgba(255,255,255,0.97)';
  const pillBg   = isDark ? 'rgba(15,22,45,0.92)' : 'rgba(255,255,255,0.95)';

  return StyleSheet.create({
    gpsButton: {
      position: 'absolute', bottom: 250, right: theme.spacing.screenH,
      backgroundColor: theme.colors.surface, padding: theme.spacing[3.5],
      borderRadius: theme.borderRadius.full, borderWidth: 1,
      borderColor: theme.colors.border, ...theme.shadows.lg,
    },
    gpsButtonPressed: { backgroundColor: theme.colors.primaryMuted, borderColor: theme.colors.primaryBorder },

    // Botón layers, misma posición y tamaño que el anterior heatmapButton
    heatmapButton: {
      position: 'absolute', bottom: 318, right: theme.spacing.screenH,
      backgroundColor: theme.colors.surface, padding: theme.spacing[3.5],
      borderRadius: theme.borderRadius.full, borderWidth: 1,
      borderColor: theme.colors.border, ...theme.shadows.lg,
    },
    heatmapButtonActive: { backgroundColor: theme.colors.primaryMuted, borderColor: theme.colors.primaryBorder },
    heatmapButtonPressed: { opacity: 0.7 },

    // Menú flotante que aparece a la izquierda del botón layers
    layerMenu: {
      position: 'absolute',
      bottom: 318,
      right: theme.spacing.screenH + 56,
      backgroundColor: panel,
      borderRadius: theme.borderRadius.lg,
      borderWidth: 1,
      borderColor: theme.colors.border,
      overflow: 'hidden',
      minWidth: 175,
      ...theme.shadows.xl,
    },
    menuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: theme.spacing[3],
      paddingHorizontal: theme.spacing[3.5],
      gap: theme.spacing[2.5],
    },
    menuItemActive: { backgroundColor: theme.colors.primaryMuted },
    menuItemPressed: { opacity: 0.7 },
    menuIcon: {
      width: 32, height: 32,
      borderRadius: theme.borderRadius.sm,
      backgroundColor: theme.colors.surfaceSecondary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    menuIconActive: { backgroundColor: theme.colors.primaryMuted },
    menuLabel: {
      flex: 1,
      fontSize: 13,
      fontWeight: '500',
      color: theme.colors.textSecondary,
    },
    menuLabelActive: { color: theme.colors.text },
    menuDivider: {
      height: 1,
      backgroundColor: theme.colors.divider,
      marginHorizontal: theme.spacing[3],
    },

    loadingBadge: {
      position: 'absolute', bottom: 390, right: theme.spacing.screenH,
      backgroundColor: isDark ? 'rgba(26,39,68,0.92)' : 'rgba(255,255,255,0.94)',
      borderRadius: theme.borderRadius.lg, paddingVertical: theme.spacing[1.5],
      paddingHorizontal: theme.spacing[3], borderWidth: 1, borderColor: theme.colors.border,
      flexDirection: 'row', alignItems: 'center', gap: theme.spacing[2], ...theme.shadows.md,
    },
    loadingText: { fontSize: 11, color: theme.colors.textSecondary },

    legend: {
      position: 'absolute', top: 120, right: theme.spacing.screenH,
      backgroundColor: isDark ? 'rgba(26,39,68,0.92)' : 'rgba(255,255,255,0.94)',
      borderRadius: theme.borderRadius.lg, paddingVertical: theme.spacing[2],
      paddingHorizontal: theme.spacing[3], borderWidth: 1, borderColor: theme.colors.border,
      minWidth: 148, ...theme.shadows.md,
    },
    legendTitle: {
      fontSize: 11, fontWeight: '600', color: theme.colors.textSecondary,
      marginBottom: theme.spacing[1.5], textTransform: 'uppercase', letterSpacing: 0.5,
    },
    legendRow: { flexDirection: 'row', alignItems: 'center', marginVertical: theme.spacing[0.5] },
    legendDot: { width: 10, height: 10, borderRadius: theme.borderRadius.full, marginRight: theme.spacing[2] },
    legendLabel: { fontSize: 11, color: theme.colors.text },

    // Badge pequeño que aparece cuando el mapa está en 3D
    badge3D: {
      position: 'absolute',
      top: 120,
      right: theme.spacing.screenH,
      backgroundColor: theme.colors.primaryMuted,
      borderRadius: theme.borderRadius.sm,
      paddingVertical: theme.spacing[1],
      paddingHorizontal: theme.spacing[2.5],
      borderWidth: 1,
      borderColor: theme.colors.primaryBorder,
      ...theme.shadows.sm,
    },
    badge3DText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.colors.primary,
      letterSpacing: 1,
    },

    // ── Pill vertical con botones exclusivos del modo conducción ──
    // Posicionada a la derecha, sobre los botones GPS/layers
    drivingPill: {
      position:        'absolute',
      right:           theme.spacing.screenH,
      bottom:          390,   // Encima del botón layers (318) y GPS (250) sin solaparse
      backgroundColor: pillBg,
      borderRadius:    theme.borderRadius.full,
      borderWidth:     1,
      borderColor:     theme.colors.border,
      overflow:        'hidden',
      ...theme.shadows.xl,
    },
    pillBtn: {
      width:          50,
      height:         50,
      alignItems:     'center',
      justifyContent: 'center',
    },
    pillBtnActive: {
      backgroundColor: theme.colors.primaryMuted,
    },
    pillBtnPressed: {
      opacity: 0.6,
    },
    pillDivider: {
      height:          1,
      backgroundColor: theme.colors.border,
      marginHorizontal: theme.spacing[2],
    },
    categoryMarker: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: theme.colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: '#ffffff',
      ...theme.shadows.md,
    },
    alertBanner: {
      position: 'absolute',
      top: 60,
      left: theme.spacing.screenH,
      right: theme.spacing.screenH,
      backgroundColor: '#EF4444',
      borderRadius: theme.borderRadius.lg,
      paddingVertical: theme.spacing[3],
      paddingHorizontal: theme.spacing[4],
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing[3],
      zIndex: 9999,
      ...theme.shadows.lg,
    },
    alertBannerText: {
      flex: 1,
      color: '#fff',
      fontSize: 14,
      fontWeight: '700',
    },
  });
};