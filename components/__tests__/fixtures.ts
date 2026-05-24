/**
 * Vialix — Plan de Pruebas Unitarias v2.0
 * Fixtures compartidos para los tres módulos de prueba
 * Archivo: components/__tests__/fixtures.ts
 * Equipo: Contreras · Sandoval · Tornero — UABC 6to Semestre
 */
import type { Region } from 'react-native-maps';

// ─── Coordenadas de referencia ────────────────────────────────────────────────

/** Centro de Tijuana — usado en la mayoría de los tests */
export const BASE = { lat: 32.3653, lon: -117.0613 } as const;

/** Zona fronteriza TJ-SD — SEC-10 */
export const BORDER_ZONE = { lat: 32.5213, lon: -117.0462 } as const;

// ─── Regiones para MapView ────────────────────────────────────────────────────

export const BASE_REGION: Region = {
  latitude      : BASE.lat,
  longitude     : BASE.lon,
  latitudeDelta : 0.01,
  longitudeDelta: 0.01,
};

export const BORDER_REGION: Region = {
  latitude      : BORDER_ZONE.lat,
  longitude     : BORDER_ZONE.lon,
  latitudeDelta : 0.01,
  longitudeDelta: 0.01,
};

// ─── Fixtures de eventos / anomalías ─────────────────────────────────────────

export const MOCK_EVENT_VALID = {
  latitud  : BASE.lat,
  longitud : BASE.lon,
  id_tipo  : 1,
  clase    : 'bache',
  confianza: 0.75,
} as const;

export const MOCK_EVENT_LOW_CF = {
  ...MOCK_EVENT_VALID,
  confianza: 0.65,    // por debajo del umbral — debe ser rechazado
} as const;

// ─── Usuarios para escenario de consenso ─────────────────────────────────────

export const MOCK_USER_A = {
  id_usuario: 1,
  email     : 'usuarioa@vialix.mx',
  nombre    : 'Usuario A',
  coords    : { lat: BASE.lat + 0.00005, lon: BASE.lon + 0.00005 },
};

export const MOCK_USER_B = {
  id_usuario: 2,
  email     : 'usuariob@vialix.mx',
  nombre    : 'Usuario B',
  coords    : { lat: BASE.lat - 0.00003, lon: BASE.lon + 0.00002 },
};

export const MOCK_USER_C = {
  id_usuario: 3,
  email     : 'usuarioc@vialix.mx',
  nombre    : 'Usuario C',
  coords    : { lat: BASE.lat + 0.00008, lon: BASE.lon - 0.00004 },
};

// ─── Tokens JWT (listos para tests de API y seguridad) ───────────────────────
// Nota: los valores reales se generan en cada archivo de test con el
// secret de prueba. Aquí se declaran las estructuras de payload.

export const MOCK_TOKEN_PAYLOAD_VALID = {
  id_usuario: 1,
  email     : 'user@test.com',
  rol       : 'conductor',
} as const;
