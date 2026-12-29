import { AirportMeta } from '../types/efb';
import { lonLatToVec, sampleAndSplitPolyline, slerpVec, vecToLonLat } from './mapGeometry';
import { resolveAirportMeta } from './timeUtils';

const EARTH_RADIUS_NM = 3440.065;

export type CorridorId =
  | 'CENTRAL_ASIA_BYPASS'
  | 'NORTH_PACIFIC_BYPASS'
  | 'SOUTH_ASIA_MENA_CORRIDOR'
  | 'GREAT_CIRCLE';

export interface CorridorResult {
  waypoints: [number, number][];
  corridorId: CorridorId;
  corridorLabelZh: string;
  corridorLabelEn: string;
  distanceNm: number;
  directDistanceNm: number;
  detourFactor: number;
  isBypass: boolean;
}

export interface CorridorOptions {
  avoidRussianAirspace?: boolean;
  airline?: string;
  preferEastboundPacific?: boolean;
  customAirports?: Record<string, AirportMeta>;
  steps?: number;
}

export interface PolylineSampleResult {
  position: [number, number];
  bearingDeg: number;
  flownCoords: [number, number][];
  remainingCoords: [number, number][];
}

const CORRIDOR_CACHE = new Map<string, CorridorResult>();
const MAX_CORRIDOR_CACHE = 512;

function sphericalDistRad(a: [number, number], b: [number, number]): number {
  const u = lonLatToVec(a);
  const v = lonLatToVec(b);
  const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  return Math.acos(dot);
}

export function computeSphericalBearingDeg(
  from: [number, number],
  to: [number, number]
): number {
  const rad = Math.PI / 180;
  const lat1 = from[1] * rad;
  const lat2 = to[1] * rad;
  const dLon = (to[0] - from[0]) * rad;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return Number.isFinite(brng) ? Math.round(brng * 10) / 10 : 90;
}

function isEastOrSeAsia([lon, lat]: [number, number]): boolean {
  if (lon < 92 || lon > 152 || lat < -10 || lat > 50) return false;
  // Exclude Russian Far East / Primorsky Krai / Sakhalin
  if (lon > 130.5 && lat > 42.2) return false;
  if (lat > 49.5) return false;
  return true;
}

function isEurope([lon, lat]: [number, number]): boolean {
  // Include Iceland (BIKF at -22.6°E, 64°N) down to Iberia/Mediterranean/Turkey
  if (lon < -26 || lon > 33 || lat < 34 || lat > 72) return false;
  // Exclude European Russia
  if (lon >= 28 && lat >= 44) return false;
  return true;
}

function isMiddleEastOrNorthAfrica([lon, lat]: [number, number]): boolean {
  if (isEurope([lon, lat])) return false;
  // Covers Gulf (OMDB/OTHH/OERK), Levant, Egypt (HECA), North Africa (GMMN)
  return lon >= -10 && lon <= 58 && lat >= 12 && lat <= 35.5;
}

function isHawaii([lon, lat]: [number, number]): boolean {
  return lon >= -162 && lon <= -150 && lat >= 18 && lat <= 25;
}

function isNorthAmerica([lon, lat]: [number, number]): boolean {
  if (isHawaii([lon, lat])) return false;
  return lon >= -168 && lon <= -52 && lat >= 14 && lat <= 72;
}

function interpolateAnchorChain(
  anchors: [number, number][],
  totalSteps: number
): { waypoints: [number, number][]; totalRad: number } {
  if (anchors.length < 2) {
    return { waypoints: anchors, totalRad: 0 };
  }
  const segRads: number[] = [];
  let totalRad = 0;
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const r = sphericalDistRad(anchors[i], anchors[i + 1]);
    segRads.push(r);
    totalRad += r;
  }

  if (totalRad < 1e-6) {
    return { waypoints: [anchors[0], anchors[anchors.length - 1]], totalRad: 0 };
  }

  const waypoints: [number, number][] = [anchors[0]];
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const u = lonLatToVec(anchors[i]);
    const v = lonLatToVec(anchors[i + 1]);
    const segSteps = Math.max(
      3,
      Math.round((segRads[i] / totalRad) * totalSteps)
    );
    for (let s = 1; s <= segSteps; s += 1) {
      const t = s / segSteps;
      waypoints.push(vecToLonLat(slerpVec(u, v, t)));
    }
  }
  // Pin exact destination endpoint
  waypoints[waypoints.length - 1] = anchors[anchors.length - 1];
  return { waypoints, totalRad };
}

