import globalAirportsRaw from './globalAirports.json';
import { BUILTIN_AIRPORTS } from './seedData';
import type { AirportMeta } from '../types/efb';

interface CompactAirport {
  iata: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lon: number;
  tz: string;
}

const GLOBAL_MAP = globalAirportsRaw as Record<string, CompactAirport>;

export function lookupGlobalAirport(
  icao: string,
  customAirports?: Record<string, AirportMeta>
): AirportMeta {
  const key = icao.trim().toUpperCase();
  const customHit = customAirports?.[key];
  const globalHit = GLOBAL_MAP[key];
  const builtinHit = BUILTIN_AIRPORTS[key];

  if (customHit || globalHit || builtinHit) {
    // Always preserve lat/lon/country/name from globalAirports.json even if a customAirport entry omitted coords
    const customLat =
      typeof customHit?.lat === 'number' && Number.isFinite(customHit.lat)
        ? customHit.lat
        : undefined;
    const customLon =
      typeof customHit?.lon === 'number' && Number.isFinite(customHit.lon)
        ? customHit.lon
        : undefined;

    return {
      icao: key,
      iata: customHit?.iata || globalHit?.iata || builtinHit?.iata || key.slice(1),
      name: customHit?.name || globalHit?.name || builtinHit?.name,
      // Prefer custom city, then Chinese city name from BUILTIN_AIRPORTS, else English city
      city: customHit?.city || builtinHit?.city || globalHit?.city || key,
      country: customHit?.country || globalHit?.country || builtinHit?.country,
      lat: customLat ?? globalHit?.lat ?? builtinHit?.lat,
      lon: customLon ?? globalHit?.lon ?? builtinHit?.lon,
      timezone: customHit?.timezone || builtinHit?.timezone || globalHit?.tz || 'UTC',
    };
  }

  return {
    icao: key,
    iata: key.slice(1),
    city: key,
    timezone: 'UTC',
  };
}

export function searchGlobalAirports(
  query: string,
  customAirports?: Record<string, AirportMeta>,
  limit = 12
): AirportMeta[] {
  const q = query.trim().toUpperCase();
  const results: AirportMeta[] = [];

  // Search custom airports first
  if (customAirports) {
    for (const meta of Object.values(customAirports)) {
      if (
        !q ||
        meta.icao.includes(q) ||
        meta.iata.includes(q) ||
        meta.city.toUpperCase().includes(q)
      ) {
        results.push(meta);
        if (results.length >= limit) return results;
      }
    }
  }

  // Exact ICAO/IATA match priority
  if (q.length >= 2) {
    const exactIcao = GLOBAL_MAP[q];
    if (exactIcao && !results.some((r) => r.icao === q)) {
      results.push(lookupGlobalAirport(q, customAirports));
    }
  }

  for (const [icao, item] of Object.entries(GLOBAL_MAP)) {
    if (results.some((r) => r.icao === icao)) continue;
    if (!q) {
      // If empty query, prioritize major hubs
      if (BUILTIN_AIRPORTS[icao]) {
        results.push(lookupGlobalAirport(icao, customAirports));
      }
    } else if (
      icao.includes(q) ||
      item.iata.toUpperCase().includes(q) ||
      item.city.toUpperCase().includes(q) ||
      item.name.toUpperCase().includes(q) ||
      (BUILTIN_AIRPORTS[icao]?.city.toUpperCase().includes(q) ?? false)
    ) {
      results.push(lookupGlobalAirport(icao, customAirports));
    }
    if (results.length >= limit) break;
  }

  return results;
}

export function getGlobalAirportsCount(): number {
  return Object.keys(GLOBAL_MAP).length;
}

let CACHED_GLOBAL_AIRPORT_LIST: AirportMeta[] | null = null;

/**
 * Returns a cached flat list of all 5,203 global airports with valid coordinates
 * for high-speed client-side Network Explorer filtering (zero database writes).
 */
export function getAllGlobalAirportsList(): AirportMeta[] {
  if (CACHED_GLOBAL_AIRPORT_LIST) return CACHED_GLOBAL_AIRPORT_LIST;
  const list: AirportMeta[] = [];
  for (const [icao, item] of Object.entries(GLOBAL_MAP)) {
    if (
      typeof item.lat !== 'number' ||
      typeof item.lon !== 'number' ||
      !Number.isFinite(item.lat) ||
      !Number.isFinite(item.lon) ||
      (item.lat === 0 && item.lon === 0)
    ) {
      continue;
    }
    const builtin = BUILTIN_AIRPORTS[icao];
    list.push({
      icao,
      iata: item.iata || builtin?.iata || icao.slice(1),
      name: item.name || builtin?.name,
      city: builtin?.city || item.city || icao,
      country: item.country || builtin?.country,
      lat: item.lat,
      lon: item.lon,
      timezone: builtin?.timezone || item.tz || 'UTC',
    });
  }
  CACHED_GLOBAL_AIRPORT_LIST = list;
  return list;
}
