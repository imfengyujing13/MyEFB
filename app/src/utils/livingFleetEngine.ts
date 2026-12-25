import { AIRLINE_PRESETS } from '../data/airlinePresets';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DispatchTask,
  FlightLogEntry,
  PilotProfile,
  RoutePair,
} from '../types/efb';
import {
  AircraftLivingOpsProfile,
  getAircraftLivingOpsProfile,
} from './aircraftSpecs';
import {
  checkFlightNumberConflicts,
  classifyFlightNumberTier,
  extractFlightNumericPart,
  normalizeFlightNumber,
  suggestSafeFlightPair,
} from './flightNumberGuard';
import {
  buildFlightCorridorPolyline,
  samplePolylinePosition,
} from './airspaceCorridors';
import {
  AircraftUpcomingFlight,
  AirlineTimetableSnapshot,
  buildAirlineTimetable,
  getOccupiedAircraftRegForTask,
  getOperatingDayKey,
  makeTimetableSlotId,
} from './scheduleTimetableEngine';
import { calculateGreatCircleNm, resolveAirportMeta } from './timeUtils';

export type { AircraftUpcomingFlight, AirlineTimetableSnapshot };

export type AircraftLiveState =
  | 'USER_ACTIVE'
  | 'AI_IN_FLIGHT'
  | 'AI_TURNAROUND'
  | 'IDLE_READY';

export interface ActiveAiFlight {
  flightNumber: string;
  originIcao: string;
  destIcao: string;
  originCity: string;
  destCity: string;
  atdUtc: string;
  etaUtc: string;
  durationMin: number;
  progress: number; // [0..1]
  cruiseFl: string;
  crewLabel: string;
  position: [number, number]; // [lon, lat]
  bearingDeg: number; // [0..360)
  distanceNm: number;
  corridorLabelZh?: string;
  corridorLabelEn?: string;
  viaIcao?: string;
}

export interface AiTurnaroundInfo {
  airportIcao: string;
  airportCity: string;
  prevFlightNumber: string;
  prevOriginIcao: string;
  arrivedAtUtc: string;
  readyAtUtc: string;
  nextFlightNumber?: string;
  nextDestIcao?: string;
  nextDestCity?: string;
  crewLabel: string;
}

export interface AircraftHandoverLeg {
  id: string;
  by: 'USER' | 'AI';
  crewLabel: string;
  crewRole?: CrewRole;
  flightNumber: string;
  originIcao: string;
  destIcao: string;
  atdUtc: string;
  ataUtc: string;
  durationMin: number;
  isLive?: boolean;
}

export interface AirframeLifetimeMetrics {
  estimatedTotalMinutes: number;
  estimatedTotalCycles: number;
  estimatedAgeYears: number;
  userPicMinutes: number;
  userPicCycles: number;
  aiRecentMinutes: number;
}

export interface AircraftLiveSnapshot {
  registration: string;
  aircraftType: string;
  airlineIcao: string;
  liveState: AircraftLiveState;
  readyReason?: 'STANDBY' | 'MAINT'; // Sub-badge inside IDLE_READY (keeps strict 4-state mutual exclusion)
  currentAirportIcao: string;
  activeUserTaskId?: string;
  activeUserFlightNo?: string;
  activeUserDepIcao?: string;
  activeUserArrIcao?: string;
  activeUserIsAirborne?: boolean;
  activeUserEtdUtc?: string;
  activeUserEtaUtc?: string;
  activeUserProgress?: number; // [0..1]
  activeUserCrewRole?: CrewRole;
  activeAiFlight?: ActiveAiFlight;
  turnaroundInfo?: AiTurnaroundInfo;
  lastHandover: AircraftHandoverLeg | null;
  airframeLifetime: AirframeLifetimeMetrics;
  recentTimeline: AircraftHandoverLeg[]; // 6-8 legs sorted desc by atdUtc
  upcomingFlights: AircraftUpcomingFlight[]; // Next 24-48h scheduled flights (2-4 legs)
}

export interface LivingFleetOverview {
  simNowMs: number;
  byRegistration: Record<string, AircraftLiveSnapshot>;
  counts: Record<AircraftLiveState, number>;
  maintenanceCount: number;
  aiAirborneList: AircraftLiveSnapshot[];
  timetable: AirlineTimetableSnapshot;
}

// ============================================================================
// Deterministic PRNG (FNV-1a 32-bit + Mulberry32)
// ============================================================================

function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// International Generic Multi-Airline AI Crew Roster (Zero Personalized Hardcoding)
// ============================================================================

const CREW_POOLS_BY_STYLE: Record<'ASIA_INTL' | 'JAPAN' | 'EUROPE' | 'GULF' | 'OCEANIA', string[]> = {
  ASIA_INTL: [
    'Capt. K. Wong / FO A. Chen',
    'Capt. M. Lam / FO S. Patel',
    'Capt. D. Reid / FO T. Lau',
    'Capt. R. Ng / FO J. Lim',
    'Capt. E. Cheung / FO H. Tan',
    'Capt. P. Ho / FO L. Santos',
    'Capt. C. Yeung / FO N. Park',
    'Capt. G. Turner / FO V. Mak',
    'Capt. S. Leung / FO B. Reyes',
    'Capt. J. Fraser / FO K. Chow',
    'Capt. W. Kwok / FO M. Kumar',
    'Capt. T. Bennett / FO Y. Lin',
  ],
  JAPAN: [
    'Capt. H. Sato / FO Y. Tanaka',
    'Capt. K. Takahashi / FO R. Suzuki',
    'Capt. M. Watanabe / FO T. Ito',
    'Capt. S. Nakamura / FO A. Kobayashi',
    'Capt. D. Yamamoto / FO K. Kato',
    'Capt. N. Yoshida / FO E. Yamada',
  ],
  EUROPE: [
    'Capt. M. Weber / FO L. Meyer',
    'Capt. A. Fischer / FO C. Davies',
    'Capt. J. Clarke / FO S. Rossi',
    'Capt. P. Lindqvist / FO T. Novak',
    'Capt. H. Becker / FO E. Laurent',
    'Capt. R. Wright / FO D. Kovacs',
  ],
  GULF: [
    'Capt. O. Al-Mansoor / FO R. Nair',
    'Capt. K. Haddad / FO M. Silva',
    'Capt. T. Al-Harbi / FO J. Evans',
    'Capt. A. Darwish / FO S. Farooq',
    'Capt. N. Rahman / FO D. Morales',
    'Capt. F. Al-Suwaidi / FO P. Costa',
  ],
  OCEANIA: [
    'Capt. L. Mitchell / FO B. Kelly',
    'Capt. S. Taylor / FO H. Wilson',
    'Capt. C. Campbell / FO J. Edwards',
    'Capt. M. Henderson / FO R. Murray',
    'Capt. D. Clarke / FO A. Walsh',
    'Capt. G. Reid / FO N. Hughes',
  ],
};

function pickAiCrewLabel(airlineIcao: string, seedKey: string): string {
  const code = (airlineIcao || 'CPA').toUpperCase();
  let style: keyof typeof CREW_POOLS_BY_STYLE = 'ASIA_INTL';
  if (code === 'ANA' || code === 'JAL') style = 'JAPAN';
  else if (code === 'DLH' || code === 'BAW' || code === 'AFR' || code === 'KLM') style = 'EUROPE';
  else if (code === 'UAE' || code === 'QTR' || code === 'ETD') style = 'GULF';
  else if (code === 'QFA' || code === 'ANZ') style = 'OCEANIA';
  const pool = CREW_POOLS_BY_STYLE[style];
  const idx = fnv1a32(`${code}::crew::${seedKey}`) % pool.length;
  return pool[idx];
}

// ============================================================================
// Aircraft-Type Differentiated Operational Tempo & Route Pools
// ============================================================================

type TypeOpsProfile = AircraftLivingOpsProfile;

function getTypeOpsProfile(typeCode: string): TypeOpsProfile {
  return getAircraftLivingOpsProfile(typeCode);
}

interface FallbackDestSpec {
  icao: string;
  city: string;
  region: string;
  isCargoHub?: boolean;
}