function buildAsiaEuropeAnchors(
  asiaCoord: [number, number],
  europeCoord: [number, number]
): [number, number][] {
  const anchors: [number, number][] = [asiaCoord];
  const [aLon, aLat] = asiaCoord;
  const [eLon, eLat] = europeCoord;

  // 1. Exit East Asia via Western China (south of Russia/Mongolia)
  if (aLon > 102) {
    if (aLat > 38) {
      anchors.push([100.5, 38.2]); // Hexi Corridor
    } else {
      anchors.push([96.5, 34.5]); // Qinghai / Western China
    }
  }

  // 2. Southern Central Asia -> Caspian / Baku -> Northern Turkey (all cleanly south of 41.5°N Russia border)
  anchors.push([77.0, 39.2]); // Tarim / Kashgar corridor
  anchors.push([63.0, 40.2]); // Uzbekistan / Turkmenistan south
  anchors.push([49.8, 40.3]); // Caspian / Baku South Caucasus
  anchors.push([35.5, 41.0]); // Northern Turkey / Black Sea south shore

  // 3. European distribution gate (clear of Russia, Kaliningrad & Belarus)
  const isTurkeyOrGreece = (eLon > 26 && eLat < 42.5) || (eLon > 20 && eLat < 40.5);
  if (!isTurkeyOrGreece) {
    anchors.push([28.5, 41.3]); // Istanbul / Thrace gate
    if (eLat >= 54.5 && eLon >= 9) {
      // Nordic hubs (EFHK / ESSA / ENGM / EKCH): route via Hungary -> Southern Baltic west of Kaliningrad (19.6°E)
      anchors.push([19.2, 47.2]);
      anchors.push([16.8, 54.6]);
    } else if (eLon < 15.5) {
      // West / Central / Iberian Europe (EGLL / LFPG / EDDF / LEMD / LPPT / EIDW)
      anchors.push([17.5, 47.6]);
    }
  }

  anchors.push(europeCoord);
  return anchors;
}

function buildAsiaNorthAmericaAnchors(
  asiaCoord: [number, number],
  naCoord: [number, number]
): [number, number][] {
  const anchors: [number, number][] = [asiaCoord];
  const [aLon, aLat] = asiaCoord;
  const [nLon, nLat] = naCoord;

  // 1. Exit East Asia east of Japan — guard Northeast China (e.g. ZYHB) from clipping Primorsky Krai (lon > 130.6, lat > 42.3)
  if (aLat > 41.5 && aLon < 131) {
    anchors.push([127.5, 38.2]); // Korean Peninsula corridor (well west of Russia)
    anchors.push([142.5, 36.2]); // Pacific East of Honshu
  } else if (aLon < 138) {
    anchors.push([142.5, 36.2]); // Pacific East of Honshu
  } else {
    anchors.push([146.5, 38.0]); // Off Eastern Japan
  }

  // 2. North Pacific corridor (strictly south of Sakhalin, Kurils, Kamchatka & Chukotka)
  if (nLat <= 38.5 && nLon <= -98) {
    // US Southwest & Mexico (KLAX / KSFO / MMMX): smooth mid-Pacific PACOTS track
    anchors.push([160.0, 39.2]);
    anchors.push([-176.0, 41.0]);
    anchors.push([-148.0, 38.0]);
  } else if (nLon <= -118 && nLat > 38.5) {
    // Pacific Northwest (CYVR / KSEA)
    anchors.push([158.0, 41.8]);
    anchors.push([176.0, 46.5]);
    anchors.push([-162.0, 50.5]);
    anchors.push([-138.0, 50.0]);
  } else {
    // US East / Central / Canada East / Texas / Florida (KJFK / KBOS / CYUL / CYYZ / KDFW / KAUS / KIAH / KMIA)
    anchors.push([158.0, 41.8]);
    anchors.push([175.0, 46.5]);
    anchors.push([-163.0, 51.5]);
    anchors.push([-142.0, 56.5]); // Gulf of Alaska
    anchors.push([-118.0, 52.5]); // Western Canada corridor
  }

  anchors.push(naCoord);
  return anchors;
}

