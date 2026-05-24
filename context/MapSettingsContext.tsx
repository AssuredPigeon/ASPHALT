import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState } from 'react';

// Configuración global del mapa que se comparte entre pantallas
interface MapSettings {
  mapView: '2d' | '3d';
  setMapView: (v: '2d' | '3d') => void;
}

const MapSettingsContext = createContext<MapSettings | undefined>(undefined);
const MAP_VIEW_KEY = '@map_view_mode';

export const MapSettingsProvider = ({ children }: { children: React.ReactNode }) => {
  // Por defecto 2D según el requerimiento
  const [mapView, setMapViewVal] = useState<'2d' | '3d'>('2d');

  useEffect(() => {
    AsyncStorage.getItem(MAP_VIEW_KEY)
      .then((saved) => {
        if (saved === '2d' || saved === '3d') {
          setMapViewVal(saved);
        }
      })
      .catch(console.warn);
  }, []);

  const setMapView = (v: '2d' | '3d') => {
    setMapViewVal(v);
    AsyncStorage.setItem(MAP_VIEW_KEY, v).catch(console.warn);
  };

  return (
    <MapSettingsContext.Provider value={{ mapView, setMapView }}>
      {children}
    </MapSettingsContext.Provider>
  );
};

export const useMapSettings = () => {
  const context = useContext(MapSettingsContext);
  if (!context) throw new Error('useMapSettings must be used inside MapSettingsProvider');
  return context;
};