const FALLBACK_DESTINATIONS: FallbackDestSpec[] = [
  // Short / Medium Regional Asia-Pacific
  { icao: 'RCTP', city: 'Taipei', region: '日韩港台' },
  { icao: 'ZSPD', city: 'Shanghai Pudong', region: '中国大陆', isCargoHub: true },
  { icao: 'ZBAA', city: 'Beijing Capital', region: '中国大陆' },
  { icao: 'ZUUU', city: 'Chengdu', region: '中国大陆' },
  { icao: 'ZSAM', city: 'Xiamen', region: '中国大陆' },
  { icao: 'RPLL', city: 'Manila', region: '东南亚' },
  { icao: 'VTBS', city: 'Bangkok', region: '东南亚' },
  { icao: 'WSSS', city: 'Singapore', region: '东南亚', isCargoHub: true },
  { icao: 'WMKK', city: 'Kuala Lumpur', region: '东南亚' },
  { icao: 'WADD', city: 'Bali', region: '东南亚' },
  { icao: 'VVTS', city: 'Ho Chi Minh', region: '东南亚' },
  { icao: 'RJAA', city: 'Tokyo Narita', region: '日韩港台', isCargoHub: true },
  { icao: 'RJBB', city: 'Osaka Kansai', region: '日韩港台' },
  { icao: 'RJFF', city: 'Fukuoka', region: '日韩港台' },
  { icao: 'ROAH', city: 'Okinawa', region: '日韩港台' },
  { icao: 'RKSI', city: 'Seoul Incheon', region: '日韩港台', isCargoHub: true },
  // Medium / Long-Haul Global & Freighter Hubs
  { icao: 'OMDB', city: 'Dubai', region: '中东/非洲', isCargoHub: true },
  { icao: 'OTHH', city: 'Doha', region: '中东/非洲' },
  { icao: 'YPPH', city: 'Perth', region: '大洋洲' },
  { icao: 'YSSY', city: 'Sydney', region: '大洋洲', isCargoHub: true },
  { icao: 'YMML', city: 'Melbourne', region: '大洋洲' },
  { icao: 'NZAA', city: 'Auckland', region: '大洋洲' },
  { icao: 'EDDF', city: 'Frankfurt', region: '欧洲', isCargoHub: true },
  { icao: 'EGLL', city: 'London Heathrow', region: '欧洲', isCargoHub: true },
  { icao: 'LFPG', city: 'Paris CDG', region: '欧洲' },
  { icao: 'EHAM', city: 'Amsterdam', region: '欧洲', isCargoHub: true },
  { icao: 'LOWW', city: 'Vienna', region: '欧洲' },
  { icao: 'ESSA', city: 'Stockholm', region: '欧洲' },
  { icao: 'LTFM', city: 'Istanbul', region: '欧洲' },
  { icao: 'PANC', city: 'Anchorage', region: '北美', isCargoHub: true },
  { icao: 'PHNL', city: 'Honolulu', region: '北美' },
  { icao: 'CYVR', city: 'Vancouver', region: '北美' },
  { icao: 'KSEA', city: 'Seattle', region: '北美' },
  { icao: 'KLAX', city: 'Los Angeles', region: '北美', isCargoHub: true },
  { icao: 'KJFK', city: 'New York JFK', region: '北美', isCargoHub: true },
  { icao: 'KIAH', city: 'Houston', region: '北美', isCargoHub: true },
  { icao: 'KMIA', city: 'Miami', region: '北美', isCargoHub: true },
];

interface ResolvedAiRoute {
  destIcao: string;
  destCity: string;
  region: string;
  distanceNm: number;
  eteMinutes: number;
  outboundFlightNo: string;
  inboundFlightNo: string;
}

function estimateMinutesFromNm(nm: number): number {
  return Math.max(65, Math.min(960, Math.round((nm / 455) * 60 + 28)));
}

function getAirlineIdentity(
  ac: Aircraft,
  profile: PilotProfile
): { airlineIcao: string; callsignPrefix: string; homeBase: string } {
  const acAirline = (ac.airlineIcao || profile.airlineIcao || 'CPA').toUpperCase();
  if (acAirline === (profile.airlineIcao || 'CPA').toUpperCase()) {
    return {
      airlineIcao: acAirline,
      callsignPrefix: (profile.callsignPrefix || 'CX').toUpperCase(),
      homeBase: (profile.homeBase || 'VHHH').toUpperCase(),
    };
  }
  const preset = AIRLINE_PRESETS.find((p) => p.airlineIcao.toUpperCase() === acAirline);
  if (preset) {
    return {
      airlineIcao: acAirline,
      callsignPrefix: preset.callsignPrefix.toUpperCase(),
      homeBase: preset.homeBase.toUpperCase(),
    };
  }
  return {
    airlineIcao: acAirline,
    callsignPrefix: acAirline.slice(0, 2),
    homeBase: (profile.homeBase || 'VHHH').toUpperCase(),
  };
}

function isFlightNoSafeForDest(
  flightNo: string,
  expectedParity: 'ODD' | 'EVEN',
  destIcao: string
): boolean {
  const norm = normalizeFlightNumber(flightNo);
  const num = extractFlightNumericPart(norm);
  if (num === null) return false;
  if (expectedParity === 'ODD' && num % 2 !== 1) return false;
  if (expectedParity === 'EVEN' && num % 2 !== 0) return false;
  const conflicts = checkFlightNumberConflicts(norm, [], undefined, destIcao);
  return !conflicts.some((c) => c.severity === 'conflict');
}

function buildSafePairForAi(
  callsignPrefix: string,
  region: string,
  destIcao: string,
  distanceNm: number,
  eteMinutes: number,
  isFreighter: boolean,
  aircraftType: string,
  seedKey: string
): { outboundFlightNo: string; inboundFlightNo: string } {
  const tier = isFreighter
    ? 'TIER4_CARGO'
    : classifyFlightNumberTier({
        destIcao,
        region,
        distanceNm,
        eteMinutes,
        source: 'TYPE_B',
        isCargo: false,
        aircraftType,
      });

  const pair = suggestSafeFlightPair(callsignPrefix, region, [], {
    tier,
    isCargo: isFreighter,
    seedKey,
    destIcao,
  });

  // Extra safety verification
  if (
    isFlightNoSafeForDest(pair.outboundFlightNo, 'ODD', destIcao) &&
    isFlightNoSafeForDest(pair.inboundFlightNo, 'EVEN', destIcao)
  ) {
    return pair;
  }

  return suggestSafeFlightPair(callsignPrefix, region, [], {
    tier: isFreighter ? 'TIER4_CARGO' : 'TIER2_EXTRA',
    isCargo: isFreighter,
    seedKey: `${seedKey}-safe`,
    destIcao,
  });
}

