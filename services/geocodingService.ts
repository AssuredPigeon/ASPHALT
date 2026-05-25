/**
 * geocodingService.ts — src/services/geocodingService.ts
 *
 * Servicio de geocodificación 100% gratuito, sin API key, sin tarjeta:
 *
 *  · Photon (komoot.io)  → primario
 *      - Motor Elasticsearch sobre datos OSM
 *      - Mucho mejor cobertura local que Nominatim crudo
 *      - Bias de proximidad (lat/lon del usuario)
 *      - Sin rate-limit estricto para uso razonable
 *
 *  · Nominatim (OSM)     → fallback y reverse geocoding
 *      - Cola con mínimo 1.2 s entre requests
 *
 * No requiere ninguna cuenta ni token.
 */

const PHOTON_BASE    = 'https://photon.komoot.io';
const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';

const NOMINATIM_MS   = 1_200;
const CACHE_SIZE     = 150;
const MIN_DIST_REV   = 80;

// ─── Tipos ────────────────────────────────────────────────────────────────────

export type PlaceResult = {
  id:           string;
  name:         string;
  display_name: string;
  lat:          number;
  lon:          number;
  category?:    string;
  distance?:    number;
  provider:     'photon' | 'nominatim';
};

export type ReverseResult = {
  road:         string;
  display_name: string;
  city?:        string;
};

export type SearchOptions = {
  limit?: number;
  lat?:   number;
  lon?:   number;
};

// ─── Caché LRU ────────────────────────────────────────────────────────────────

class LRUCache<V> {
  private map = new Map<string, V>();
  constructor(private max: number) {}
  get(key: string): V | undefined {
    if (!this.map.has(key)) return undefined;
    const v = this.map.get(key)!;
    this.map.delete(key); this.map.set(key, v);
    return v;
  }
  set(key: string, value: V) {
    if (this.map.has(key)) this.map.delete(key);
    else if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value!);
    this.map.set(key, value);
  }
}

const searchCache  = new LRUCache<PlaceResult[]>(CACHE_SIZE);
const reverseCache = new LRUCache<ReverseResult>(CACHE_SIZE);

// ─── Cola rate-limiter Nominatim ──────────────────────────────────────────────

let lastNomReq    = 0;
const nomQueue: Array<() => void> = [];
let processingNom = false;

function enqueueNom<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    nomQueue.push(async () => { try { resolve(await fn()); } catch (e) { reject(e); } });
    if (!processingNom) drainNom();
  });
}

async function drainNom() {
  processingNom = true;
  while (nomQueue.length > 0) {
    const wait = NOMINATIM_MS - (Date.now() - lastNomReq);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastNomReq = Date.now();
    await nomQueue.shift()?.();
  }
  processingNom = false;
}

// ─── Haversine ────────────────────────────────────────────────────────────────

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const p1 = (lat1 * Math.PI) / 180, p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a  = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Photon forward ───────────────────────────────────────────────────────────

async function searchPhoton(query: string, opts: SearchOptions): Promise<PlaceResult[]> {
  const { limit = 8, lat, lon } = opts;
  let url = `${PHOTON_BASE}/api/?q=${encodeURIComponent(query)}&limit=${limit}&lang=es`;
  if (lat !== undefined && lon !== undefined) url += `&lat=${lat}&lon=${lon}`;

  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];

  const data = await res.json();
  return (data.features ?? []).map((f: any, i: number) => {
    const p = f.properties ?? {};
    const [fLon, fLat] = f.geometry?.coordinates ?? [0, 0];
    const name = p.name ?? p.street ?? p.city ?? 'Lugar';
    const display_name = [p.name, p.street, p.housenumber, p.city, p.state, p.country]
      .filter(Boolean).join(', ');
    return {
      id:           `photon-${p.osm_id ?? i}`,
      name,
      display_name,
      lat:          fLat,
      lon:          fLon,
      category:     p.osm_value ?? p.osm_key,
      distance:     lat !== undefined ? Math.round(haversine(lat, lon!, fLat, fLon)) : undefined,
      provider:     'photon' as const,
    };
  });
}

// ─── Nominatim forward fallback ───────────────────────────────────────────────

