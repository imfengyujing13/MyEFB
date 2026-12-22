import { getAllGlobalAirportsList } from '../data/airportDb';
import { AirlinePreset } from '../data/airlinePresets';
import {
  AirportMeta,
  DestinationTier,
  DispatchTask,
  FlightLogEntry,
  FlightNumberTier,
  PilotProfile,
  Region,
  RoutePair,
} from '../types/efb';
import {
  classifyFlightNumberTier,
  suggestSafeFlightPair,
} from './flightNumberGuard';
import {
  DestinationTierFilter,
  DurationBucket,
  getDestinationTier,
  OCC_DURATION_BUCKETS,
  OccRegion,
  TimeMetric,
} from './occScheduler';
import {
  calculateGreatCircleNm,
  getAirportLocalParts,
  resolveAirportMeta,
} from './timeUtils';

/**
 * Curated Starter Pack builder (P17): picks 8–10 balanced short / medium / long-haul routes
 * from the selected airline preset so new pilots get a clean, diverse route book immediately.
 */
export function buildCuratedStarterRoutes(preset: AirlinePreset): RoutePair[] {
  const all = preset.routes.map((r) => ({ ...r, source: 'SEED' as const }));
  if (all.length <= 10) return all;

  const shortPool = all.filter((r) => r.estMinutes < 240); // < 4h
  const medPool = all.filter((r) => r.estMinutes >= 240 && r.estMinutes < 540); // 4-9h
  const longPool = all.filter((r) => r.estMinutes >= 540); // >= 9h

  const picked: RoutePair[] = [];
  const seen = new Set<string>();
  const take = (pool: RoutePair[], limit: number) => {
    // Prefer distinct regions inside each range bucket
    const usedRegions = new Set<string>();
    for (const r of pool) {
      if (picked.length >= 10 || limit <= 0) break;
      if (seen.has(r.id) || usedRegions.has(r.region)) continue;
      picked.push(r);
      seen.add(r.id);
      usedRegions.add(r.region);
      limit -= 1;
    }
    for (const r of pool) {
      if (picked.length >= 10 || limit <= 0) break;
      if (seen.has(r.id)) continue;
      picked.push(r);
      seen.add(r.id);
      limit -= 1;
    }
  };

  take(shortPool, 3);
  take(medPool, 3);
  take(longPool, 4);

  // Fill up to 9 if any bucket was small
  for (const r of all) {
    if (picked.length >= 9) break;
    if (!seen.has(r.id)) {
      picked.push(r);
      seen.add(r.id);
    }
  }

  return picked;
}

/**
 * Builds an undirected airport pair key so VHHH-YBCS and YBCS-VHHH match cleanly.
 */
export function makeRoutePairKey(icaoA: string, icaoB: string): string {
  const a = (icaoA || '').trim().toUpperCase();
  const b = (icaoB || '').trim().toUpperCase();
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export interface RouteBookPartition {
  flownOrFav: RoutePair[];
  unflownSeed: RoutePair[];
  flownCountByRouteId: Record<string, number>;
}

/**
 * Partitions user's Route Book into:
 * - flownOrFav: flown in Logbook (either direction) OR isFavorite OR source USER/OCC/EXPLORE
 * - unflownSeed: built-in SEED routes with 0 logs and not favorited
 */
export function partitionRouteBook(
  routes: RoutePair[],
  logs: FlightLogEntry[]
): RouteBookPartition {
  const pairLogCounts = new Map<string, number>();
  for (const l of logs) {
    const key = makeRoutePairKey(l.depIcao, l.arrIcao);
    pairLogCounts.set(key, (pairLogCounts.get(key) || 0) + 1);
  }

  const flownOrFav: RoutePair[] = [];
  const unflownSeed: RoutePair[] = [];
  const flownCountByRouteId: Record<string, number> = {};

  for (const r of routes) {
    const key = makeRoutePairKey(r.hubIcao, r.destIcao);
    const flownCount = pairLogCounts.get(key) || 0;
    flownCountByRouteId[r.id] = flownCount;

    const isPersonalSource =
      r.source === 'USER' ||
      r.source === 'OCC' ||
      r.source === 'EXPLORE' ||
      Boolean(r.isCustom);

    if (flownCount > 0 || r.isFavorite || isPersonalSource) {
      flownOrFav.push(r);
    } else {
      unflownSeed.push(r);
    }
  }

  return { flownOrFav, unflownSeed, flownCountByRouteId };
}

/**
 * Safely removes ONLY unflown, non-favorited SEED routes that have NO active dispatch tasks.
 * Never touches Logbook, favorites, USER/OCC/EXPLORE routes, or active tasks.
 */
export function purgeUnflownSeedRoutes(
  routes: RoutePair[],
  logs: FlightLogEntry[],
  dispatches: DispatchTask[]
): { nextRoutes: RoutePair[]; removedCount: number } {
  const pairLogSet = new Set(logs.map((l) => makeRoutePairKey(l.depIcao, l.arrIcao)));
  const activeRouteIds = new Set<string>();
  const activePairKeys = new Set<string>();

  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
    if (d.routeId) activeRouteIds.add(d.routeId);
    if (d.outbound) activePairKeys.add(makeRoutePairKey(d.outbound.depIcao, d.outbound.arrIcao));
    if (d.inbound) activePairKeys.add(makeRoutePairKey(d.inbound.depIcao, d.inbound.arrIcao));
  }

  const nextRoutes: RoutePair[] = [];
  let removedCount = 0;

  for (const r of routes) {
    const pairKey = makeRoutePairKey(r.hubIcao, r.destIcao);
    const isSeed = r.source === 'SEED' || (!r.source && !r.isCustom);
    const isProtected =
      !isSeed ||
      Boolean(r.isFavorite) ||
      pairLogSet.has(pairKey) ||
      activeRouteIds.has(r.id) ||
      activePairKeys.has(pairKey);

    if (isProtected) {
      nextRoutes.push(r);
    } else {
      removedCount += 1;
    }
  }

  return { nextRoutes, removedCount };
}