function buildCandidateRoutesForAircraft(
  ac: Aircraft,
  ops: TypeOpsProfile,
  homeBase: string,
  airlineIcao: string,
  callsignPrefix: string,
  routes: RoutePair[],
  customAirports: Record<string, AirportMeta>
): ResolvedAiRoute[] {
  const result: ResolvedAiRoute[] = [];
  const seenDest = new Set<string>([homeBase]);

  // 1. For passenger aircraft, prioritize same-airline user catalog routes within realistic range
  if (!ops.isFreighter) {
    for (const r of routes) {
      if ((r.airlineIcao || 'CPA').toUpperCase() !== airlineIcao) continue;
      if (r.hubIcao.toUpperCase() !== homeBase) continue;
      const dest = r.destIcao.toUpperCase();
      if (seenDest.has(dest)) continue;
      const dist =
        r.distanceNm || calculateGreatCircleNm(homeBase, dest, customAirports) || 0;
      if (dist < ops.minNm || dist > ops.maxNm) continue;
      const ete = r.estMinutes || estimateMinutesFromNm(dist);
      // Guarantee round-trip + turnarounds fit inside cycleSlotHours
      if (ete * 2 + ops.outTurnMax + ops.baseTurnMin > ops.cycleSlotHours * 60 - 30) {
        continue;
      }
      const outOk = isFlightNoSafeForDest(r.outboundFlightNo, 'ODD', dest);
      const inOk = isFlightNoSafeForDest(r.inboundFlightNo, 'EVEN', dest);
      const pair =
        outOk && inOk
          ? { outboundFlightNo: r.outboundFlightNo, inboundFlightNo: r.inboundFlightNo }
          : buildSafePairForAi(
              callsignPrefix,
              r.region,
              dest,
              dist,
              ete,
              false,
              ac.type,
              `${airlineIcao}-${dest}`
            );

      seenDest.add(dest);
      result.push({
        destIcao: dest,
        destCity: r.city || resolveAirportMeta(dest, customAirports).city || dest,
        region: r.region,
        distanceNm: dist,
        eteMinutes: ete,
        outboundFlightNo: pair.outboundFlightNo,
        inboundFlightNo: pair.inboundFlightNo,
      });
    }
  }

  // 2. Supplement with global fallback pool (or primary cargo hubs for freighters)
  const fallbackPool = ops.isFreighter
    ? FALLBACK_DESTINATIONS.filter((d) => d.isCargoHub)
    : FALLBACK_DESTINATIONS;

  if (ops.isFreighter || result.length < 6) {
    for (const spec of fallbackPool) {
      if (seenDest.has(spec.icao)) continue;
      const dist = calculateGreatCircleNm(homeBase, spec.icao, customAirports);
      if (!dist || dist < ops.minNm || dist > ops.maxNm) continue;
      const ete = estimateMinutesFromNm(dist);
      if (ete * 2 + ops.outTurnMax + ops.baseTurnMin > ops.cycleSlotHours * 60 - 30) {
        continue;
      }
      const pair = buildSafePairForAi(
        callsignPrefix,
        spec.region,
        spec.icao,
        dist,
        ete,
        ops.isFreighter,
        ac.type,
        `${airlineIcao}-${ac.type}-${spec.icao}`
      );
      seenDest.add(spec.icao);
      result.push({
        destIcao: spec.icao,
        destCity: spec.city,
        region: spec.region,
        distanceNm: dist,
        eteMinutes: ete,
        outboundFlightNo: pair.outboundFlightNo,
        inboundFlightNo: pair.inboundFlightNo,
      });
    }
  }

  // 3. Final safety fallback if an unusual custom homeBase had few range matches
  if (result.length === 0) {
    for (const spec of FALLBACK_DESTINATIONS) {
      if (seenDest.has(spec.icao)) continue;
      const dist = calculateGreatCircleNm(homeBase, spec.icao, customAirports) || 1200;
      const ete = Math.min(Math.floor((ops.cycleSlotHours * 60 - 360) / 2), estimateMinutesFromNm(dist));
      if (ete < 60) continue;
      const pair = buildSafePairForAi(
        callsignPrefix,
        spec.region,
        spec.icao,
        dist,
        ete,
        ops.isFreighter,
        ac.type,
        `${airlineIcao}-fb-${spec.icao}`
      );
      seenDest.add(spec.icao);
      result.push({
        destIcao: spec.icao,
        destCity: spec.city,
        region: spec.region,
        distanceNm: dist,
        eteMinutes: ete,
        outboundFlightNo: pair.outboundFlightNo,
        inboundFlightNo: pair.inboundFlightNo,
      });
      if (result.length >= 4) break;
    }
  }

  return result;
}

// ============================================================================
// Spherical Position & True Bearing Helpers (Finite, Antimeridian-Safe)
// ============================================================================

function interpolateFlightPosition(
  originIcao: string,
  destIcao: string,
  progress: number,
  customAirports: Record<string, AirportMeta>,
  avoidRussianAirspace = true
): {
  position: [number, number];
  bearingDeg: number;
  distanceNm: number;
  corridorLabelZh?: string;
  corridorLabelEn?: string;
} {
  const corridor = buildFlightCorridorPolyline(originIcao, destIcao, {
    avoidRussianAirspace,
    customAirports,
    steps: 48,
  });
  const sampled = samplePolylinePosition(corridor.waypoints, progress);
  const safeLon = Number.isFinite(sampled.position[0]) ? sampled.position[0] : 113.9146;
  const safeLat = Number.isFinite(sampled.position[1]) ? sampled.position[1] : 22.3089;
  const distNm =
    corridor.distanceNm || calculateGreatCircleNm(originIcao, destIcao, customAirports) || 1200;

  return {
    position: [safeLon, safeLat],
    bearingDeg: Number.isFinite(sampled.bearingDeg) ? sampled.bearingDeg : 90,
    distanceNm: distNm,
    corridorLabelZh: corridor.isBypass ? corridor.corridorLabelZh : undefined,
    corridorLabelEn: corridor.isBypass ? corridor.corridorLabelEn : undefined,
  };
}

// ============================================================================
// Deterministic Cycle Generation & Timeline Simulation
// ============================================================================

interface GeneratedAiCycle {
  cycleIndex: number;
  outLeg: AircraftHandoverLeg & {
    atdMs: number;
    ataMs: number;
    cruiseFl: string;
    destCity: string;
    originCity: string;
    distanceNm: number;
  };
  inLeg: AircraftHandoverLeg & {
    atdMs: number;
    ataMs: number;
    cruiseFl: string;
    destCity: string;
    originCity: string;
    distanceNm: number;
  };
  outTurnEndMs: number;
  baseTurnEndMs: number;
}

const LIVING_EPOCH_MS = Date.UTC(2024, 0, 1, 0, 0, 0);
const USER_COOLDOWN_MS = 150 * 60_000; // 2.5 hours post-landing turnaround/cleaning
const OVERLAP_GUARD_MS = 30 * 60_000; // 30-min safety buffer around user Logbook intervals

function buildDeterministicCycle(
  ac: Aircraft,
  ops: TypeOpsProfile,
  homeBase: string,
  homeCity: string,
  airlineIcao: string,
  candidateRoutes: ResolvedAiRoute[],
  cycleIndex: number,
  cycleStartMs: number
): GeneratedAiCycle {
  const rand = mulberry32(fnv1a32(`${ac.registration}::cycle::${cycleIndex}`));
  const routeIdx = Math.floor(rand() * candidateRoutes.length) % candidateRoutes.length;
  const route = candidateRoutes[routeIdx];

  // Small realistic block-time variance (-10..+15 min)
  const outVarMin = Math.round((rand() - 0.4) * 24);
  const inVarMin = Math.round((rand() - 0.4) * 24);
  const outDurMin = Math.max(55, route.eteMinutes + outVarMin);
  const inDurMin = Math.max(55, route.eteMinutes + inVarMin);
  const outTurnMin = Math.round(
    ops.outTurnMin + rand() * (ops.outTurnMax - ops.outTurnMin)
  );
  const baseTurnMin = Math.round(
    ops.baseTurnMin + rand() * (ops.baseTurnMax - ops.baseTurnMin)
  );

  // Small departure jitter inside the slot so fleet departures look natural
  const slotMs = ops.cycleSlotHours * 3600_000;
  const totalActiveMs = (outDurMin + outTurnMin + inDurMin + baseTurnMin) * 60_000;
  const maxJitterMs = Math.max(0, Math.min(90 * 60_000, slotMs - totalActiveMs - 15 * 60_000));
  const jitterMs = Math.floor(rand() * (maxJitterMs + 1));

  const outAtdMs = cycleStartMs + jitterMs;
  const outAtaMs = outAtdMs + outDurMin * 60_000;
  const outTurnEndMs = outAtaMs + outTurnMin * 60_000;
  const inAtdMs = outTurnEndMs;
  const inAtaMs = inAtdMs + inDurMin * 60_000;
  const baseTurnEndMs = inAtaMs + baseTurnMin * 60_000;

  const flOut = ops.cruiseFls[Math.floor(rand() * ops.cruiseFls.length) % ops.cruiseFls.length];
  const flIn = ops.cruiseFls[Math.floor(rand() * ops.cruiseFls.length) % ops.cruiseFls.length];
  const outCrew = pickAiCrewLabel(airlineIcao, `${ac.registration}-${cycleIndex}-out`);
  const inCrew =
    outDurMin >= 360
      ? pickAiCrewLabel(airlineIcao, `${ac.registration}-${cycleIndex}-in`)
      : outCrew;

  return {
    cycleIndex,
    outLeg: {
      id: `ai-${ac.registration}-${cycleIndex}-out`,
      by: 'AI',
      crewLabel: outCrew,
      flightNumber: route.outboundFlightNo,
      originIcao: homeBase,
      destIcao: route.destIcao,
      originCity: homeCity,
      destCity: route.destCity,
      atdUtc: new Date(outAtdMs).toISOString(),
      ataUtc: new Date(outAtaMs).toISOString(),
      atdMs: outAtdMs,
      ataMs: outAtaMs,
      durationMin: outDurMin,
      cruiseFl: flOut,
      distanceNm: route.distanceNm,
    },
    inLeg: {
      id: `ai-${ac.registration}-${cycleIndex}-in`,
      by: 'AI',
      crewLabel: inCrew,
      flightNumber: route.inboundFlightNo,
      originIcao: route.destIcao,
      destIcao: homeBase,
      originCity: route.destCity,
      destCity: homeCity,
      atdUtc: new Date(inAtdMs).toISOString(),
      ataUtc: new Date(inAtaMs).toISOString(),
      atdMs: inAtdMs,
      ataMs: inAtaMs,
      durationMin: inDurMin,
      cruiseFl: flIn,
      distanceNm: route.distanceNm,
    },
    outTurnEndMs,
    baseTurnEndMs,
  };
}