function buildAsiaMenaAnchors(
  asiaCoord: [number, number],
  menaCoord: [number, number]
): [number, number][] {
  const anchors: [number, number][] = [asiaCoord];
  const [mLon] = menaCoord;

  // Route south of Tibetan Plateau / Himalayas -> Central India -> Arabian Sea -> Gulf/Red Sea corridor
  anchors.push([96.5, 20.8]); // Myanmar / Bay of Bengal north
  anchors.push([76.5, 20.2]); // Central India corridor
  anchors.push([57.0, 22.8]); // Gulf of Oman / Arabian Sea gate
  if (mLon < 42) {
    // Egypt (HECA) / North Africa (GMMN): continue across Saudi / Red Sea corridor
    anchors.push([39.5, 24.5]);
  }
  anchors.push(menaCoord);
  return anchors;
}

/**
 * Core coordinate-level corridor builder (bidirectional, deterministic, antimeridian-safe).
 */
export function buildCorridorFromCoords(
  originCoord: [number, number],
  destCoord: [number, number],
  options: { avoidRussianAirspace?: boolean; steps?: number } = {}
): CorridorResult {
  const avoid = options.avoidRussianAirspace !== false;
  const steps = Math.max(16, Math.min(96, options.steps ?? 56));

  const directRad = sphericalDistRad(originCoord, destCoord);
  const directDistanceNm = Math.max(1, Math.round(directRad * EARTH_RADIUS_NM));

  let anchors: [number, number][] = [originCoord, destCoord];
  let corridorId: CorridorId = 'GREAT_CIRCLE';
  let corridorLabelZh = '标准大圆航线';
  let corridorLabelEn = 'Great Circle';

  if (avoid && directDistanceNm >= 1200) {
    const origAsia = isEastOrSeAsia(originCoord);
    const destAsia = isEastOrSeAsia(destCoord);
    const origEur = isEurope(originCoord);
    const destEur = isEurope(destCoord);
    const origNa = isNorthAmerica(originCoord);
    const destNa = isNorthAmerica(destCoord);
    const origMena = isMiddleEastOrNorthAfrica(originCoord);
    const destMena = isMiddleEastOrNorthAfrica(destCoord);

    if (origAsia && destEur) {
      anchors = buildAsiaEuropeAnchors(originCoord, destCoord);
      corridorId = 'CENTRAL_ASIA_BYPASS';
      corridorLabelZh = '中亚绕飞走廊';
      corridorLabelEn = 'Central Asia Bypass';
    } else if (origEur && destAsia) {
      anchors = buildAsiaEuropeAnchors(destCoord, originCoord).reverse();
      corridorId = 'CENTRAL_ASIA_BYPASS';
      corridorLabelZh = '中亚绕飞走廊';
      corridorLabelEn = 'Central Asia Bypass';
    } else if (origAsia && destNa) {
      anchors = buildAsiaNorthAmericaAnchors(originCoord, destCoord);
      corridorId = 'NORTH_PACIFIC_BYPASS';
      corridorLabelZh = '北太平洋绕飞走廊';
      corridorLabelEn = 'North Pacific Bypass';
    } else if (origNa && destAsia) {
      anchors = buildAsiaNorthAmericaAnchors(destCoord, originCoord).reverse();
      corridorId = 'NORTH_PACIFIC_BYPASS';
      corridorLabelZh = '北太平洋绕飞走廊';
      corridorLabelEn = 'North Pacific Bypass';
    } else if (directDistanceNm >= 2800 && origAsia && destMena) {
      anchors = buildAsiaMenaAnchors(originCoord, destCoord);
      corridorId = 'SOUTH_ASIA_MENA_CORRIDOR';
      corridorLabelZh = '西亚南缘走廊';
      corridorLabelEn = 'South Asia / MENA Corridor';
    } else if (directDistanceNm >= 2800 && origMena && destAsia) {
      anchors = buildAsiaMenaAnchors(destCoord, originCoord).reverse();
      corridorId = 'SOUTH_ASIA_MENA_CORRIDOR';
      corridorLabelZh = '西亚南缘走廊';
      corridorLabelEn = 'South Asia / MENA Corridor';
    }
  }

  const { waypoints, totalRad } = interpolateAnchorChain(anchors, steps);
  const distanceNm = Math.max(directDistanceNm, Math.round(totalRad * EARTH_RADIUS_NM));
  const detourFactor =
    directDistanceNm > 0
      ? Number((distanceNm / directDistanceNm).toFixed(3))
      : 1;

  return {
    waypoints,
    corridorId,
    corridorLabelZh,
    corridorLabelEn,
    distanceNm,
    directDistanceNm,
    detourFactor,
    isBypass: corridorId !== 'GREAT_CIRCLE',
  };
}

