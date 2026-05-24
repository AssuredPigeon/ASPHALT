/**
 * Vialix — Plan de Pruebas Unitarias v2.0
 * Módulo: UI Components
 * Archivo: components/__tests__/ui.test.tsx
 * Framework: Jest + jest-expo + @testing-library/react-native
 * Equipo: Contreras · Sandoval · Tornero — UABC 6to Semestre
 *
 * 7 pruebas | 2 CRÍTICAS · 4 ALTAS · 1 MEDIA
 *
 * Mocks necesarios:
 *   - react-native-maps        → evita módulos nativos no disponibles en CI
 *   - @/services/api           → evita llamadas HTTP en tests unitarios
 *   - Contexts de la app       → se proveen directamente como props
 */

import React, { useState } from 'react';
import { fireEvent, render } from '@testing-library/react-native';

// ── Fixtures ──────────────────────────────────────────────────────────────────
import { BASE_REGION, BORDER_REGION } from './fixtures';

// ── Componentes bajo prueba ───────────────────────────────────────────────────
import VialixMapView from '../map/VialixMapView';
import AlertBanner   from '../ui/AlertBanner';
import OnboardingPermission from '../ui/OnboardingPermission';

// ─────────────────────────────────────────────────────────────────────────────
// MOCK: react-native-maps
// La variable empieza con "mock" → babel-jest la hoistea junto con jest.mock()
// ─────────────────────────────────────────────────────────────────────────────
const mockAnimateToRegion = jest.fn();
const mockAnimateCamera   = jest.fn();

jest.mock('react-native-maps', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { View } = require('react-native');

  /**
   * MockMapView — forwardRef para que VialixMapView pueda obtener el ref
   * e invocar animateToRegion() a través de useImperativeHandle.
   */
  const MockMapView = React.forwardRef(
    ({ testID, children }: { testID?: string; children?: React.ReactNode }, ref: any) => {
      React.useImperativeHandle(ref, () => ({
        animateToRegion: mockAnimateToRegion,
        animateCamera  : mockAnimateCamera,
      }));
      return React.createElement(View, { testID: testID ?? 'mock-mapview' }, children);
    },
  );
  MockMapView.displayName = 'MockMapView';

  /** MockMarker — renderiza icono como testID para verificación (UI-05) */
  const MockMarker = ({
    testID,
    image,
  }: {
    testID?: string;
    image?: { uri: string };
    coordinate?: any;
  }) =>
    React.createElement(
      View,
      { testID: testID ?? 'mock-marker' },
      React.createElement(View, { testID: `icon-${image?.uri ?? 'unknown'}` }),
    );

  const MockPolyline = () => null;

  return {
    __esModule: true,
    default   : MockMapView,
    Marker    : MockMarker,
    Polyline  : MockPolyline,
  };
});

// ─────────────────────────────────────────────────────────────────────────────
// MOCK: @/services/api (eje de VialixMapView si se extiende; prevención)
// ─────────────────────────────────────────────────────────────────────────────
jest.mock('@/services/api', () => ({
  get : jest.fn().mockResolvedValue({ data: { calles: [] } }),
  post: jest.fn().mockResolvedValue({ data: {} }),
}), { virtual: true });

// Reset de mocks entre pruebas ─────────────────────────────────────────────────
beforeEach(() => {
  mockAnimateToRegion.mockClear();
  mockAnimateCamera.mockClear();
});