interface InternalTimedLeg extends AircraftHandoverLeg {
  atdMs: number;
  ataMs: number;
  cruiseFl: string;
  originCity: string;
  destCity: string;
  distanceNm: number;
}

function overlapsAnyInterval(
  startMs: number,
  endMs: number,
  forbidden: Array<{ start: number; end: number }>
): boolean {
  for (const iv of forbidden) {
    if (startMs < iv.end && endMs > iv.start) {
      return true;
    }
  }
  return false;
}

function computeAirframeLifetimeMetrics(
  ac: Aircraft,
  ops: TypeOpsProfile,
  userLogs: FlightLogEntry[],
  aiRecentMinutes: number,
  simNowMs: number
): AirframeLifetimeMetrics {
  let userPicMinutes = 0;
  let userPicCycles = 0;
  for (const log of userLogs) {
    if ((log.crewRole || 'PIC') === 'PIC') {
      userPicMinutes += Math.max(0, Math.round(log.durationMinutes || 0));
      userPicCycles += 1;
    }
  }

  const rand = mulberry32(fnv1a32(`${ac.registration}::lifetime`));
  const baseAge = ops.ageMinYears + rand() * (ops.ageMaxYears - ops.ageMinYears);
  // Subtle time progression since 2024 epoch
  const yearsSinceEpoch = Math.max(0, (simNowMs - LIVING_EPOCH_MS) / (365.25 * 86_400_000));
  const estimatedAgeYears = Math.round((baseAge + yearsSinceEpoch * 0.25) * 10) / 10;

  const utilFactor = 0.88 + rand() * 0.24;
  const baselineMinutes = Math.round(estimatedAgeYears * ops.annualHours * 60 * utilFactor);
  const baselineCycles = Math.round(estimatedAgeYears * ops.annualCycles * utilFactor);

  return {
    estimatedTotalMinutes: baselineMinutes + userPicMinutes,
    estimatedTotalCycles: baselineCycles + userPicCycles,
    estimatedAgeYears,
    userPicMinutes,
    userPicCycles,
    aiRecentMinutes,
  };
}

// ============================================================================
// Public Main Entrypoint: computeLivingFleetSnapshot
// ============================================================================