async function searchNominatim(query: string, opts: SearchOptions): Promise<PlaceResult[]> {
  const { limit = 8, lat, lon } = opts;
  return enqueueNom(async () => {
    let url =
      `${NOMINATIM_BASE}/search?q=${encodeURIComponent(query)}` +
      `&format=json&addressdetails=1&limit=${limit}&countrycodes=mx&accept-language=es`;
    if (lat !== undefined && lon !== undefined) url += `&lat=${lat}&lon=${lon}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'AsphaltApp/1.0', Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.map((item: any) => ({
      id:           String(item.place_id ?? Math.random()),
      name:         item.name ?? item.display_name?.split(',')[0] ?? '',
      display_name: item.display_name ?? '',
      lat:          Number(item.lat),
      lon:          Number(item.lon),
      category:     item.type,
      distance:     lat !== undefined
        ? Math.round(haversine(lat, lon!, Number(item.lat), Number(item.lon)))
        : undefined,
      provider: 'nominatim' as const,
    }));
  });
}

// ─── API pública ──────────────────────────────────────────────────────────────

/**
 * Busca lugares por texto.
 * Photon primario (mejor relevancia local en México) + Nominatim fallback.
 * Pasar lat/lon mejora significativamente los resultados.
 */
export async function searchPlaces(
  query:   string,
  options: SearchOptions = {},
): Promise<PlaceResult[]> {
  if (!query || query.trim().length < 2) return [];

  const key = `s:${query.toLowerCase()}:${options.lat ?? ''}:${options.lon ?? ''}`;
  const cached = searchCache.get(key);
  if (cached) return cached;

  try {
    const results = await searchPhoton(query, options);
    if (results.length > 0) { searchCache.set(key, results); return results; }
  } catch (e) {
    console.warn('[geocoding] Photon falló, usando Nominatim:', e);
  }

  try {
    const results = await searchNominatim(query, options);
    searchCache.set(key, results);
    return results;
  } catch {
    return [];
  }
}

/**
 * Reverse geocoding con umbral de distancia.
 * Retorna null si el usuario no se movió suficiente → no actualizar UI.
 */
export async function reverseGeocode(
  lat:             number,
  lon:             number,
  lastGeocodedRef: { current: { lat: number; lon: number } | null },
): Promise<ReverseResult | null> {
  if (lastGeocodedRef.current) {
    const dist = haversine(lastGeocodedRef.current.lat, lastGeocodedRef.current.lon, lat, lon);
    if (dist < MIN_DIST_REV) return null;
  }

  const rLat = parseFloat(lat.toFixed(4));
  const rLon = parseFloat(lon.toFixed(4));
  const key  = `rev:${rLat}:${rLon}`;

  const cached = reverseCache.get(key);
  if (cached) { lastGeocodedRef.current = { lat, lon }; return cached; }

  // Photon reverse
  try {
    const res = await fetch(`${PHOTON_BASE}/reverse?lat=${rLat}&lon=${rLon}&lang=es`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data    = await res.json();
      const feature = data.features?.[0];
      if (feature) {
        const p = feature.properties ?? {};
        const result: ReverseResult = {
          road:         p.street ?? p.name ?? '',
          display_name: [p.name, p.street, p.city, p.state, p.country].filter(Boolean).join(', '),
          city:         p.city ?? p.town ?? p.village ?? '',
        };
        reverseCache.set(key, result);
        lastGeocodedRef.current = { lat, lon };
        return result;
      }
    }
  } catch {}

  // Fallback Nominatim
  return enqueueNom(async () => {
    const res = await fetch(
      `${NOMINATIM_BASE}/reverse?lat=${rLat}&lon=${rLon}&format=json`,
      { headers: { 'User-Agent': 'AsphaltApp/1.0', Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const data = await res.json();
    const result: ReverseResult = {
      road:         data?.address?.road ?? data?.address?.pedestrian ?? '',
      display_name: data?.display_name ?? '',
      city:         data?.address?.city ?? data?.address?.town ?? '',
    };
    reverseCache.set(key, result);
    lastGeocodedRef.current = { lat, lon };
    return result;
  });
}

/**
 * Info del lugar más cercano a unas coordenadas (para tap-on-map).
 */
export async function getPlaceAtCoords(
  lat: number,
  lon: number,
): Promise<PlaceResult | null> {
  try {
    const res = await fetch(`${PHOTON_BASE}/reverse?lat=${lat}&lon=${lon}&lang=es`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data    = await res.json();
      const feature = data.features?.[0];
      if (feature) {
        const p = feature.properties ?? {};
        const [fLon, fLat] = feature.geometry?.coordinates ?? [lon, lat];
        return {
          id:           `photon-rev-${p.osm_id ?? Math.random()}`,
          name:         p.name ?? p.street ?? 'Lugar',
          display_name: [p.name, p.street, p.city, p.state, p.country].filter(Boolean).join(', '),
          lat:          fLat,
          lon:          fLon,
          category:     p.osm_value ?? p.osm_key,
          distance:     Math.round(haversine(lat, lon, fLat, fLon)),
          provider:     'photon',
        };
      }
    }
  } catch {}

  return enqueueNom(async () => {
    const res = await fetch(
      `${NOMINATIM_BASE}/reverse?lat=${lat}&lon=${lon}&format=json`,
      { headers: { 'User-Agent': 'AsphaltApp/1.0', Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      id:           String(data.place_id ?? Math.random()),
      name:         data.name ?? data.display_name?.split(',')[0] ?? 'Lugar',
      display_name: data.display_name ?? '',
      lat:          Number(data.lat),
      lon:          Number(data.lon),
      category:     data.type,
      provider:     'nominatim',
    };
  });
}