export function inferCatalogRegionFromAirport(meta: AirportMeta): Region {
  const tz = (meta.timezone || '').toLowerCase();
  const icao = (meta.icao || '').toUpperCase();
  const country = (meta.country || '').toUpperCase();

  if (['CN', 'HK', 'MO', 'TW'].includes(country) || /^(Z|VH|VM|RC)/.test(icao)) return '大中华';
  if (['JP', 'KR'].includes(country) || /^(RJ|RO|RK)/.test(icao)) return '日韩';
  if (
    ['SG', 'MY', 'TH', 'VN', 'PH', 'ID', 'KH', 'LA', 'MM', 'BN'].includes(country) ||
    /^(WS|WM|VT|VV|RP|WI|WA|VD|VL|VY)/.test(icao)
  ) {
    return '东南亚';
  }
  if (
    ['AE', 'QA', 'SA', 'OM', 'BH', 'KW', 'IL', 'JO'].includes(country) ||
    /^(OM|OT|OE|OO|OB|OK|LL|OJ)/.test(icao)
  ) {
    return '中东';
  }
  if (
    tz.startsWith('australia/') ||
    tz.startsWith('pacific/auckland') ||
    tz.startsWith('pacific/tahiti') ||
    /^(Y|NZ|NT|NF)/.test(icao)
  ) {
    return '大洋洲';
  }
  if (tz.startsWith('europe/') || /^[ELU]/.test(icao) || country === 'TR') return '欧洲';
  if (tz.startsWith('africa/') || /^[FHDG]/.test(icao) || country === 'MU') return '非洲';
  if (
    ['BR', 'AR', 'CL', 'CO', 'PE', 'EC', 'UY', 'PY', 'BO', 'VE', 'MX'].includes(country) ||
    /^S[A-Z]/.test(icao)
  ) {
    return '南美';
  }
  if (tz.startsWith('america/') || /^[KCMP]/.test(icao)) return '北美';
  return '自定义';
}

export function inferOccRegionFromAirport(meta: AirportMeta): OccRegion {
  const icao = (meta.icao || '').toUpperCase();
  const country = (meta.country || '').toUpperCase();
  const tz = (meta.timezone || '').toLowerCase();

  if (country === 'CN' || /^Z[A-Z]/.test(icao)) return '中国大陆';
  if (['JP', 'KR', 'TW', 'HK', 'MO'].includes(country) || /^(RJ|RO|RK|RC|VH|VM)/.test(icao)) {
    return '日韩港台';
  }
  if (
    ['SG', 'MY', 'TH', 'VN', 'PH', 'ID', 'KH', 'LA', 'MM', 'BN', 'MV'].includes(country) ||
    /^(WS|WM|VT|VV|RP|WI|WA|VD|VL|VY|VR)/.test(icao)
  ) {
    return '东南亚';
  }
  if (
    tz.startsWith('australia/') ||
    tz.startsWith('pacific/auckland') ||
    tz.startsWith('pacific/tahiti') ||
    /^(Y|NZ|NT|NF)/.test(icao)
  ) {
    return '大洋洲';
  }
  if (tz.startsWith('europe/') || /^[ELU]/.test(icao) || country === 'TR') return '欧洲';
  if (
    ['BR', 'AR', 'CL', 'CO', 'PE', 'EC', 'UY', 'PY', 'BO', 'VE', 'MX'].includes(country) ||
    /^(S[A-Z]|MM)/.test(icao)
  ) {
    return '拉美/南美';
  }
  if (tz.startsWith('america/') || /^[KCP]/.test(icao)) return '北美';
  return '中东/非洲';
}