// ═════════════════════════════════════════════════════════════════════════════
// UI-01 [CRÍTICA] — <MapView> renderiza sin crashes con props mínimas
// ═════════════════════════════════════════════════════════════════════════════
describe('UI-01 | <VialixMapView> — Render con props mínimas', () => {
  test('[CRÍTICA] El mapa se monta sin lanzar errores con region=BASE y markers=[]', () => {
    const { getByTestId } = render(
      <VialixMapView region={BASE_REGION} events={[]} testID="vialix-map" />,
    );

    // El componente debe existir en el árbol de componentes
    expect(getByTestId('vialix-map')).toBeTruthy();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// UI-02 [CRÍTICA] — <OnboardingPermission> "Permitir" invoca requestPermission()
// ═════════════════════════════════════════════════════════════════════════════
describe('UI-02 | <OnboardingPermission> — Botón "Permitir" llama requestPermission()', () => {
  test('[CRÍTICA] Al presionar "Permitir" el callback requestPermission se invoca exactamente 1 vez', () => {
    const mockRequestPermission = jest.fn();

    const { getByTestId } = render(
      <OnboardingPermission requestPermission={mockRequestPermission} />,
    );

    fireEvent.press(getByTestId('onboarding-permission-allow-btn'));

    expect(mockRequestPermission).toHaveBeenCalledTimes(1);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// UI-03 [ALTA] — <MapView> llama animateToRegion al cambiar la prop `region`
// ═════════════════════════════════════════════════════════════════════════════
describe('UI-03 | <VialixMapView> — Actualiza región al recibir nueva prop', () => {
  test('[ALTA] Cuando region cambia a BORDER_ZONE, animateToRegion es llamado con esa región', () => {
    const { rerender } = render(
      <VialixMapView region={BASE_REGION} events={[]} />,
    );

    // Limpiar las llamadas del mount inicial
    mockAnimateToRegion.mockClear();

    // Re-render con la nueva región (BORDER_ZONE)
    rerender(<VialixMapView region={BORDER_REGION} events={[]} />);

    expect(mockAnimateToRegion).toHaveBeenCalledTimes(1);
    expect(mockAnimateToRegion).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude : BORDER_REGION.latitude,
        longitude: BORDER_REGION.longitude,
      }),
      expect.any(Number),
    );
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// UI-04 [ALTA] — <AlertBanner> severity='media' → backgroundColor '#F4B942'
// ═════════════════════════════════════════════════════════════════════════════
describe('UI-04 | <AlertBanner> — Color correcto según severidad', () => {
  test("[ALTA] severity='media' produce backgroundColor '#F4B942' (naranja-ámbar)", () => {
    const { getByTestId } = render(
      <AlertBanner
        message="Bache detectado a 200 m"
        severity="media"
        visible={true}
        onDismiss={jest.fn()}
        testID="alert-banner"
      />,
    );

    const banner     = getByTestId('alert-banner');
    const styleArray = banner.props.style as any[];

    // La segunda entrada del array de estilos contiene el backgroundColor inline
    const hasCorrectColor = Array.isArray(styleArray)
      ? styleArray.some((s) => s && s.backgroundColor === '#F4B942')
      : (styleArray as any)?.backgroundColor === '#F4B942';

    expect(hasCorrectColor).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// UI-05 [ALTA] — Marcador type='bache' usa ícono 'bache', no 'tope'
// ═════════════════════════════════════════════════════════════════════════════
describe('UI-05 | <VialixMapView> — Ícono correcto por tipo de evento', () => {
  test('[ALTA] Marcador con type=bache renderiza icon_bache y NO icon_tope', () => {
    const { getByTestId, queryByTestId } = render(
      <VialixMapView
        region={BASE_REGION}
        events={[
          { id: 'evt1', type: 'bache', latitude: BASE_REGION.latitude, longitude: BASE_REGION.longitude },
        ]}
      />,
    );

    // El ícono de bache debe existir
    expect(getByTestId('icon-icon_bache')).toBeTruthy();
    // El ícono de tope NO debe existir para este evento
    expect(queryByTestId('icon-icon_tope')).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// UI-06 [ALTA] — <AlertBanner> presionar "X" → onDismiss() invocado, visible→false
// ═════════════════════════════════════════════════════════════════════════════
describe('UI-06 | <AlertBanner> — Botón "X" cierra la alerta', () => {
  test('[ALTA] Al presionar X se llama onDismiss() y la alerta desaparece del árbol', () => {
    const mockDismiss = jest.fn();

    // Componente wrapper con estado para simular el ciclo completo
    const WrappedAlert = () => {
      const [visible, setVisible] = useState(true);
      return (
        <AlertBanner
          message="Tope a 50 m"
          severity="baja"
          visible={visible}
          onDismiss={() => {
            mockDismiss();
            setVisible(false);
          }}
          testID="alert-test"
        />
      );
    };

    const { getByTestId, queryByTestId } = render(<WrappedAlert />);

    // La alerta es visible inicialmente
    expect(getByTestId('alert-test')).toBeTruthy();

    // Presionar el botón de cierre
    fireEvent.press(getByTestId('alert-test-dismiss'));

    // onDismiss fue invocado
    expect(mockDismiss).toHaveBeenCalledTimes(1);

    // La alerta ya no está en el árbol (visible === false → return null)
    expect(queryByTestId('alert-test')).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// UI-07 [MEDIA] — <MapView> no renderiza marcadores duplicados (mismo ID)
// ═════════════════════════════════════════════════════════════════════════════
describe('UI-07 | <VialixMapView> — Deduplicación de eventos con mismo ID', () => {
  test('[MEDIA] Dos eventos con el mismo ID producen un solo marcador en el mapa', () => {
    const eventoDuplicado = {
      id       : 'bache-99',
      type     : 'bache' as const,
      latitude : BASE_REGION.latitude,
      longitude: BASE_REGION.longitude,
    };

    const { getAllByTestId } = render(
      <VialixMapView
        region={BASE_REGION}
        // El mismo evento se pasa dos veces
        events={[eventoDuplicado, eventoDuplicado]}
      />,
    );

    // Debe haber exactamente 1 marcador con ese ID (no 2)
    const markers = getAllByTestId('marker-bache-99');
    expect(markers.length).toBe(1);
  });
});