export function computeLivingFleetSnapshot(
  fleet: Aircraft[],
  tasks: DispatchTask[],
  logs: FlightLogEntry[],
  routes: RoutePair[],
  profile: PilotProfile,
  simNowMs: number,
  customAirports: Record<string, AirportMeta> = {}
): LivingFleetOverview {
  const byRegistration: Record<string, AircraftLiveSnapshot> = {};
  const counts: Record<AircraftLiveState, number> = {
    USER_ACTIVE: 0,
    AI_IN_FLIGHT: 0,
    AI_TURNAROUND: 0,
    IDLE_READY: 0,
  };
  const aiAirborneList: AircraftLiveSnapshot[] = [];
  let maintenanceCount = 0;

  // Build / fetch cached Timetable-First Hosting snapshot for primary airline
  const timetable = buildAirlineTimetable(
    fleet,
    tasks,
    logs,
    routes,
    profile,
    simNowMs,
    customAirports
  );

  const avoidRussianAirspace = profile.avoidRussianAirspace !== false;

  // Single-Leg Active Tail Lock (P19.1 / DEC-019):
  // Shared with scheduleTimetableEngine -> strictly AT MOST 1 USER_ACTIVE tail per active task!
  const activeTaskByReg = new Map<string, DispatchTask>();
  for (const task of tasks) {
    const occupiedReg = getOccupiedAircraftRegForTask(task, simNowMs);
    if (occupiedReg && !activeTaskByReg.has(occupiedReg)) {
      activeTaskByReg.set(occupiedReg, task);
    }
  }

  // Pre-index user Logbook entries by registration
  const logsByReg = new Map<string, FlightLogEntry[]>();
  for (const log of logs) {
    const regKey = (log.aircraftReg || '').toUpperCase();
    if (!regKey) continue;
    const arr = logsByReg.get(regKey);
    if (arr) arr.push(log);
    else logsByReg.set(regKey, [log]);
  }

  // Global per-operating-day flight exclusivity set shared with fallback/standby jets
  const globalOccupiedFlightDays = new Set<string>(timetable.occupiedFlightDayKeys);
  const isFlightDayOccupied = (etdMs: number, flightNumber: string): boolean => {
    const key = `${getOperatingDayKey(etdMs, timetable.hubOffsetMs)}::${normalizeFlightNumber(
      flightNumber
    )}`;
    return globalOccupiedFlightDays.has(key);
  };
  const reserveFlightDay = (etdMs: number, flightNumber: string) => {
    const key = `${getOperatingDayKey(etdMs, timetable.hubOffsetMs)}::${normalizeFlightNumber(
      flightNumber
    )}`;
    globalOccupiedFlightDays.add(key);
  };

  // Cache candidate route pools per (airlineIcao, homeBase, typeBucket)
  const routePoolCache = new Map<string, ResolvedAiRoute[]>();
  const getRoutePool = (
    ac: Aircraft,
    ops: TypeOpsProfile,
    homeBase: string,
    airlineIcao: string,
    callsignPrefix: string
  ): ResolvedAiRoute[] => {
    const cacheKey = `${airlineIcao}|${homeBase}|${ac.type.toUpperCase()}`;
    const cached = routePoolCache.get(cacheKey);
    if (cached) return cached;
    const built = buildCandidateRoutesForAircraft(
      ac,
      ops,
      homeBase,
      airlineIcao,
      callsignPrefix,
      routes,
      customAirports
    );
    routePoolCache.set(cacheKey, built);
    return built;
  };

  for (const ac of fleet) {
    const regUpper = ac.registration.toUpperCase();
    const { airlineIcao, callsignPrefix, homeBase } = getAirlineIdentity(ac, profile);
    const homeCity = resolveAirportMeta(homeBase, customAirports).city || homeBase;
    const ops = getTypeOpsProfile(ac.type);
    const candidateRoutes = getRoutePool(ac, ops, homeBase, airlineIcao, callsignPrefix);

    const allUserLogs = logsByReg.get(regUpper) || [];
    // Forbidden intervals for ALL user logs of this registration (prevents any timeline overlap)
    const forbiddenIntervals: Array<{ start: number; end: number }> = [];
    const pastUserLogs: Array<{
      log: FlightLogEntry;
      atdMs: number;
      ataMs: number;
    }> = [];

    for (const log of allUserLogs) {
      const ataMs = new Date(log.ataUtc || log.atdUtc).getTime();
      const atdMs = new Date(log.atdUtc || log.ataUtc).getTime();
      if (!Number.isFinite(atdMs) || !Number.isFinite(ataMs)) continue;
      const s = Math.min(atdMs, ataMs);
      const e = Math.max(atdMs, ataMs);
      forbiddenIntervals.push({ start: s - OVERLAP_GUARD_MS, end: e + OVERLAP_GUARD_MS });
      if (e <= simNowMs) {
        pastUserLogs.push({ log, atdMs: s, ataMs: e });
      }
    }
    pastUserLogs.sort((a, b) => a.ataMs - b.ataMs);
    const latestUserLog =
      pastUserLogs.length > 0 ? pastUserLogs[pastUserLogs.length - 1] : null;

    // 1. Collect deterministic historical epoch AI legs before simNowMs (and before post-log chain)
    const slotMs = ops.cycleSlotHours * 3600_000;
    const phaseRand = mulberry32(fnv1a32(`${ac.registration}::phase`));
    const phaseMs = Math.floor(phaseRand() * slotMs);

    const generateEpochCyclesAround = (anchorMs: number, countBack: number, countForward: number) => {
      const kAnchor = Math.floor((anchorMs - LIVING_EPOCH_MS - phaseMs) / slotMs);
      const list: GeneratedAiCycle[] = [];
      for (let k = kAnchor - countBack; k <= kAnchor + countForward; k += 1) {
        const cycleStart = LIVING_EPOCH_MS + phaseMs + k * slotMs;
        list.push(
          buildDeterministicCycle(
            ac,
            ops,
            homeBase,
            homeCity,
            airlineIcao,
            candidateRoutes,
            k,
            cycleStart
          )
        );
      }
      return list;
    };

    // 2. Determine liveState, readyReason, currentAirportIcao, activeAiFlight, turnaroundInfo & post-user AI legs
    let liveState: AircraftLiveState = 'IDLE_READY';
    let readyReason: 'STANDBY' | 'MAINT' | undefined;
    let currentAirportIcao = (ac.currentLocation || homeBase).toUpperCase();
    let activeAiFlight: ActiveAiFlight | undefined;
    let turnaroundInfo: AiTurnaroundInfo | undefined;
    const collectedAiLegs: InternalTimedLeg[] = [];

    const isPrimaryAirline = airlineIcao === timetable.airlineIcao;
    const isMaint = isPrimaryAirline && timetable.maintenanceRegs.has(regUpper);
    const ttSlots = isPrimaryAirline ? timetable.slotsByReg[regUpper] || [] : [];
    let upcomingFlights: AircraftUpcomingFlight[] = isPrimaryAirline
      ? timetable.upcomingByReg[regUpper] || []
      : [];

    const activeUserTask = activeTaskByReg.get(regUpper);
    let activeUserFlightNo: string | undefined;
    let activeUserDepIcao: string | undefined;
    let activeUserArrIcao: string | undefined;
    let activeUserIsAirborne: boolean | undefined;
    let activeUserEtdUtc: string | undefined;
    let activeUserEtaUtc: string | undefined;
    let activeUserProgress: number | undefined;
    let activeUserCrewRole: CrewRole | undefined;

    if (activeUserTask) {
      liveState = 'USER_ACTIVE';
      if (activeUserTask.missionPattern === 'MULTI_LEG' && activeUserTask.legs?.length) {
        const idx = Math.max(
          0,
          Math.min(activeUserTask.legs.length - 1, activeUserTask.currentLegIndex ?? 0)
        );
        const curLeg = activeUserTask.legs[idx];
        activeUserFlightNo = curLeg.flightNumber;
        activeUserDepIcao = curLeg.originIcao.toUpperCase();
        activeUserArrIcao = curLeg.destIcao.toUpperCase();
        activeUserIsAirborne = curLeg.status === 'IN_FLIGHT';
        activeUserEtdUtc = curLeg.atdUtc || curLeg.scheduledEtdUtc;
        activeUserEtaUtc = curLeg.scheduledEtaUtc;
        activeUserCrewRole = curLeg.role || 'PIC';
        currentAirportIcao = activeUserDepIcao;
        if (activeUserIsAirborne && activeUserEtdUtc && activeUserEtaUtc) {
          const atdMs = Date.parse(activeUserEtdUtc);
          const etaMs = Date.parse(activeUserEtaUtc);
          activeUserProgress =
            Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs
              ? Math.max(0, Math.min(1, (simNowMs - atdMs) / (etaMs - atdMs)))
              : 0;
        }
      } else {
        const isReturn =
          activeUserTask.status === 'INBOUND' ||
          activeUserTask.status === 'TURNAROUND' ||
          activeUserTask.tripType === 'ONE_WAY_IN';
        const leg = isReturn
          ? activeUserTask.inbound || activeUserTask.outbound
          : activeUserTask.outbound || activeUserTask.inbound;
        activeUserFlightNo = leg?.flightNo;
        activeUserDepIcao = leg?.depIcao?.toUpperCase();
        activeUserArrIcao = leg?.arrIcao?.toUpperCase();
        activeUserIsAirborne =
          activeUserTask.status === 'OUTBOUND' || activeUserTask.status === 'INBOUND';
        activeUserEtdUtc = leg?.atdUtc || leg?.etdUtc;
        activeUserEtaUtc = leg?.etaUtc;
        activeUserCrewRole =
          leg?.crewRole ||
          (isReturn ? activeUserTask.inboundCrewRole : activeUserTask.outboundCrewRole) ||
          'PIC';
        currentAirportIcao =
          activeUserTask.status === 'TURNAROUND'
            ? (activeUserTask.currentParkedIcao || leg?.depIcao || homeBase).toUpperCase()
            : (leg?.depIcao || ac.currentLocation || homeBase).toUpperCase();
        if (activeUserIsAirborne && activeUserEtdUtc && activeUserEtaUtc) {
          const atdMs = Date.parse(activeUserEtdUtc);
          const etaMs = Date.parse(activeUserEtaUtc);
          activeUserProgress =
            Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs
              ? Math.max(0, Math.min(1, (simNowMs - atdMs) / (etaMs - atdMs)))
              : 0;
        }
      }

      // Still populate prior non-overlapping AI history so the dossier timeline stays rich
      const priorAnchor = latestUserLog ? latestUserLog.atdMs : simNowMs;
      const cycles = generateEpochCyclesAround(priorAnchor, 5, 0);
      for (const cyc of cycles) {
        for (const l of [cyc.outLeg, cyc.inLeg]) {
          if (l.ataMs <= simNowMs && !overlapsAnyInterval(l.atdMs, l.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(l);
          }
        }
      }
    } else if (latestUserLog && simNowMs - latestUserLog.ataMs <= USER_COOLDOWN_MS) {
      // Within 2.5h post-landing cleaning & turnaround cooldown -> stay at user's arrival airport!
      liveState = 'IDLE_READY';
      currentAirportIcao = (latestUserLog.log.arrIcao || homeBase).toUpperCase();

      const cycles = generateEpochCyclesAround(latestUserLog.atdMs, 5, 0);
      for (const cyc of cycles) {
        for (const l of [cyc.outLeg, cyc.inLeg]) {
          if (l.ataMs <= latestUserLog.atdMs - OVERLAP_GUARD_MS && !overlapsAnyInterval(l.atdMs, l.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(l);
          }
        }
      }
    } else if (latestUserLog && simNowMs - latestUserLog.ataMs <= 14 * 86_400_000) {
      // Continuous forward AI handoff chain starting cleanly at latestUserLog.ataMs + 2.5h
      // First collect prior AI history before the user's flight
      const priorCycles = generateEpochCyclesAround(latestUserLog.atdMs, 5, 0);
      for (const cyc of priorCycles) {
        for (const l of [cyc.outLeg, cyc.inLeg]) {
          if (l.ataMs <= latestUserLog.atdMs - OVERLAP_GUARD_MS && !overlapsAnyInterval(l.atdMs, l.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(l);
          }
        }
      }

      let cursorMs = latestUserLog.ataMs + USER_COOLDOWN_MS;
      let cursorAirport = (latestUserLog.log.arrIcao || homeBase).toUpperCase();
      let stepIdx = 0;

      // If user left aircraft at an outstation, FIRST AI leg MUST fly from that outstation back to homeBase!
      if (cursorAirport !== homeBase) {
        const outMeta = resolveAirportMeta(cursorAirport, customAirports);
        const catalogMatch = routes.find(
          (r) =>
            (r.airlineIcao || 'CPA').toUpperCase() === airlineIcao &&
            r.hubIcao.toUpperCase() === homeBase &&
            r.destIcao.toUpperCase() === cursorAirport
        );
        const retDistNm =
          catalogMatch?.distanceNm ||
          calculateGreatCircleNm(cursorAirport, homeBase, customAirports) ||
          2200;
        const retDurMin = catalogMatch?.estMinutes || estimateMinutesFromNm(retDistNm);
        const safeRetNo =
          !ops.isFreighter &&
          catalogMatch?.inboundFlightNo &&
          isFlightNoSafeForDest(catalogMatch.inboundFlightNo, 'EVEN', cursorAirport)
            ? catalogMatch.inboundFlightNo
            : buildSafePairForAi(
                callsignPrefix,
                catalogMatch?.region || '北美',
                cursorAirport,
                retDistNm,
                retDurMin,
                ops.isFreighter,
                ac.type,
                `ret-${ac.registration}-${cursorAirport}-${latestUserLog.ataMs}`
              ).inboundFlightNo;

        const retAtdMs = cursorMs;
        const retAtaMs = retAtdMs + retDurMin * 60_000;
        const retCrew = pickAiCrewLabel(airlineIcao, `${ac.registration}-ret-${latestUserLog.ataMs}`);
        const retFl = ops.cruiseFls[fnv1a32(`${ac.registration}-ret`) % ops.cruiseFls.length];
        const retLeg: InternalTimedLeg = {
          id: `ai-${ac.registration}-outret-${retAtdMs}`,
          by: 'AI',
          crewLabel: retCrew,
          flightNumber: safeRetNo,
          originIcao: cursorAirport,
          destIcao: homeBase,
          originCity: outMeta.city || cursorAirport,
          destCity: homeCity,
          atdUtc: new Date(retAtdMs).toISOString(),
          ataUtc: new Date(retAtaMs).toISOString(),
          atdMs: retAtdMs,
          ataMs: retAtaMs,
          durationMin: retDurMin,
          cruiseFl: retFl,
          distanceNm: retDistNm,
        };

        if (simNowMs >= retAtdMs && simNowMs < retAtaMs) {
          const progress = (simNowMs - retAtdMs) / Math.max(60_000, retAtaMs - retAtdMs);
          const geo = interpolateFlightPosition(
            cursorAirport,
            homeBase,
            progress,
            customAirports,
            avoidRussianAirspace
          );
          liveState = 'AI_IN_FLIGHT';
          currentAirportIcao = cursorAirport;
          activeAiFlight = {
            flightNumber: retLeg.flightNumber,
            originIcao: cursorAirport,
            destIcao: homeBase,
            originCity: retLeg.originCity,
            destCity: homeCity,
            atdUtc: retLeg.atdUtc,
            etaUtc: retLeg.ataUtc,
            durationMin: retDurMin,
            progress,
            cruiseFl: retFl,
            crewLabel: retCrew,
            position: geo.position,
            bearingDeg: geo.bearingDeg,
            distanceNm: geo.distanceNm,
          };
          collectedAiLegs.push({ ...retLeg, isLive: true });
          cursorMs = retAtaMs + ops.baseTurnMin * 60_000;
        } else {
          if (!overlapsAnyInterval(retAtdMs, retAtaMs, forbiddenIntervals)) {
            collectedAiLegs.push(retLeg);
          }
          const baseTurnEnd = retAtaMs + ops.baseTurnMin * 60_000;
          if (simNowMs >= retAtaMs && simNowMs < baseTurnEnd) {
            liveState = 'IDLE_READY';
            currentAirportIcao = homeBase;
            cursorMs = baseTurnEnd;
          } else {
            cursorMs = baseTurnEnd;
            cursorAirport = homeBase;
          }
        }
      }

      // Step deterministic hub-and-spoke cycles forward until bracketing simNowMs
      if (liveState !== 'AI_IN_FLIGHT' && cursorMs <= simNowMs) {
        while (cursorMs <= simNowMs && stepIdx < 40) {
          stepIdx += 1;
          const seedCycleIdx =
            Math.floor((cursorMs - LIVING_EPOCH_MS) / 3600_000) + stepIdx * 13;
          const cyc = buildDeterministicCycle(
            ac,
            ops,
            homeBase,
            homeCity,
            airlineIcao,
            candidateRoutes,
            seedCycleIdx,
            cursorMs
          );

          // Check outbound flight
          if (simNowMs < cyc.outLeg.atdMs) {
            liveState = 'IDLE_READY';
            currentAirportIcao = homeBase;
            break;
          }
          if (simNowMs >= cyc.outLeg.atdMs && simNowMs < cyc.outLeg.ataMs) {
            const progress =
              (simNowMs - cyc.outLeg.atdMs) /
              Math.max(60_000, cyc.outLeg.ataMs - cyc.outLeg.atdMs);
            const geo = interpolateFlightPosition(
              cyc.outLeg.originIcao,
              cyc.outLeg.destIcao,
              progress,
              customAirports,
              avoidRussianAirspace
            );
            liveState = 'AI_IN_FLIGHT';
            currentAirportIcao = cyc.outLeg.originIcao;
            activeAiFlight = {
              flightNumber: cyc.outLeg.flightNumber,
              originIcao: cyc.outLeg.originIcao,
              destIcao: cyc.outLeg.destIcao,
              originCity: cyc.outLeg.originCity,
              destCity: cyc.outLeg.destCity,
              atdUtc: cyc.outLeg.atdUtc,
              etaUtc: cyc.outLeg.ataUtc,
              durationMin: cyc.outLeg.durationMin,
              progress,
              cruiseFl: cyc.outLeg.cruiseFl,
              crewLabel: cyc.outLeg.crewLabel,
              position: geo.position,
              bearingDeg: geo.bearingDeg,
              distanceNm: geo.distanceNm,
            };
            collectedAiLegs.push({ ...cyc.outLeg, isLive: true });
            break;
          }

          if (!overlapsAnyInterval(cyc.outLeg.atdMs, cyc.outLeg.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(cyc.outLeg);
          }

          // Check outstation turnaround
          if (simNowMs >= cyc.outLeg.ataMs && simNowMs < cyc.outTurnEndMs) {
            liveState = 'AI_TURNAROUND';
            currentAirportIcao = cyc.outLeg.destIcao;
            turnaroundInfo = {
              airportIcao: cyc.outLeg.destIcao,
              airportCity: cyc.outLeg.destCity,
              prevFlightNumber: cyc.outLeg.flightNumber,
              prevOriginIcao: cyc.outLeg.originIcao,
              arrivedAtUtc: cyc.outLeg.ataUtc,
              readyAtUtc: new Date(cyc.outTurnEndMs).toISOString(),
              nextFlightNumber: cyc.inLeg.flightNumber,
              nextDestIcao: cyc.inLeg.destIcao,
              nextDestCity: cyc.inLeg.destCity,
              crewLabel: cyc.inLeg.crewLabel,
            };
            break;
          }

          // Check inbound flight
          if (simNowMs >= cyc.inLeg.atdMs && simNowMs < cyc.inLeg.ataMs) {
            const progress =
              (simNowMs - cyc.inLeg.atdMs) /
              Math.max(60_000, cyc.inLeg.ataMs - cyc.inLeg.atdMs);
            const geo = interpolateFlightPosition(
              cyc.inLeg.originIcao,
              cyc.inLeg.destIcao,
              progress,
              customAirports,
              avoidRussianAirspace
            );
            liveState = 'AI_IN_FLIGHT';
            currentAirportIcao = cyc.inLeg.originIcao;
            activeAiFlight = {
              flightNumber: cyc.inLeg.flightNumber,
              originIcao: cyc.inLeg.originIcao,
              destIcao: cyc.inLeg.destIcao,
              originCity: cyc.inLeg.originCity,
              destCity: cyc.inLeg.destCity,
              atdUtc: cyc.inLeg.atdUtc,
              etaUtc: cyc.inLeg.ataUtc,
              durationMin: cyc.inLeg.durationMin,
              progress,
              cruiseFl: cyc.inLeg.cruiseFl,
              crewLabel: cyc.inLeg.crewLabel,
              position: geo.position,
              bearingDeg: geo.bearingDeg,
              distanceNm: geo.distanceNm,
            };
            collectedAiLegs.push({ ...cyc.inLeg, isLive: true });
            break;
          }

          if (!overlapsAnyInterval(cyc.inLeg.atdMs, cyc.inLeg.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(cyc.inLeg);
          }

          // Base turnaround / idle ready
          if (simNowMs >= cyc.inLeg.ataMs && simNowMs < cyc.baseTurnEndMs) {
            liveState = 'IDLE_READY';
            currentAirportIcao = homeBase;
            break;
          }

          cursorMs = cyc.baseTurnEndMs + 120 * 60_000;
        }
      }
    } else if (isMaint) {
      // Weekly rotating scheduled maintenance reserve (5%-8% of fleet; stays IDLE_READY with MAINT sub-badge)
      liveState = 'IDLE_READY';
      readyReason = 'MAINT';
      currentAirportIcao = homeBase;

      const priorCycles = generateEpochCyclesAround(simNowMs - 12 * 3600_000, 4, 0);
      for (const cyc of priorCycles) {
        for (const l of [cyc.outLeg, cyc.inLeg]) {
          if (l.ataMs <= simNowMs && !overlapsAnyInterval(l.atdMs, l.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(l);
          }
        }
      }
    } else if (ttSlots.length > 0) {
      // Timetable-First Hosting: drive live status, active AI flight, turnaround & recent legs from master timetable
      liveState = 'IDLE_READY';
      readyReason = 'STANDBY';
      currentAirportIcao = homeBase;

      const toInternalLeg = (s: (typeof ttSlots)[number], isLive = false): InternalTimedLeg => ({
        id: `tt-${s.slotId}`,
        by: 'AI',
        crewLabel: s.crewLabel,
        flightNumber: s.flightNumber,
        originIcao: s.originIcao,
        destIcao: s.destIcao,
        originCity: s.originCity,
        destCity: s.destCity,
        atdUtc: s.etdUtc,
        ataUtc: s.etaUtc,
        atdMs: s.etdMs,
        ataMs: s.etaMs,
        durationMin: s.durationMin,
        cruiseFl: s.cruiseFl,
        distanceNm: s.distanceNm,
        isLive,
      });

      let matchedActiveSlot = false;
      for (let i = 0; i < ttSlots.length; i += 1) {
        const s = ttSlots[i];
        if (s.status === 'USER_CLAIMED' || s.status === 'USER_OPERATING') continue;

        if (simNowMs >= s.etdMs && simNowMs < s.etaMs) {
          const progress = (simNowMs - s.etdMs) / Math.max(60_000, s.etaMs - s.etdMs);
          const geo = interpolateFlightPosition(
            s.originIcao,
            s.destIcao,
            progress,
            customAirports,
            avoidRussianAirspace
          );
          liveState = 'AI_IN_FLIGHT';
          readyReason = undefined;
          currentAirportIcao = s.originIcao;
          activeAiFlight = {
            flightNumber: s.flightNumber,
            originIcao: s.originIcao,
            destIcao: s.destIcao,
            originCity: s.originCity,
            destCity: s.destCity,
            atdUtc: s.etdUtc,
            etaUtc: s.etaUtc,
            durationMin: s.durationMin,
            progress,
            cruiseFl: s.cruiseFl,
            crewLabel: s.crewLabel,
            position: geo.position,
            bearingDeg: geo.bearingDeg,
            distanceNm: geo.distanceNm,
            corridorLabelZh: s.corridorLabelZh || geo.corridorLabelZh,
            corridorLabelEn: s.corridorLabelEn || geo.corridorLabelEn,
            viaIcao: s.viaIcao,
          };
          collectedAiLegs.push(toInternalLeg(s, true));
          matchedActiveSlot = true;
        } else if (s.etaMs <= simNowMs) {
          if (!overlapsAnyInterval(s.etdMs, s.etaMs, forbiddenIntervals)) {
            collectedAiLegs.push(toInternalLeg(s, false));
          }
          // Check if aircraft is currently turning around at outstation waiting for its paired inbound leg
          if (!matchedActiveSlot && s.legDirection === 'OUTBOUND' && s.pairedSlotId) {
            const pairedIn = timetable.slotsById[s.pairedSlotId];
            if (
              pairedIn &&
              pairedIn.etdMs > simNowMs &&
              pairedIn.status !== 'USER_CLAIMED' &&
              pairedIn.status !== 'USER_OPERATING'
            ) {
              liveState = 'AI_TURNAROUND';
              readyReason = undefined;
              currentAirportIcao = s.destIcao;
              turnaroundInfo = {
                airportIcao: s.destIcao,
                airportCity: s.destCity,
                prevFlightNumber: s.flightNumber,
                prevOriginIcao: s.originIcao,
                arrivedAtUtc: s.etaUtc,
                readyAtUtc: pairedIn.etdUtc,
                nextFlightNumber: pairedIn.flightNumber,
                nextDestIcao: pairedIn.destIcao,
                nextDestCity: pairedIn.destCity,
                crewLabel: pairedIn.crewLabel,
              };
              matchedActiveSlot = true;
            }
          }
        }
      }

      // Backfill older history before the 48h timetable window if needed so dossier timeline stays rich (6-8 legs)
      if (collectedAiLegs.length < 4) {
        const earliestTtMs = ttSlots[0]?.etdMs ?? simNowMs;
        const priorCycles = generateEpochCyclesAround(earliestTtMs - 2 * 3600_000, 4, 0);
        for (const cyc of priorCycles) {
          for (const l of [cyc.outLeg, cyc.inLeg]) {
            if (
              l.ataMs < earliestTtMs - 90 * 60_000 &&
              l.ataMs <= simNowMs &&
              !overlapsAnyInterval(l.atdMs, l.ataMs, forbiddenIntervals)
            ) {
              collectedAiLegs.push(l);
            }
          }
        }
      }
    } else {
      // Standby / secondary-airline fallback: O(1) deterministic epoch-aligned cycle bracket around simNowMs
      // Strictly checks globalOccupiedFlightDays so standby aircraft NEVER duplicate an active user/AI flight number on the same operating day!
      const cycles = generateEpochCyclesAround(simNowMs, 5, 2);
      liveState = 'IDLE_READY';
      readyReason = 'STANDBY';
      currentAirportIcao = homeBase;

      const fallbackUpcoming: AircraftUpcomingFlight[] = [];
      const upcomingCutoff = simNowMs + 48 * 3600_000;

      for (const cyc of cycles) {
        if (
          isPrimaryAirline &&
          (isFlightDayOccupied(cyc.outLeg.atdMs, cyc.outLeg.flightNumber) ||
            isFlightDayOccupied(cyc.inLeg.atdMs, cyc.inLeg.flightNumber))
        ) {
          continue;
        }
        if (isPrimaryAirline) {
          reserveFlightDay(cyc.outLeg.atdMs, cyc.outLeg.flightNumber);
          reserveFlightDay(cyc.inLeg.atdMs, cyc.inLeg.flightNumber);
        }
        if (cyc.outLeg.atdMs > simNowMs && cyc.outLeg.atdMs <= upcomingCutoff) {
          const outSid = makeTimetableSlotId(
            airlineIcao,
            cyc.outLeg.originIcao,
            cyc.outLeg.destIcao,
            cyc.outLeg.flightNumber,
            cyc.outLeg.atdMs
          );
          const inSid = makeTimetableSlotId(
            airlineIcao,
            cyc.inLeg.originIcao,
            cyc.inLeg.destIcao,
            cyc.inLeg.flightNumber,
            cyc.inLeg.atdMs
          );
          fallbackUpcoming.push({
            slotId: outSid,
            pairedSlotId: inSid,
            legDirection: 'OUTBOUND',
            flightNumber: cyc.outLeg.flightNumber,
            pairedFlightNumber: cyc.inLeg.flightNumber,
            originIcao: cyc.outLeg.originIcao,
            originCity: cyc.outLeg.originCity,
            destIcao: cyc.outLeg.destIcao,
            destCity: cyc.outLeg.destCity,
            region: '自定义',
            distanceNm: cyc.outLeg.distanceNm,
            durationMin: cyc.outLeg.durationMin,
            etdUtc: cyc.outLeg.atdUtc,
            etaUtc: cyc.outLeg.ataUtc,
            etdMs: cyc.outLeg.atdMs,
            etaMs: cyc.outLeg.ataMs,
            isCargo: ops.isFreighter,
            inRouteBook: false,
            isClaimedByUser: false,
          });
        }
        if (simNowMs >= cyc.outLeg.atdMs && simNowMs < cyc.outLeg.ataMs) {
          const progress =
            (simNowMs - cyc.outLeg.atdMs) /
            Math.max(60_000, cyc.outLeg.ataMs - cyc.outLeg.atdMs);
          const geo = interpolateFlightPosition(
            cyc.outLeg.originIcao,
            cyc.outLeg.destIcao,
            progress,
            customAirports,
            avoidRussianAirspace
          );
          liveState = 'AI_IN_FLIGHT';
          currentAirportIcao = cyc.outLeg.originIcao;
          activeAiFlight = {
            flightNumber: cyc.outLeg.flightNumber,
            originIcao: cyc.outLeg.originIcao,
            destIcao: cyc.outLeg.destIcao,
            originCity: cyc.outLeg.originCity,
            destCity: cyc.outLeg.destCity,
            atdUtc: cyc.outLeg.atdUtc,
            etaUtc: cyc.outLeg.ataUtc,
            durationMin: cyc.outLeg.durationMin,
            progress,
            cruiseFl: cyc.outLeg.cruiseFl,
            crewLabel: cyc.outLeg.crewLabel,
            position: geo.position,
            bearingDeg: geo.bearingDeg,
            distanceNm: geo.distanceNm,
          };
          collectedAiLegs.push({ ...cyc.outLeg, isLive: true });
        } else if (simNowMs >= cyc.outLeg.ataMs && simNowMs < cyc.outTurnEndMs) {
          if (!overlapsAnyInterval(cyc.outLeg.atdMs, cyc.outLeg.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(cyc.outLeg);
          }
          liveState = 'AI_TURNAROUND';
          currentAirportIcao = cyc.outLeg.destIcao;
          turnaroundInfo = {
            airportIcao: cyc.outLeg.destIcao,
            airportCity: cyc.outLeg.destCity,
            prevFlightNumber: cyc.outLeg.flightNumber,
            prevOriginIcao: cyc.outLeg.originIcao,
            arrivedAtUtc: cyc.outLeg.ataUtc,
            readyAtUtc: new Date(cyc.outTurnEndMs).toISOString(),
            nextFlightNumber: cyc.inLeg.flightNumber,
            nextDestIcao: cyc.inLeg.destIcao,
            nextDestCity: cyc.inLeg.destCity,
            crewLabel: cyc.inLeg.crewLabel,
          };
        } else if (simNowMs >= cyc.inLeg.atdMs && simNowMs < cyc.inLeg.ataMs) {
          if (!overlapsAnyInterval(cyc.outLeg.atdMs, cyc.outLeg.ataMs, forbiddenIntervals)) {
            collectedAiLegs.push(cyc.outLeg);
          }
          const progress =
            (simNowMs - cyc.inLeg.atdMs) /
            Math.max(60_000, cyc.inLeg.ataMs - cyc.inLeg.atdMs);
          const geo = interpolateFlightPosition(
            cyc.inLeg.originIcao,
            cyc.inLeg.destIcao,
            progress,
            customAirports,
            avoidRussianAirspace
          );
          liveState = 'AI_IN_FLIGHT';
          currentAirportIcao = cyc.inLeg.originIcao;
          activeAiFlight = {
            flightNumber: cyc.inLeg.flightNumber,
            originIcao: cyc.inLeg.originIcao,
            destIcao: cyc.inLeg.destIcao,
            originCity: cyc.inLeg.originCity,
            destCity: cyc.inLeg.destCity,
            atdUtc: cyc.inLeg.atdUtc,
            etaUtc: cyc.inLeg.ataUtc,
            durationMin: cyc.inLeg.durationMin,
            progress,
            cruiseFl: cyc.inLeg.cruiseFl,
            crewLabel: cyc.inLeg.crewLabel,
            position: geo.position,
            bearingDeg: geo.bearingDeg,
            distanceNm: geo.distanceNm,
          };
          collectedAiLegs.push({ ...cyc.inLeg, isLive: true });
        } else {
          if (
            cyc.outLeg.ataMs <= simNowMs &&
            !overlapsAnyInterval(cyc.outLeg.atdMs, cyc.outLeg.ataMs, forbiddenIntervals)
          ) {
            collectedAiLegs.push(cyc.outLeg);
          }
          if (
            cyc.inLeg.ataMs <= simNowMs &&
            !overlapsAnyInterval(cyc.inLeg.atdMs, cyc.inLeg.ataMs, forbiddenIntervals)
          ) {
            collectedAiLegs.push(cyc.inLeg);
          }
        }
      }

      if (upcomingFlights.length === 0 && fallbackUpcoming.length > 0) {
        upcomingFlights = fallbackUpcoming.slice(0, 3);
      }
    }

    // 3. Merge User Logbook legs + non-overlapping AI legs into 6-8 leg vertical handover timeline
    const userHandoverLegs: AircraftHandoverLeg[] = pastUserLogs.map(({ log }) => ({
      id: `user-${log.id}`,
      by: 'USER',
      crewLabel: log.crewRole === 'DEADHEAD' ? 'DEADHEAD' : 'PIC',
      crewRole: log.crewRole || 'PIC',
      flightNumber: log.flightNo,
      originIcao: log.depIcao.toUpperCase(),
      destIcao: log.arrIcao.toUpperCase(),
      atdUtc: log.atdUtc,
      ataUtc: log.ataUtc,
      durationMin: Math.max(0, Math.round(log.durationMinutes || 0)),
    }));

    const mergedTimeline: AircraftHandoverLeg[] = [
      ...userHandoverLegs,
      ...collectedAiLegs.map((l) => ({
        id: l.id,
        by: l.by,
        crewLabel: l.crewLabel,
        flightNumber: l.flightNumber,
        originIcao: l.originIcao,
        destIcao: l.destIcao,
        atdUtc: l.atdUtc,
        ataUtc: l.ataUtc,
        durationMin: l.durationMin,
        isLive: l.isLive,
      })),
    ]
      .sort((a, b) => new Date(b.atdUtc).getTime() - new Date(a.atdUtc).getTime())
      .slice(0, 8);

    // Station-Validated Handover (P19.1 / DEC-019):
    // Only display a completed leg as "previous handover" when its destIcao strictly equals the aircraft's current/departure station!
    // Prevents ghost handovers like showing EFHK->VHHH when aircraft is at NZAA.
    const expectedHandoverStation = (
      liveState === 'USER_ACTIVE'
        ? activeUserDepIcao || currentAirportIcao
        : liveState === 'AI_IN_FLIGHT'
        ? activeAiFlight?.originIcao || currentAirportIcao
        : currentAirportIcao
    ).toUpperCase();
    const lastCompletedHandover =
      mergedTimeline.find(
        (leg) => !leg.isLive && leg.destIcao.toUpperCase() === expectedHandoverStation
      ) || null;

    const aiRecentMinutes = mergedTimeline
      .filter((leg) => leg.by === 'AI' && !leg.isLive)
      .reduce((acc, l) => acc + l.durationMin, 0);

    const airframeLifetime = computeAirframeLifetimeMetrics(
      ac,
      ops,
      allUserLogs,
      aiRecentMinutes,
      simNowMs
    );

    if (liveState === 'IDLE_READY' && !readyReason) {
      readyReason = 'STANDBY';
    }
    if (liveState !== 'IDLE_READY') {
      readyReason = undefined;
    }
    if (liveState === 'IDLE_READY' && readyReason === 'MAINT') {
      maintenanceCount += 1;
    }

    const snapshot: AircraftLiveSnapshot = {
      registration: ac.registration,
      aircraftType: ac.type,
      airlineIcao,
      liveState,
      readyReason,
      currentAirportIcao,
      activeUserTaskId: activeUserTask?.id,
      activeUserFlightNo,
      activeUserDepIcao,
      activeUserArrIcao,
      activeUserIsAirborne,
      activeUserEtdUtc,
      activeUserEtaUtc,
      activeUserProgress,
      activeUserCrewRole,
      activeAiFlight,
      turnaroundInfo,
      lastHandover: lastCompletedHandover,
      airframeLifetime,
      recentTimeline: mergedTimeline,
      upcomingFlights,
    };

    byRegistration[regUpper] = snapshot;
    counts[liveState] += 1;
    if (liveState === 'AI_IN_FLIGHT' && activeAiFlight) {
      aiAirborneList.push(snapshot);
    }
  }

  return {
    simNowMs,
    byRegistration,
    counts,
    maintenanceCount,
    aiAirborneList,
    timetable,
  };
}