function estimateMinutesFromNm(nm: number): number {
  return Math.max(45, Math.min(1020, Math.round((nm / 455) * 60 + 28)));
}

function formatRangeDisplay(eteMin: number): string {
  const low = Math.max(30, Math.floor((eteMin - 15) / 15) * 15);
  const high = Math.max(low + 30, Math.ceil((eteMin + 15) / 15) * 15);
  const f = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;
  return `${f(low)}–${f(high)}`;
}

/**
 * Auto-unlocks a landed leg into the pilot's Route Book if not yet present (P17).
 * Preserves existing routes without overwriting them.
 */
export function ensureRouteUnlockedOnLanding(
  routes: RoutePair[],
  logEntry: FlightLogEntry,
  task: DispatchTask | undefined,
  profile: PilotProfile,
  customAirports: Record<string, AirportMeta>
): RoutePair[] {
  const dep = logEntry.depIcao.trim().toUpperCase();
  const arr = logEntry.arrIcao.trim().toUpperCase();
  if (!dep || !arr || dep === arr) return routes;

  const targetKey = makeRoutePairKey(dep, arr);
  if (routes.some((r) => makeRoutePairKey(r.hubIcao, r.destIcao) === targetKey)) {
    return routes;
  }

  const home = (profile.homeBase || 'VHHH').toUpperCase();
  // Orient hub -> dest nicely when one side is homeBase
  const isReturningHome = arr === home && dep !== home;
  const hubIcao = isReturningHome ? arr : dep;
  const destIcao = isReturningHome ? dep : arr;

  const hubMeta = resolveAirportMeta(hubIcao, customAirports);
  const destMeta = resolveAirportMeta(destIcao, customAirports);
  const distNm = calculateGreatCircleNm(hubIcao, destIcao, customAirports) || 1200;
  const estMin = Math.max(45, logEntry.durationMinutes || estimateMinutesFromNm(distNm));

  const outNo = isReturningHome
    ? task?.outbound?.flightNo || logEntry.flightNo
    : logEntry.flightNo;
  const inNo = isReturningHome
    ? logEntry.flightNo
    : task?.inbound?.flightNo ||
      suggestSafeFlightPair(
        profile.callsignPrefix || 'CX',
        inferOccRegionFromAirport(destMeta),
        routes,
        { destIcao, seedKey: `unlock-${destIcao}` }
      ).inboundFlightNo;

  const unlocked: RoutePair = {
    id: `occ-unlock-${hubIcao.toLowerCase()}-${destIcao.toLowerCase()}-${Date.now()}`,
    airlineIcao: logEntry.airlineIcao || profile.airlineIcao || 'CPA',
    region: inferCatalogRegionFromAirport(destMeta),
    city: destMeta.city || logEntry.city || destIcao,
    hubIcao,
    hubIata: hubMeta.iata,
    destIcao,
    destIata: destMeta.iata,
    destTimezone: destMeta.timezone || 'UTC',
    outboundFlightNo: outNo,
    inboundFlightNo: inNo,
    distanceNm: distNm,
    distanceDisplay: `~${distNm} NM`,
    estFlightTimeDisplay: formatRangeDisplay(estMin),
    estMinutes: estMin,
    notes: '',
    destinationTier: getDestinationTier(destIcao),
    source: 'OCC',
    isCustom: true,
  };

  return [unlocked, ...routes];
}

// ============================================================================
// Dynamic 5,203-Airport Global Network Explorer Engine (Zero Cloud Bloat)
// ============================================================================

export type ExplorerSortMode = 'TIER_PRIORITY' | 'DISTANCE_ASC' | 'DISTANCE_DESC';

export interface NetworkExplorerFilters {
  originIcao: string;
  durationBucket: DurationBucket;
  timeMetric: TimeMetric;
  occRegion: 'ALL' | OccRegion;
  destinationTier: DestinationTierFilter;
  onlyUnsaved: boolean;
  searchQuery: string;
  sortBy: ExplorerSortMode;
  limit: number;
}

