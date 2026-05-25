/**
 * nominatimService.ts
 *
 * Servicio centralizado para Nominatim con:
 *  - Caché por query / coordenadas (evita llamadas duplicadas)
 *  - Queue con mínimo 1.2 s entre requests (respeta el rate-limit)
 *  - Debounce de entrada para búsquedas por texto
 *  - Umbral de distancia para reverse-geocoding (solo si se movió > MIN_DIST)
 */

// ─── Constantes ──────────────────────────────────────────────────────────────

const BASE_URL      = 'https://nominatim.openstreetmap.org';
const MIN_INTERVAL  = 1_200;   // ms mínimo entre requests (política de Nominatim)
const CACHE_SIZE    = 100;     // máximo de entradas en caché
const MIN_DIST_M    = 80;      // metros mínimos para re-geocodificar posición
const HEADERS       = {
  'User-Agent': 'AsphaltApp/1.0 (contacto@asphalt.app)',
  Accept:       'application/json',
};

// ─── Tipos ───────────────────────────────────────────────────────────────────

export type NominatimResult = {
  place_id?:     string;
  display_name?: string;
  name?:         string;
  lat:           string;
  lon:           string;
  address?:      Record<string, string>;
};

export type ReverseResult = {
  road:          string;
  display_name:  string;
};

// ─── Cola de requests (rate-limiter) ─────────────────────────────────────────

let lastRequestTime = 0;
const requestQueue: Array<() => void> = [];
let processingQueue = false;

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    requestQueue.push(async () => {
      try { resolve(await fn()); }
      catch (e) { reject(e); }
    });
    if (!processingQueue) drainQueue();
  });
}

async function drainQueue() {
  processingQueue = true;
  while (requestQueue.length > 0) {
    const now  = Date.now();
    const wait = MIN_INTERVAL - (now - lastRequestTime);
    if (wait > 0) await delay(wait);
    lastRequestTime = Date.now();
    const task = requestQueue.shift();
    if (task) await task();
  }
  processingQueue = false;
}

const delay = (ms: number) => new Promise(r => setTimeout(r, ms));

// ─── Caché LRU simple ────────────────────────────────────────────────────────

class LRUCache<V> {
  private map = new Map<string, V>();
  constructor(private max: number) {}

  get(key: string): V | undefined {
    if (!this.map.has(key)) return undefined;
    // Mover al final (más reciente)
    const value = this.map.get(key)!;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: string, value: V) {
    if (this.map.has(key)) this.map.delete(key);
    else if (this.map.size >= this.max) {
      // Eliminar el más antiguo
      this.map.delete(this.map.keys().next().value!);
    }
    this.map.set(key, value);
  }
}

const searchCache  = new LRUCache<NominatimResult[]>(CACHE_SIZE);
const reverseCache = new LRUCache<ReverseResult>(CACHE_SIZE);

// ─── Haversine (para umbral de distancia) ────────────────────────────────────

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R  = 6_371_000;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const a  =
    Math.sin(Δφ / 2) ** 2 +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── API pública ─────────────────────────────────────────────────────────────

/**
 * Búsqueda de lugares por texto.
 * Usa la caché y encola el request para respetar el rate-limit.
 */
export async function searchPlaces(
  query: string,
  options: { limit?: number; lat?: number; lon?: number } = {}
): Promise<NominatimResult[]> {
  if (!query || query.trim().length < 3) return [];

  const { limit = 6, lat, lon } = options;
  const cacheKey = `search:${query.toLowerCase()}:${lat ?? ''}:${lon ?? ''}:${limit}`;

  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  return enqueue(async () => {
    let url = `${BASE_URL}/search?q=${encodeURIComponent(query)}&format=json&limit=${limit}`;
    if (lat !== undefined && lon !== undefined) url += `&lat=${lat}&lon=${lon}`;

    const res = await fetch(url, { headers: HEADERS });

    if (res.status === 429) {
      console.warn('[Nominatim] Rate limit hit — la cola lo reintentará');
      // Reinsertar en la cola con espera extra
      await delay(2_000);
      const retry = await fetch(url, { headers: HEADERS });
      if (!retry.ok) return [];
      const data = await retry.json();
      searchCache.set(cacheKey, data);
      return data;
    }

    if (!res.ok) return [];
    const data: NominatimResult[] = await res.json();
    searchCache.set(cacheKey, data);
    return data;
  });
}

/**
 * Reverse geocoding con caché y umbral de distancia.
 * `lastGeocodedRef` debe ser un objeto mutable { lat, lon } | null
 * que el componente persiste entre renders (useRef).
 */
export async function reverseGeocode(
  lat: number,
  lon: number,
  lastGeocodedRef: { current: { lat: number; lon: number } | null }
): Promise<ReverseResult | null> {
  // Omitir si apenas se movió
  if (lastGeocodedRef.current) {
    const dist = haversine(lastGeocodedRef.current.lat, lastGeocodedRef.current.lon, lat, lon);
    if (dist < MIN_DIST_M) return null; // null = "sin cambio"
  }

  // Redondear a 4 decimales (~11 m de precisión) para maximizar hits de caché
  const roundedLat = parseFloat(lat.toFixed(4));
  const roundedLon = parseFloat(lon.toFixed(4));
  const cacheKey   = `rev:${roundedLat}:${roundedLon}`;

  const cached = reverseCache.get(cacheKey);
  if (cached) {
    lastGeocodedRef.current = { lat, lon };
    return cached;
  }

  return enqueue(async () => {
    const url = `${BASE_URL}/reverse?lat=${roundedLat}&lon=${roundedLon}&format=json`;
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) return null;

    const data = await res.json();
    const result: ReverseResult = {
      road:         data?.address?.road ?? data?.address?.pedestrian ?? '',
      display_name: data?.display_name ?? '',
    };

    reverseCache.set(cacheKey, result);
    lastGeocodedRef.current = { lat, lon };
    return result;
  });
}

// ─── Hook de debounce para inputs de búsqueda ────────────────────────────────

/**
 * Devuelve una versión debounced de `searchPlaces` lista para usarse
 * en un TextInput.onChangeText.
 *
 * Uso:
 *   const { debounceSearch, loading } = useNominatimSearch();
 *   <TextInput onChangeText={t => debounceSearch(t, setResults, setLoading)} />
 */
export function useNominatimSearch(debounceMs = 900) {
  // Usamos una referencia al timeout para que sea estable entre renders
  // (no necesita useState para el timer)
  let timer: ReturnType<typeof setTimeout> | null = null;

  const debounceSearch = (
    text:       string,
    setResults: (r: NominatimResult[]) => void,
    setLoading: (v: boolean) => void,
    options:    { limit?: number; lat?: number; lon?: number } = {}
  ) => {
    if (timer) clearTimeout(timer);
    if (text.length < 3) { setResults([]); return; }

    setLoading(true);
    timer = setTimeout(async () => {
      try {
        const data = await searchPlaces(text, options);
        setResults(data);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, debounceMs);
  };

  return { debounceSearch };
}
