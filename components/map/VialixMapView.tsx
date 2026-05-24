import React, { useEffect, useRef } from 'react';
import MapView, { Marker, Region } from 'react-native-maps';

// ─── Tipos ────────────────────────────────────────────────────────────────────
export type EventType = 'bache' | 'tope' | 'otro';

export interface VialixEvent {
  /** ID único del evento — usado para deduplicación */
  id        : string;
  /** Tipo de irregularidad vial */
  type      : EventType;
  latitude  : number;
  longitude : number;
}

interface VialixMapViewProps {
  /** Región visible del mapa */
  region    : Region;
  /** Eventos/marcadores a mostrar */
  events?   : VialixEvent[];
  testID?   : string;
}

/**
 * VialixMapView
 * Componente testeable de mapa para Vialix.
 * - UI-01: Renderiza sin crashes con props mínimas.
 * - UI-03: Llama a animateToRegion cuando cambia la prop `region`.
 * - UI-05: Cada marcador usa el ícono correcto según `event.type`.
 * - UI-07: Deduplica eventos con el mismo ID.
 */
const VialixMapView: React.FC<VialixMapViewProps> = ({
  region,
  events = [],
  testID = 'vialix-map',
}) => {
  const mapRef = useRef<MapView>(null);

  // UI-07: Eliminar marcadores duplicados por ID
  const uniqueEvents = events.filter(
    (evt, idx, arr) => arr.findIndex((x) => x.id === evt.id) === idx,
  );

  // UI-03: Animar al nuevo centro cuando `region` cambia
  useEffect(() => {
    if (mapRef.current) {
      mapRef.current.animateToRegion(region, 500);
    }
  }, [region]);

  return (
    <MapView
      ref={mapRef}
      testID={testID}
      initialRegion={region}
    >
      {uniqueEvents.map((event) => (
        <Marker
          key={event.id}
          testID={`marker-${event.id}`}
          coordinate={{ latitude: event.latitude, longitude: event.longitude }}
          // UI-05: ícono diferenciado por tipo
          image={{ uri: `icon_${event.type}` }}
        />
      ))}
    </MapView>
  );
};

export default VialixMapView;