export interface ExploredRouteCandidate {
  id: string;
  originIcao: string;
  originIata: string;
  destIcao: string;
  destIata: string;
  city: string;
  country?: string;
  destTimezone: string;
  catalogRegion: Region;
  occRegion: OccRegion;
  destinationTier: DestinationTier;
  distanceNm: number;
  eteMinutes: number;
  blockMinutes: number;
  estFlightTimeDisplay: string;
  destLocalTime24: string;
  destOffsetLabel: string;
  outboundFlightNo: string;
  inboundFlightNo: string;
  flightTier: FlightNumberTier;
  isSaved: boolean;
  existingRouteId?: string;
  asRoutePair: RoutePair;
}

const TIER_SORT_WEIGHT: Record<DestinationTier, number> = {
  MEGA_HUB: 0,
  METRO: 1,
  HIDDEN_GEM: 2,
  REGIONAL_CITY: 3,
};

function haversineFastNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const rLat1 = lat1 * rad;
  const rLat2 = lat2 * rad;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(3440.065 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

/**
 * Pure client-side explorer across all 5,203 global airports.
 * Evaluates distance/duration/tier across the full database, then lazily allocates
 * conflict-free 4-tier flight numbers ONLY for the requested visible slice (`0..limit`).
 */
export function queryGlobalNetworkExplorer(
  filters: NetworkExplorerFilters,
  routes: RoutePair[],
  profile: PilotProfile,
  simNowDate: Date,
  customAirports: Record<string, AirportMeta>
): { totalMatches: number; items: ExploredRouteCandidate[] } {
  const originIcao = (filters.originIcao || profile.homeBase || 'VHHH').trim().toUpperCase();
  const originMeta = resolveAirportMeta(originIcao, customAirports);
  const origLat = originMeta.lat ?? 22.3089;
  const origLon = originMeta.lon ?? 113.9146;

  const savedByPair = new Map<string, RoutePair>();
  for (const r of routes) {
    savedByPair.set(makeRoutePairKey(r.hubIcao, r.destIcao), r);
  }

  const bucketDef =
    OCC_DURATION_BUCKETS.find((b) => b.id === filters.durationBucket) || OCC_DURATION_BUCKETS[0];
  const q = filters.searchQuery.trim().toUpperCase();

  interface LightHit {
    meta: AirportMeta;
    distanceNm: number;
    eteMinutes: number;
    blockMinutes: number;
    occRegion: OccRegion;
    destTier: DestinationTier;
    savedRoute?: RoutePair;
  }

  const allAirports = getAllGlobalAirportsList();
  const hits: LightHit[] = [];

  for (let i = 0; i < allAirports.length; i += 1) {
    const ap = allAirports[i];
    if (ap.icao === originIcao) continue;

    if (q) {
      const hitText =
        ap.icao.includes(q) ||
        ap.iata.toUpperCase().includes(q) ||
        ap.city.toUpperCase().includes(q) ||
        (ap.name && ap.name.toUpperCase().includes(q)) ||
        (ap.country && ap.country.toUpperCase().includes(q));
      if (!hitText) continue;
    }

    const savedRoute = savedByPair.get(makeRoutePairKey(originIcao, ap.icao));
    if (filters.onlyUnsaved && savedRoute) continue;

    const destTier = getDestinationTier(ap.icao, savedRoute?.destinationTier);
    if (filters.destinationTier !== 'ALL' && destTier !== filters.destinationTier) continue;

    const occRegion = inferOccRegionFromAirport(ap);
    if (filters.occRegion !== 'ALL' && occRegion !== filters.occRegion) continue;

    const distanceNm = haversineFastNm(origLat, origLon, ap.lat as number, ap.lon as number);
    if (distanceNm < 120 || distanceNm > 9200) continue;

    const eteMinutes = savedRoute?.estMinutes || estimateMinutesFromNm(distanceNm);
    const blockMinutes = eteMinutes + 30;
    const metricVal = filters.timeMetric === 'BLOCK' ? blockMinutes : eteMinutes;

    if (filters.durationBucket !== 'ALL') {
      if (metricVal < bucketDef.minMinutes || metricVal > bucketDef.maxMinutes) continue;
    }

    hits.push({
      meta: ap,
      distanceNm,
      eteMinutes,
      blockMinutes,
      occRegion,
      destTier,
      savedRoute,
    });
  }

  hits.sort((a, b) => {
    if (filters.sortBy === 'DISTANCE_ASC') {
      return a.distanceNm - b.distanceNm || a.meta.icao.localeCompare(b.meta.icao);
    }
    if (filters.sortBy === 'DISTANCE_DESC') {
      return b.distanceNm - a.distanceNm || a.meta.icao.localeCompare(b.meta.icao);
    }
    // TIER_PRIORITY: Mega hubs & Metros & Hidden gems first, then by distance
    const tw = TIER_SORT_WEIGHT[a.destTier] - TIER_SORT_WEIGHT[b.destTier];
    if (tw !== 0) return tw;
    const aHasIata = a.meta.iata && a.meta.iata.length === 3 ? 0 : 1;
    const bHasIata = b.meta.iata && b.meta.iata.length === 3 ? 0 : 1;
    if (aHasIata !== bHasIata) return aHasIata - bHasIata;
    return a.distanceNm - b.distanceNm;
  });

  const totalMatches = hits.length;
  const visible = hits.slice(0, Math.max(1, filters.limit));
  const prefix = (profile.callsignPrefix || 'CX').toUpperCase();
  const airlineIcao = (profile.airlineIcao || 'CPA').toUpperCase();
  const usedBatchNos = new Set<string>();

  const items: ExploredRouteCandidate[] = visible.map((hit) => {
    const destIcao = hit.meta.icao;
    const localParts = getAirportLocalParts(simNowDate, destIcao, customAirports);
    const catalogRegion = inferCatalogRegionFromAirport(hit.meta);

    let outboundFlightNo: string;
    let inboundFlightNo: string;
    let flightTier: FlightNumberTier;

    if (hit.savedRoute) {
      outboundFlightNo = hit.savedRoute.outboundFlightNo;
      inboundFlightNo = hit.savedRoute.inboundFlightNo;
      flightTier =
        hit.savedRoute.flightTier ||
        classifyFlightNumberTier({
          destIcao,
          region: hit.occRegion,
          distanceNm: hit.distanceNm,
          eteMinutes: hit.eteMinutes,
          source: 'CATALOG',
        });
    } else {
      flightTier = classifyFlightNumberTier({
        destIcao,
        region: hit.occRegion,
        distanceNm: hit.distanceNm,
        eteMinutes: hit.eteMinutes,
        source: 'TYPE_B',
      });
      const pair = suggestSafeFlightPair(prefix, hit.occRegion, routes, {
        tier: flightTier,
        destIcao,
        seedKey: `explore-${originIcao}-${destIcao}`,
        excludeNumbers: usedBatchNos,
      });
      outboundFlightNo = pair.outboundFlightNo;
      inboundFlightNo = pair.inboundFlightNo;
      usedBatchNos.add(outboundFlightNo.toUpperCase());
      usedBatchNos.add(inboundFlightNo.toUpperCase());
    }

    const estDisplay =
      hit.savedRoute?.estFlightTimeDisplay || formatRangeDisplay(hit.eteMinutes);

    const asRoutePair: RoutePair = hit.savedRoute || {
      id: `explore-${originIcao.toLowerCase()}-${destIcao.toLowerCase()}`,
      airlineIcao,
      region: catalogRegion,
      city: hit.meta.city || destIcao,
      hubIcao: originIcao,
      hubIata: originMeta.iata,
      destIcao,
      destIata: hit.meta.iata,
      destTimezone: hit.meta.timezone || 'UTC',
      outboundFlightNo,
      inboundFlightNo,
      distanceNm: hit.distanceNm,
      distanceDisplay: `~${hit.distanceNm} NM`,
      estFlightTimeDisplay: estDisplay,
      estMinutes: hit.eteMinutes,
      notes: hit.meta.name || '',
      flightTier,
      destinationTier: hit.destTier,
      source: 'EXPLORE',
      isCustom: true,
    };

    return {
      id: `exp-item-${originIcao}-${destIcao}`,
      originIcao,
      originIata: originMeta.iata,
      destIcao,
      destIata: hit.meta.iata,
      city: hit.meta.city || destIcao,
      country: hit.meta.country,
      destTimezone: hit.meta.timezone || 'UTC',
      catalogRegion,
      occRegion: hit.occRegion,
      destinationTier: hit.destTier,
      distanceNm: hit.distanceNm,
      eteMinutes: hit.eteMinutes,
      blockMinutes: hit.blockMinutes,
      estFlightTimeDisplay: estDisplay,
      destLocalTime24: `${localParts.dateStr} ${localParts.timeShort} LT`,
      destOffsetLabel: localParts.offsetLabel,
      outboundFlightNo,
      inboundFlightNo,
      flightTier,
      isSaved: Boolean(hit.savedRoute),
      existingRouteId: hit.savedRoute?.id,
      asRoutePair,
    };
  });

  return { totalMatches, items };
}