/**
 * ICAO-level cached offline airspace corridor polyline generator.
 * Symmetrically avoids Russian airspace for East/SE Asia <-> Europe (Central Asia Bypass)
 * and East/SE Asia <-> North America (North Pacific Bypass) when `avoidRussianAirspace` is enabled.
 */
export function buildFlightCorridorPolyline(
  originIcao: string,
  destIcao: string,
  options: CorridorOptions = {}
): CorridorResult {
  const orig = (originIcao || '').trim().toUpperCase();
  const dest = (destIcao || '').trim().toUpperCase();
  const avoid = options.avoidRussianAirspace !== false;
  const steps = Math.max(16, Math.min(96, options.steps ?? 56));
  const hasCustom = Boolean(
    options.customAirports &&
      (options.customAirports[orig] || options.customAirports[dest])
  );
  const cacheKey = `${orig}->${dest}|${avoid ? '1' : '0'}|${steps}`;

  if (!hasCustom) {
    const cached = CORRIDOR_CACHE.get(cacheKey);
    if (cached) return cached;
  }

  const origMeta = resolveAirportMeta(orig, options.customAirports);
  const destMeta = resolveAirportMeta(dest, options.customAirports);
  const originCoord: [number, number] = [
    origMeta.lon ?? 113.915,
    origMeta.lat ?? 22.3089,
  ];
  const destCoord: [number, number] = [
    destMeta.lon ?? 113.915,
    destMeta.lat ?? 22.3089,
  ];

  const result = buildCorridorFromCoords(originCoord, destCoord, {
    avoidRussianAirspace: avoid,
    steps,
  });

  if (!hasCustom) {
    if (CORRIDOR_CACHE.size >= MAX_CORRIDOR_CACHE) {
      const oldest = CORRIDOR_CACHE.keys().next().value;
      if (oldest) CORRIDOR_CACHE.delete(oldest);
    }
    CORRIDOR_CACHE.set(cacheKey, result);
  }

  return result;
}

/**
 * Samples a [lon, lat] polyline at normalized arc-length fraction `progress ∈ [0, 1]`,
 * returning spherical position, antimeridian-safe true heading (degrees, 0° = North),
 * and split flown/remaining polylines.
 */
export function samplePolylinePosition(
  waypoints: [number, number][],
  progress: number
): PolylineSampleResult {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const split = sampleAndSplitPolyline(waypoints, p);
  if (!split) {
    const fallback = waypoints[0] || [113.915, 22.3089];
    return {
      position: fallback,
      bearingDeg: 90,
      flownCoords: [fallback, fallback],
      remainingCoords: [fallback, fallback],
    };
  }
  const bearingDeg = computeSphericalBearingDeg(split.beforePoint, split.afterPoint);
  return {
    position: split.point,
    bearingDeg,
    flownCoords: split.flownCoords,
    remainingCoords: split.remainingCoords,
  };
}
