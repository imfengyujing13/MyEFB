import { AIRLINE_PRESETS } from '../data/airlinePresets';
import {
  Aircraft,
  AirportMeta,
  DispatchTask,
  FlightLogEntry,
  FlightNumberTier,
  PilotProfile,
  Region,
  RoutePair,
} from '../types/efb';
import {
  getAircraftLivingOpsProfile,
  getAircraftMaxEteMinutes,
  isCargoAircraftType,
} from './aircraftSpecs';
import { createAiCrewAllocator } from './aiCrewRoster';
import { getPreferredZhCity } from './airportCityZh';
import { buildFlightCorridorPolyline } from './airspaceCorridors';
import {
  checkFlightNumberConflicts,
  extractFlightNumericPart,
  normalizeFlightNumber,
  suggestSafeFlightPair,
} from './flightNumberGuard';
import {
  calculateGreatCircleNm,
  getAirportLocalParts,
  resolveAirportMeta,
} from './timeUtils';

// ============================================================================
// Types & Public Interfaces
// ============================================================================

export type TimetableSlotStatus =
  | 'COMPLETED'
  | 'AI_AIRBORNE'
  | 'AI_SCHEDULED'
  | 'USER_CLAIMED'
  | 'USER_OPERATING';

export type FidsRowStatus =
  | 'AIRBORNE'
  | 'ESTIMATED'
  | 'TURNAROUND'
  | 'SCHEDULED'
  | 'USER_CLAIMED'
  | 'USER_OPERATING';

export interface TimetableRouteTemplate {
  key: string;
  hubIcao: string;
  hubCity?: string;
  destIcao: string;
  destCity: string;
  region: Region;
  occRegion: string;
  distanceNm: number;
  eteMinutes: number;
  outboundFlightNo: string;
  inboundFlightNo: string;
  extraOutboundFlightNo?: string;
  extraInboundFlightNo?: string;
  wavePairs?: Array<{ outbound: string; inbound: string }>;
  isCargo: boolean;
  inRouteBook: boolean;
  isPersonalRoute?: boolean;
  isNonHomeBase?: boolean;
  isBackgroundBoost?: boolean;
  routeId?: string;
  flightTier?: FlightNumberTier;
  opsRestriction?: string;
  weeklyFrequency: number; // 1..35 rotations per week (7 = daily, 14 = 2x daily)
  waveHoursLocal: number[]; // Home base local departure hours (24h, e.g. [8.5, 17.5] or [23.5])
  activeDaysMask: number[]; // Day-of-week indices [0..6] (0=Sun..6=Sat)
  corridorLabelZh?: string;
  corridorLabelEn?: string;
}

export interface MultiLegChainDefinition {
  key: string;
  category: 'OCEANIA_SA' | 'NA_SA' | 'EUROPE_SA' | 'CHINA_AMERICAS';
  viaIcao: string;
  viaCity: string;
  farIcao: string;
  farCity: string;
  region: Region;
  occRegionLeg1: string;
  occRegionLeg2: string;
  isCargo: boolean;
  isFifthFreedom: boolean;
  preferredTypes: string[];
  weeklyFrequency: number;
  waveHourLocal: number;
  midTurnMin: number; // Intermediate stop quick turnaround (150-180m)
}

export interface ScheduledChainInstance {
  chainId: string;
  chainKey: string;
  category: MultiLegChainDefinition['category'];
  airlineIcao: string;
  homeBaseIcao: string;
  viaIcao: string;
  viaCity: string;
  farIcao: string;
  farCity: string;
  region: Region;
  isCargo: boolean;
  isFifthFreedom: boolean;
  corridorLabelZh?: string;
  corridorLabelEn?: string;
  legSlotIds: [string, string, string, string];
  outboundFlightNos: [string, string];
  inboundFlightNos: [string, string];
  firstEtdMs: number;
  firstEtdUtc: string;
  totalFlightMin: number;
  midTurnMin: number;
  aircraftReg: string;
  aircraftType: string;
  status: TimetableSlotStatus;
}

export interface ScheduledFlightSlot {
  slotId: string;
  rotationId: string;
  pairedSlotId?: string; // Inbound slot ID for outbound leg, or outbound slot ID for inbound leg
  legDirection: 'OUTBOUND' | 'INBOUND';
  airlineIcao: string;
  callsignPrefix: string;
  flightNumber: string;
  pairedFlightNumber: string;
  originIcao: string;
  originCity: string;
  destIcao: string;
  destCity: string;
  region: Region;
  distanceNm: number;
  durationMin: number;
  etdMs: number;
  etaMs: number;
  etdUtc: string;
  etaUtc: string;
  aircraftReg: string;
  aircraftType: string;
  isCargo: boolean;
  inRouteBook: boolean;
  routeId?: string;
  flightTier?: FlightNumberTier;
  opsRestriction?: string;
  cruiseFl: string;
  crewLabel: string;
  status: TimetableSlotStatus;
  claimedTaskId?: string;
  prevLegSummary?: string; // e.g. "CX212 (05:10Z 抵)"
  prevLegFlightNo?: string;
  prevLegEtaUtc?: string;
  turnaroundMinAfter?: number; // Outstation turnaround for outbound leg
  // P19 Airspace Corridor & Multi-Leg Chain metadata
  corridorLabelZh?: string;
  corridorLabelEn?: string;
  chainId?: string;
  chainLegIndex?: number; // 0..3
  chainTotalLegs?: number; // 4
  viaIcao?: string;
  viaCity?: string;
  farIcao?: string;
  farCity?: string;
  isFifthFreedom?: boolean;
  nextChainSlotId?: string;
  isRecoveryFerry?: boolean; // Outstation positioning recovery ferry (never duplicates commercial timetable/picker)
}

export interface AircraftUpcomingFlight {
  slotId: string;
  pairedSlotId?: string;
  legDirection: 'OUTBOUND' | 'INBOUND';
  flightNumber: string;
  pairedFlightNumber: string;
  originIcao: string;
  originCity: string;
  destIcao: string;
  destCity: string;
  region: Region;
  distanceNm: number;
  durationMin: number;
  etdUtc: string;
  etaUtc: string;
  etdMs: number;
  etaMs: number;
  isCargo: boolean;
  inRouteBook: boolean;
  routeId?: string;
  flightTier?: FlightNumberTier;
  opsRestriction?: string;
  isClaimedByUser: boolean;
  claimedTaskId?: string;
  prevLegSummary?: string;
}

export interface AirlineTimetableSnapshot {
  simNowMs: number;
  minuteBucket: number;
  hubOffsetMs: number;
  airlineIcao: string;
  homeBaseIcao: string;
  pilotMode: 'CAREER' | 'FREELANCE';
  routePool: TimetableRouteTemplate[];
  slots: ScheduledFlightSlot[];
  slotsById: Record<string, ScheduledFlightSlot>;
  slotsByReg: Record<string, ScheduledFlightSlot[]>;
  upcomingByReg: Record<string, AircraftUpcomingFlight[]>;
  maintenanceRegs: Set<string>;
  recoveryLegsByReg: Record<string, ScheduledFlightSlot[]>;
  occupiedFlightDayKeys: Set<string>; // Global per-operating-day flight number lock (YYYY-MM-DD::FLIGHTNO)
  chains: ScheduledChainInstance[];
  chainsById: Record<string, ScheduledChainInstance>;
  cacheHit: boolean;
  computeMs: number;
}

export function getOperatingDayKey(utcMs: number, hubOffsetMs: number): string {
  if (!Number.isFinite(utcMs)) return '1970-01-01';
  return new Date(utcMs + hubOffsetMs).toISOString().slice(0, 10);
}

/**
 * Single-Leg Active Tail Lock (P19.1 / DEC-019)
 * Single source of truth shared by Timetable Engine & Living Fleet Engine.
 * Guarantees 1 active task occupies AT MOST 1 USER_ACTIVE aircraft:
 * - OUTBOUND: outbound aircraft only
 * - INBOUND: inbound aircraft only (never also locks completed outbound tail!)
 * - TURNAROUND: releases completed outbound tail immediately when swapped for overnight return
 * - MULTI_LEG: current leg aircraft only
 * - SCHEDULED (> 2h away with scheduledSlotId): locks slot only, does NOT ground tail early
 */
export function getOccupiedAircraftRegForTask(
  task: DispatchTask,
  simNowMs: number
): string | null {
  if (!task || task.status === 'COMPLETED') return null;

  if (task.missionPattern === 'MULTI_LEG' && task.legs && task.legs.length > 0) {
    const idx = Math.max(0, Math.min(task.legs.length - 1, task.currentLegIndex ?? 0));
    const curLeg = task.legs[idx];
    if (!curLeg) return null;
    if (task.status === 'SCHEDULED' && curLeg.scheduledSlotId) {
      const etdMs = Date.parse(curLeg.scheduledEtdUtc);
      if (Number.isFinite(etdMs) && etdMs > simNowMs + 2 * 3600_000) {
        return null;
      }
    }
    return (curLeg.aircraftReg || task.aircraftReg || '').trim().toUpperCase() || null;
  }

  if (task.status === 'OUTBOUND') {
    return (task.outbound?.aircraftReg || task.aircraftReg || '').trim().toUpperCase() || null;
  }

  if (task.status === 'INBOUND') {
    return (task.inbound?.aircraftReg || task.aircraftReg || '').trim().toUpperCase() || null;
  }

  if (task.status === 'TURNAROUND') {
    const outReg = (task.outbound?.aircraftReg || task.aircraftReg || '').trim().toUpperCase();
    const inReg = (task.inbound?.aircraftReg || outReg).trim().toUpperCase();
    // If swapped to a fresh tail for overnight return, outbound tail is immediately released to AI;
    // occupy only the upcoming inbound tail (or same tail on quick turn)
    return inReg || outReg || null;
  }

  // SCHEDULED
  const leg =
    task.tripType === 'ONE_WAY_IN' ? task.inbound : task.outbound || task.inbound;
  if (task.scheduledSlotId) {
    const etdMs = leg?.etdUtc ? Date.parse(leg.etdUtc) : NaN;
    if (Number.isFinite(etdMs) && etdMs > simNowMs + 2 * 3600_000) {
      return null;
    }
  }
  return (leg?.aircraftReg || task.aircraftReg || '').trim().toUpperCase() || null;
}

export interface FidsRow {
  slotId: string;
  pairedSlotId?: string;
  flightNumber: string;
  pairedFlightNumber: string;
  direction: 'DEP' | 'ARR';
  scheduledTimeUtc: string;
  scheduledTimeMs: number;
  otherAirportIcao: string;
  otherAirportCity: string;
  originIcao: string;
  destIcao: string;
  aircraftReg: string;
  aircraftType: string;
  isCargo: boolean;
  inRouteBook: boolean;
  routeId?: string;
  region: Region;
  distanceNm: number;
  durationMin: number;
  status: FidsRowStatus;
  operatorType: 'AI' | 'USER_CLAIMED' | 'USER_ACTIVE';
  crewLabel: string;
  progressPct?: number;
  canClaim: boolean;
  claimedTaskId?: string;
  nextDepartureSlot?: ScheduledFlightSlot;
  prevLegSummary?: string;
  viaIcao?: string;
  viaCity?: string;
  chainId?: string;
  chainLegIndex?: number;
  chainTotalLegs?: number;
  isFifthFreedom?: boolean;
  corridorLabelZh?: string;
  corridorLabelEn?: string;
  slot: ScheduledFlightSlot;
}

// ============================================================================
// Deterministic Hash & Cruise FL Helpers
// ============================================================================

function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const HIGH_VALUE_DIRECT_GATEWAYS = new Set<string>([
  'HECA', 'KEWR', 'KLGA', 'KDEN', 'KIAD', 'KATL', 'KIAH', 'KMIA', 'CYYC',
  'MMMX', 'SBGR', 'SCEL', 'SAEZ', 'EGKK', 'EDDB', 'EDDL', 'LSGG', 'LIPZ',
  'LPPR', 'EPWA', 'LKPR', 'LHBP', 'BIKF', 'OMAA', 'OJAI', 'OEJN', 'LLBG',
  'HKJK', 'HAAB', 'YPAD', 'NZWN', 'NZQN', 'PGUM', 'ZMUB', 'VMMC', 'RJOO',
  'RKSS', 'RKPC', 'VOMM', 'VECC', 'VOHS', 'VOCI',
]);

// Core global flagship trunks + user key gateways prioritized in Stage 3 ahead of long-tail routes
const FLAGSHIP_TRUNK_GATEWAYS = new Set<string>([
  'EGLL', 'LFPG', 'EDDF', 'EHAM', 'LEMD', 'LSZH', 'LIMC', 'LIRF',
  'KLAX', 'KSFO', 'KJFK', 'KORD', 'CYYZ',
  'YSSY', 'YMML', 'YBBN', 'YPPH',
  'OMDB', 'OTHH', 'OERK', 'FAOR', 'VIDP', 'VABB',
  'HECA', 'KEWR', 'KLGA',
]);

function pickCruiseFl(eteMin: number, isCargo: boolean, isOutbound: boolean, seedKey: string): string {
  const h = fnv1a32(seedKey);
  if (isCargo) {
    const levels = eteMin > 480 ? ['FL310', 'FL330', 'FL350'] : ['FL330', 'FL350', 'FL370'];
    return levels[h % levels.length];
  }
  if (eteMin <= 180) return isOutbound ? 'FL350' : 'FL360';
  if (eteMin <= 360) return isOutbound ? 'FL370' : 'FL380';
  return isOutbound ? (h % 2 === 0 ? 'FL350' : 'FL370') : h % 2 === 0 ? 'FL360' : 'FL380';
}

function estimateMinutesFromNm(nm: number): number {
  return Math.max(65, Math.min(1060, Math.round((nm / 458) * 60 + 28)));
}

/**
 * Official airline schedule step rounding (P19.3 / DEC-021)
 * Rounds any UTC timestamp UP to the nearest official 5 / 15 / 30 minute timetable mark
 * (e.g. 02:24Z + 27h = 05:24Z -> 05:30Z, boarding 04:45Z; zero odd :24Z / :39Z ETDs).
 */
export function roundUpToScheduleStep(utcMs: number, stepMin: 5 | 15 | 30 = 15): number {
  if (!Number.isFinite(utcMs)) return utcMs;
  const stepMs = Math.max(1, stepMin) * 60_000;
  return Math.ceil(utcMs / stepMs) * stepMs;
}

/**
 * Single-Source-of-Truth published return ETD calculator (P19.3.1 / DEC-022).
 * Shared by buildAirlineTimetable & getUpcomingReturnFlightOptions so every day across
 * Days 0..7 shares the EXACT same 15-min rounded ETD & stable slotId — zero 15-min twins!
 */
function computePublishedReturnEtdMs(
  outEtdMs: number,
  tpl: TimetableRouteTemplate,
  outTurnMin: number
): number {
  return roundUpToScheduleStep(
    outEtdMs + (tpl.eteMinutes + outTurnMin) * 60_000,
    15
  );
}

/**
 * Pure offline deterministic East-West mid-latitude prevailing jetstream wind bias (minutes).
 * Positive = headwind (adds flight time, e.g. mid-latitude Westbound);
 * Negative = tailwind (reduces flight time, e.g. mid-latitude Eastbound).
 */
export function computeDirectionalWindBiasMinutes(
  originIcao: string,
  destIcao: string,
  distanceNm: number,
  customAirports: Record<string, AirportMeta> = {}
): number {
  if (!Number.isFinite(distanceNm) || distanceNm < 1200) return 0;
  const orig = resolveAirportMeta(originIcao, customAirports);
  const dest = resolveAirportMeta(destIcao, customAirports);
  if (
    orig.lon === undefined ||
    orig.lat === undefined ||
    dest.lon === undefined ||
    dest.lat === undefined
  ) {
    return 0;
  }
  // Shortest signed longitude delta: > 0 means Eastbound, < 0 means Westbound
  const dLon = ((dest.lon - orig.lon + 540) % 360) - 180;
  if (Math.abs(dLon) < 15) return 0;

  const avgAbsLat = (Math.abs(orig.lat) + Math.abs(dest.lat)) / 2;
  // Mid-latitude jetstream weight (0 in deep tropics <= 12 deg, peak 1.0 across 28..52 deg)
  let latWeight = 0;
  if (avgAbsLat > 12) {
    if (avgAbsLat <= 30) latWeight = (avgAbsLat - 12) / 18;
    else if (avgAbsLat <= 54) latWeight = 1;
    else latWeight = Math.max(0.25, 1 - (avgAbsLat - 54) / 28);
  }
  if (latWeight <= 0) return 0;

  // Eastbound (dLon > 0) -> tailwind (negative bias); Westbound (dLon < 0) -> headwind (positive bias)
  const raw = -(dLon / 90) * latWeight * (distanceNm / 4500) * 32;
  return Math.max(-40, Math.min(42, Math.round(raw)));
}

/**
 * Calibrated offline flight duration estimator (P19.3 / DEC-021):
 * Combines corridor distance, directional prevailing wind bias, and optional recent actual-flight calibration.
 */
export function estimateFlightMinutes(
  originIcao: string,
  destIcao: string,
  distanceNm: number,
  options: {
    customAirports?: Record<string, AirportMeta>;
    actualRefMinutes?: number;
    actualRefDirection?: 'SAME' | 'OPPOSITE';
    seedKey?: string;
  } = {}
): number {
  const custom = options.customAirports || {};
  const windBias = computeDirectionalWindBiasMinutes(originIcao, destIcao, distanceNm, custom);
  const baseMin = estimateMinutesFromNm(distanceNm);

  if (
    typeof options.actualRefMinutes === 'number' &&
    Number.isFinite(options.actualRefMinutes) &&
    options.actualRefMinutes >= 45 &&
    options.actualRefMinutes <= 1150
  ) {
    if (options.actualRefDirection === 'SAME') {
      // Same-direction next-day AI flight: anchor to recent actual flown duration + small deterministic +/-24m variance
      const h = options.seedKey ? fnv1a32(`act-var::${options.seedKey}`) : 0;
      const jitter = options.seedKey ? (h % 49) - 24 : 0; // -24..+24m (strictly within +/-30m band)
      return Math.max(50, Math.min(1150, Math.round(options.actualRefMinutes + jitter)));
    }
    if (options.actualRefDirection === 'OPPOSITE') {
      // Opposite-direction return leg: adjust outbound actual by net directional wind swing (returnBias - outboundBias)
      const outboundWindBias = computeDirectionalWindBiasMinutes(
        destIcao,
        originIcao,
        distanceNm,
        custom
      );
      const netWindSwing = Math.max(-70, Math.min(70, windBias - outboundWindBias));
      return Math.max(50, Math.min(1150, Math.round(options.actualRefMinutes + netWindSwing)));
    }
  }

  return Math.max(60, Math.min(1040, Math.round(baseMin + windBias)));
}

/**
 * Built-in 12 Multi-Leg Fifth-Freedom & Technical-Stop Corridor Definitions (P19 / DEC-018)
 * Covers all 4 operational families; never written into user's personal Route Book until flown.
 */
export const MULTI_LEG_CORRIDOR_DEFS: MultiLegChainDefinition[] = [
  // 1. Hong Kong <-> Oceania <-> South America (PAX 5th Freedom)
  {
    key: 'ml-nzaa-scel',
    category: 'OCEANIA_SA',
    viaIcao: 'NZAA',
    viaCity: '奥克兰',
    farIcao: 'SCEL',
    farCity: '圣地亚哥',
    region: '南美',
    occRegionLeg1: '大洋洲',
    occRegionLeg2: '拉美/南美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'A359', 'B77W'],
    weeklyFrequency: 3,
    waveHourLocal: 21.5,
    midTurnMin: 165,
  },
  {
    key: 'ml-yssy-scel',
    category: 'OCEANIA_SA',
    viaIcao: 'YSSY',
    viaCity: '悉尼',
    farIcao: 'SCEL',
    farCity: '圣地亚哥',
    region: '南美',
    occRegionLeg1: '大洋洲',
    occRegionLeg2: '拉美/南美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'A359', 'B77W'],
    weeklyFrequency: 2,
    waveHourLocal: 20.5,
    midTurnMin: 165,
  },
  // 2. Hong Kong <-> North America <-> South America (PAX & Cargo 5th Freedom)
  {
    key: 'ml-klax-sbgr',
    category: 'NA_SA',
    viaIcao: 'KLAX',
    viaCity: '洛杉矶',
    farIcao: 'SBGR',
    farCity: '圣保罗',
    region: '南美',
    occRegionLeg1: '北美',
    occRegionLeg2: '拉美/南美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'B77W'],
    weeklyFrequency: 3,
    waveHourLocal: 23.0,
    midTurnMin: 165,
  },
  {
    key: 'ml-kjfk-saez',
    category: 'NA_SA',
    viaIcao: 'KJFK',
    viaCity: '纽约肯尼迪',
    farIcao: 'SAEZ',
    farCity: '布宜诺斯艾利斯',
    region: '南美',
    occRegionLeg1: '北美',
    occRegionLeg2: '拉美/南美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'B77W'],
    weeklyFrequency: 2,
    waveHourLocal: 16.5,
    midTurnMin: 170,
  },
  // 3. Hong Kong <-> Europe (Central Asia Bypass) <-> South America (PAX 5th Freedom)
  {
    key: 'ml-lemd-sbgr',
    category: 'EUROPE_SA',
    viaIcao: 'LEMD',
    viaCity: '马德里',
    farIcao: 'SBGR',
    farCity: '圣保罗',
    region: '南美',
    occRegionLeg1: '欧洲',
    occRegionLeg2: '拉美/南美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'A359', 'B77W'],
    weeklyFrequency: 3,
    waveHourLocal: 0.5,
    midTurnMin: 165,
  },
  {
    key: 'ml-lfpg-saez',
    category: 'EUROPE_SA',
    viaIcao: 'LFPG',
    viaCity: '巴黎戴高乐',
    farIcao: 'SAEZ',
    farCity: '布宜诺斯艾利斯',
    region: '南美',
    occRegionLeg1: '欧洲',
    occRegionLeg2: '拉美/南美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'A359', 'B77W'],
    weeklyFrequency: 2,
    waveHourLocal: 23.75,
    midTurnMin: 165,
  },
  // 4. Hong Kong <-> Mainland China Tech Stop <-> Mexico City / Miami (PAX & Cargo)
  {
    key: 'ml-zbaa-mmmx',
    category: 'CHINA_AMERICAS',
    viaIcao: 'ZBAA',
    viaCity: '北京首都',
    farIcao: 'MMMX',
    farCity: '墨西哥城',
    region: '北美',
    occRegionLeg1: '中国大陆',
    occRegionLeg2: '拉美/南美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'A359', 'B77W'],
    weeklyFrequency: 2,
    waveHourLocal: 14.0,
    midTurnMin: 150,
  },
  {
    key: 'ml-zspd-mmmx',
    category: 'CHINA_AMERICAS',
    viaIcao: 'ZSPD',
    viaCity: '上海浦东',
    farIcao: 'MMMX',
    farCity: '墨西哥城',
    region: '北美',
    occRegionLeg1: '中国大陆',
    occRegionLeg2: '拉美/南美',
    isCargo: true,
    isFifthFreedom: true,
    preferredTypes: ['B748F'],
    weeklyFrequency: 3,
    waveHourLocal: 15.0,
    midTurnMin: 165,
  },
  {
    key: 'ml-zyhb-mmmx',
    category: 'CHINA_AMERICAS',
    viaIcao: 'ZYHB',
    viaCity: '哈尔滨太平',
    farIcao: 'MMMX',
    farCity: '墨西哥城',
    region: '北美',
    occRegionLeg1: '中国大陆',
    occRegionLeg2: '拉美/南美',
    isCargo: true,
    isFifthFreedom: true,
    preferredTypes: ['B748F'],
    weeklyFrequency: 2,
    waveHourLocal: 13.0,
    midTurnMin: 155,
  },
  {
    key: 'ml-zbaa-kmia',
    category: 'CHINA_AMERICAS',
    viaIcao: 'ZBAA',
    viaCity: '北京首都',
    farIcao: 'KMIA',
    farCity: '迈阿密',
    region: '北美',
    occRegionLeg1: '中国大陆',
    occRegionLeg2: '北美',
    isCargo: false,
    isFifthFreedom: true,
    preferredTypes: ['A35K', 'B77W'],
    weeklyFrequency: 2,
    waveHourLocal: 11.5,
    midTurnMin: 155,
  },
  {
    key: 'ml-zspd-kmia',
    category: 'CHINA_AMERICAS',
    viaIcao: 'ZSPD',
    viaCity: '上海浦东',
    farIcao: 'KMIA',
    farCity: '迈阿密',
    region: '北美',
    occRegionLeg1: '中国大陆',
    occRegionLeg2: '北美',
    isCargo: true,
    isFifthFreedom: true,
    preferredTypes: ['B748F'],
    weeklyFrequency: 3,
    waveHourLocal: 12.5,
    midTurnMin: 165,
  },
  {
    key: 'ml-zyhb-kmia',
    category: 'CHINA_AMERICAS',
    viaIcao: 'ZYHB',
    viaCity: '哈尔滨太平',
    farIcao: 'KMIA',
    farCity: '迈阿密',
    region: '北美',
    occRegionLeg1: '中国大陆',
    occRegionLeg2: '北美',
    isCargo: true,
    isFifthFreedom: true,
    preferredTypes: ['B748F'],
    weeklyFrequency: 2,
    waveHourLocal: 10.5,
    midTurnMin: 155,
  },
];

function mapRegionToOccRegion(region: Region): string {
  switch (region) {
    case '大中华':
      return '中国大陆';
    case '日韩':
      return '日韩港台';
    case '东南亚':
      return '东南亚';
    case '大洋洲':
      return '大洋洲';
    case '欧洲':
      return '欧洲';
    case '北美':
      return '北美';
    case '南美':
      return '拉美/南美';
    case '中东':
    case '非洲':
      return '中东/非洲';
    default:
      return '东南亚';
  }
}

// ============================================================================
// Cargo Backbone Hubs & Freelance Fallback Hubs
// ============================================================================

interface BackboneHubSpec {
  icao: string;
  city: string;
  region: Region;
  occRegion: string;
  weeklyFreq: number;
  waveHoursLocal: number[];
}

const CARGO_BACKBONE_HUBS: BackboneHubSpec[] = [
  // Asia / Regional Cargo Trunks (ideal for B744F & B748F)
  { icao: 'ZSPD', city: '上海浦东', region: '大中华', occRegion: '中国大陆', weeklyFreq: 7, waveHoursLocal: [1.5, 13.5] },
  { icao: 'RCTP', city: '台北桃园', region: '大中华', occRegion: '日韩港台', weeklyFreq: 7, waveHoursLocal: [2.5, 16.0] },
  { icao: 'RJAA', city: '东京成田', region: '日韩', occRegion: '日韩港台', weeklyFreq: 7, waveHoursLocal: [1.0, 15.0] },
  { icao: 'RKSI', city: '首尔仁川', region: '日韩', occRegion: '日韩港台', weeklyFreq: 7, waveHoursLocal: [3.0, 17.5] },
  { icao: 'WSSS', city: '新加坡', region: '东南亚', occRegion: '东南亚', weeklyFreq: 7, waveHoursLocal: [4.0, 19.0] },
  { icao: 'YSSY', city: '悉尼', region: '大洋洲', occRegion: '大洋洲', weeklyFreq: 6, waveHoursLocal: [0.75] },
  { icao: 'OMDB', city: '迪拜', region: '中东', occRegion: '中东/非洲', weeklyFreq: 7, waveHoursLocal: [0.5, 14.0] },
  { icao: 'VIDP', city: '新德里', region: '中东', occRegion: '中东/非洲', weeklyFreq: 7, waveHoursLocal: [2.0, 18.0] },
  { icao: 'VABB', city: '孟买', region: '中东', occRegion: '中东/非洲', weeklyFreq: 7, waveHoursLocal: [3.5, 20.5] },
  { icao: 'UAAA', city: '阿拉木图', region: '中东', occRegion: '中东/非洲', weeklyFreq: 6, waveHoursLocal: [5.0] },
  // Trans-Pacific & Americas Cargo Trunks (B748F + B744F to PANC)
  { icao: 'PANC', city: '安克雷奇', region: '北美', occRegion: '北美', weeklyFreq: 7, waveHoursLocal: [6.0, 18.5] },
  { icao: 'KORD', city: '芝加哥', region: '北美', occRegion: '北美', weeklyFreq: 6, waveHoursLocal: [14.5] },
  { icao: 'KLAX', city: '洛杉矶', region: '北美', occRegion: '北美', weeklyFreq: 7, waveHoursLocal: [16.5] },
  { icao: 'KJFK', city: '纽约肯尼迪', region: '北美', occRegion: '北美', weeklyFreq: 6, waveHoursLocal: [13.0] },
  { icao: 'KDFW', city: '达拉斯', region: '北美', occRegion: '北美', weeklyFreq: 6, waveHoursLocal: [15.5] },
  { icao: 'KATL', city: '亚特兰大', region: '北美', occRegion: '北美', weeklyFreq: 5, waveHoursLocal: [12.0] },
  { icao: 'KIAH', city: '休斯顿', region: '北美', occRegion: '北美', weeklyFreq: 5, waveHoursLocal: [14.0] },
  { icao: 'KMIA', city: '迈阿密', region: '北美', occRegion: '北美', weeklyFreq: 5, waveHoursLocal: [17.0] },
  { icao: 'MMMX', city: '墨西哥城', region: '北美', occRegion: '拉美/南美', weeklyFreq: 5, waveHoursLocal: [19.5] },
  // Europe Cargo Trunks (Central Asia Bypass)
  { icao: 'EDDF', city: '法兰克福', region: '欧洲', occRegion: '欧洲', weeklyFreq: 7, waveHoursLocal: [11.0, 23.5] },
  { icao: 'EHAM', city: '阿姆斯特丹', region: '欧洲', occRegion: '欧洲', weeklyFreq: 7, waveHoursLocal: [0.75, 12.5] },
  { icao: 'EBLG', city: '列日', region: '欧洲', occRegion: '欧洲', weeklyFreq: 6, waveHoursLocal: [22.0] },
  { icao: 'LIMC', city: '米兰马尔彭萨', region: '欧洲', occRegion: '欧洲', weeklyFreq: 6, waveHoursLocal: [23.0] },
  { icao: 'LFPG', city: '巴黎戴高乐', region: '欧洲', occRegion: '欧洲', weeklyFreq: 6, waveHoursLocal: [1.5] },
  { icao: 'EGLL', city: '伦敦希思罗', region: '欧洲', occRegion: '欧洲', weeklyFreq: 6, waveHoursLocal: [2.25] },
];

/**
 * High-Frequency Core Hub Wave Multipliers (P19.1)
 * Wave 0 ALWAYS keeps the exact core Seed Route flight number; waves 1..N use clean TIER2_EXTRA pairs.
 */
const CORE_HUB_EXTRA_WAVES: Record<string, number[]> = {
  RJAA: [1.25, 9.0, 14.5, 20.0],
  RJTT: [0.75, 8.5, 15.0, 23.0],
  RJBB: [1.5, 8.0, 12.5, 17.5],
  RKSI: [0.5, 7.75, 13.0, 18.5],
  WSSS: [1.0, 8.0, 12.0, 16.0, 20.5],
  VTBS: [0.25, 8.25, 12.25, 16.5, 21.0],
  WMKK: [1.25, 8.5, 14.0, 19.5],
  RPLL: [5.5, 9.5, 14.5, 20.0],
  VVNB: [5.25, 11.5, 17.75],
  VTSP: [0.5, 9.25, 15.5],
  WBKK: [0.75, 10.0, 16.25],
  RPVM: [5.0, 13.0],
  NZAA: [15.5, 21.5],
  CYVR: [11.5, 23.5],
  KSEA: [12.5, 23.0],
  LOWW: [0.5, 12.5],
  EIDW: [0.75],
  LTFM: [1.0, 13.5],
  LGAV: [1.5],
};

/**
 * Full CPA Mainline Background Hosted Network (P19.1 / DEC-019)
 * Strictly background CAREER-mode AI hosting & Timetable Bidding — NEVER written into user Route Book or Supabase!
 */
const CPA_BACKGROUND_MAINLINE_HUBS: Array<{
  icao: string;
  city: string;
  region: Region;
  occRegion: string;
  tier: FlightNumberTier;
  weeklyFreq: number;
  waveHoursLocal: number[];
}> = [
  // Taiwan & Mainland China High-Frequency Trunks (feeds A333 / B773 / A21N / B77W / A359, incl. dawn/red-eye bank)
  { icao: 'RCTP', city: '台北桃园', region: '大中华', occRegion: '日韩港台', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [5.5, 8.5, 12.0, 16.0, 20.5] },
  { icao: 'RCKH', city: '高雄', region: '大中华', occRegion: '日韩港台', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.75, 11.5, 17.25] },
  { icao: 'ZSPD', city: '上海浦东', region: '大中华', occRegion: '中国大陆', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [5.25, 9.0, 13.0, 17.0, 21.0] },
  { icao: 'ZSSS', city: '上海虹桥', region: '大中华', occRegion: '中国大陆', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [5.75, 12.0, 18.0] },
  { icao: 'ZBAA', city: '北京首都', region: '大中华', occRegion: '中国大陆', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [5.0, 10.0, 15.0, 20.0] },
  { icao: 'ZBAD', city: '北京大兴', region: '大中华', occRegion: '中国大陆', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [5.5, 13.0, 20.5] },
  { icao: 'ZUTF', city: '成都天府', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.25, 13.5, 20.25] },
  { icao: 'ZUCK', city: '重庆江北', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.5, 13.75, 20.75] },
  { icao: 'ZSHC', city: '杭州萧山', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.75, 13.0, 20.5] },
  { icao: 'ZSNJ', city: '南京禄口', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.5, 13.25, 20.0] },
  { icao: 'ZSAM', city: '厦门高崎', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.75, 14.5, 21.0] },
  { icao: 'ZSQD', city: '青岛胶东', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.25, 13.5, 20.25] },
  { icao: 'ZHHH', city: '武汉天河', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.5, 14.0, 20.5] },
  { icao: 'ZSFZ', city: '福州长乐', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [10.5, 20.75] },
  { icao: 'ZJSY', city: '三亚凤凰', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.75, 14.5, 21.25] },
  { icao: 'ZPPP', city: '昆明长水', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.25, 13.25, 20.0] },
  { icao: 'ZLXY', city: '西安咸阳', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.0, 13.5, 20.25] },
  { icao: 'ZGKL', city: '桂林两江', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [12.0] },
  { icao: 'ZPLJ', city: '丽江三义', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 6, waveHoursLocal: [11.5] },
  { icao: 'ZUGY', city: '贵阳龙洞堡', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [13.25] },
  { icao: 'ZYHB', city: '哈尔滨太平', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.0, 14.0] },
  { icao: 'ZWWW', city: '乌鲁木齐', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [0.5, 11.0] },
  { icao: 'ZBTJ', city: '天津滨海', region: '大中华', occRegion: '中国大陆', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.25, 18.0] },

  // JP / KR / SE Asia Additional Hubs (incl. red-eye returns arriving ~06:00 HKT)
  { icao: 'ROAH', city: '冲绳那霸', region: '日韩', occRegion: '日韩港台', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.5, 12.5] },
  { icao: 'RKPK', city: '釜山金海', region: '日韩', occRegion: '日韩港台', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [0.5, 12.5] },
  { icao: 'WMKP', city: '槟城', region: '东南亚', occRegion: '东南亚', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [0.25, 15.5] },
  { icao: 'WIII', city: '雅加达', region: '东南亚', occRegion: '东南亚', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.75, 9.5, 15.5, 20.5] },
  { icao: 'WADD', city: '巴厘岛', region: '东南亚', occRegion: '东南亚', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [1.0, 10.5, 19.75] },
  { icao: 'WARR', city: '泗水', region: '东南亚', occRegion: '东南亚', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [0.5, 13.75, 20.25] },
  { icao: 'VVTS', city: '胡志明市', region: '东南亚', occRegion: '东南亚', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [5.25, 12.5, 19.5] },
  { icao: 'VVDN', city: '岘港', region: '东南亚', occRegion: '东南亚', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.5, 13.5] },
  { icao: 'VDPP', city: '金边', region: '东南亚', occRegion: '东南亚', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [5.25, 16.5] },
  { icao: 'VRMM', city: '马累', region: '东南亚', occRegion: '中东/非洲', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [23.5, 17.0] },

  // Oceania / South Asia / Middle East / Africa Mainline Trunks (feeds A333 / B77W / A359 / A35K across 24h)
  { icao: 'YSSY', city: '悉尼', region: '大洋洲', occRegion: '大洋洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [9.0, 19.0, 23.75] },
  { icao: 'YMML', city: '墨尔本', region: '大洋洲', occRegion: '大洋洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [10.5, 19.5, 23.25] },
  { icao: 'YBBN', city: '布里斯班', region: '大洋洲', occRegion: '大洋洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [12.5, 22.75] },
  { icao: 'YPPH', city: '珀斯', region: '大洋洲', occRegion: '大洋洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [14.75, 23.5] },
  { icao: 'NZCH', city: '基督城', region: '大洋洲', occRegion: '大洋洲', tier: 'TIER2_EXTRA', weeklyFreq: 6, waveHoursLocal: [21.0] },
  { icao: 'VIDP', city: '新德里', region: '中东', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.5, 11.0, 18.0] },
  { icao: 'VABB', city: '孟买', region: '中东', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [1.0, 13.0, 20.25] },
  { icao: 'VOBL', city: '班加罗尔', region: '中东', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [22.0] },
  { icao: 'VGHS', city: '达卡', region: '中东', occRegion: '中东/非洲', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [21.75] },
  { icao: 'VCBI', city: '科伦坡', region: '中东', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [21.0] },
  { icao: 'VNKT', city: '加德满都', region: '中东', occRegion: '中东/非洲', tier: 'TIER3_REGIONAL', weeklyFreq: 7, waveHoursLocal: [22.5] },
  { icao: 'OMDB', city: '迪拜', region: '中东', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [1.5, 16.5] },
  { icao: 'OERK', city: '利雅得', region: '中东', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [1.0, 15.0] },
  { icao: 'OTHH', city: '多哈', region: '中东', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.75, 18.75] },
  { icao: 'FAOR', city: '约翰内斯堡', region: '非洲', occRegion: '中东/非洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [23.75] },

  // Europe & North America Flagship Trunks (wave 0 balanced across daytime/afternoon/night banks so 80 widebodies turn smoothly 24h)
  { icao: 'EGLL', city: '伦敦希思罗', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [8.75, 22.75, 13.5, 0.5] },
  { icao: 'EGCC', city: '曼彻斯特', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [13.25] },
  { icao: 'LFPG', city: '巴黎戴高乐', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [12.25, 0.25] },
  { icao: 'EDDF', city: '法兰克福', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [10.5, 23.5] },
  { icao: 'EDDM', city: '慕尼黑', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [14.0] },
  { icao: 'EHAM', city: '阿姆斯特丹', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [12.75, 0.75] },
  { icao: 'LIMC', city: '米兰马尔彭萨', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [15.5] },
  { icao: 'LIRF', city: '罗马菲乌米奇诺', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 6, waveHoursLocal: [11.75] },
  { icao: 'LEMD', city: '马德里', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.0] },
  { icao: 'LEBL', city: '巴塞罗那', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 6, waveHoursLocal: [17.25] },
  { icao: 'LSZH', city: '苏黎世', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [23.75] },
  { icao: 'EBBR', city: '布鲁塞尔', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 6, waveHoursLocal: [16.5] },
  { icao: 'KLAX', city: '洛杉矶', region: '北美', occRegion: '北美', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [11.75, 16.5, 23.25] },
  { icao: 'KSFO', city: '旧金山', region: '北美', occRegion: '北美', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [12.5, 19.5, 23.75] },
  { icao: 'KJFK', city: '纽约肯尼迪', region: '北美', occRegion: '北美', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [9.0, 16.0, 22.5] },
  { icao: 'KORD', city: '芝加哥', region: '北美', occRegion: '北美', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [11.5, 21.5] },
  { icao: 'CYYZ', city: '多伦多', region: '北美', occRegion: '北美', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [10.75, 19.0] },
];

const FREELANCE_FALLBACK_HUBS: Array<{ icao: string; city: string; region: Region }> = [
  { icao: 'EGLL', city: 'London Heathrow', region: '欧洲' },
  { icao: 'EDDF', city: 'Frankfurt', region: '欧洲' },
  { icao: 'LFPG', city: 'Paris CDG', region: '欧洲' },
  { icao: 'RJAA', city: 'Tokyo Narita', region: '日韩' },
  { icao: 'RKSI', city: 'Seoul Incheon', region: '日韩' },
  { icao: 'WSSS', city: 'Singapore', region: '东南亚' },
  { icao: 'OMDB', city: 'Dubai', region: '中东' },
  { icao: 'YSSY', city: 'Sydney', region: '大洋洲' },
  { icao: 'KLAX', city: 'Los Angeles', region: '北美' },
  { icao: 'KJFK', city: 'New York JFK', region: '北美' },
  { icao: 'CYVR', city: 'Vancouver', region: '北美' },
  { icao: 'VHHH', city: 'Hong Kong', region: '大中华' },
];

// ============================================================================
// Hub Offset & Wave Scheduling Helpers
// ============================================================================

function getHubUtcOffsetMinutes(
  hubIcao: string,
  refDateMs: number,
  customAirports: Record<string, AirportMeta>
): number {
  const parts = getAirportLocalParts(new Date(refDateMs), hubIcao, customAirports);
  const label = (parts.offsetLabel || 'UTC+0').toUpperCase();
  const match = label.match(/UTC([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 0;
  const sign = match[1] === '-' ? -1 : 1;
  const hrs = Number(match[2]) || 0;
  const mins = Number(match[3]) || 0;
  return sign * (hrs * 60 + mins);
}

function buildActiveDaysMask(weeklyFreq: number, seedHash: number): number[] {
  if (weeklyFreq >= 7) return [0, 1, 2, 3, 4, 5, 6];
  if (weeklyFreq === 6) {
    const offDay = seedHash % 7;
    return [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== offDay);
  }
  if (weeklyFreq === 5) {
    const start = seedHash % 7;
    const skipA = start;
    const skipB = (start + 3) % 7;
    return [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== skipA && d !== skipB);
  }
  if (weeklyFreq === 4) {
    const patterns = [
      [0, 2, 4, 6],
      [1, 3, 5, 6],
      [0, 1, 3, 5],
      [1, 2, 4, 6],
    ];
    return patterns[seedHash % patterns.length];
  }
  const patterns3 = [
    [1, 3, 5],
    [2, 4, 6],
    [0, 2, 5],
    [0, 3, 6],
  ];
  return patterns3[seedHash % patterns3.length];
}

function computePaxWaveConfig(
  eteMinutes: number,
  destIcao: string,
  tier?: FlightNumberTier
): { weeklyFreq: number; waveHoursLocal: number[]; activeDaysMask: number[] } {
  const h = fnv1a32(`wave::${destIcao}`);
  const minuteJitter = ((h % 12) * 5) / 60; // 0..55 min in 5-min steps

  if (eteMinutes <= 270) {
    // Short-haul regional (<= 4.5h): morning / midday / evening hub waves, 1-2x daily
    const isTier1Major = tier === 'TIER1_FLAGSHIP' || eteMinutes <= 220;
    if (isTier1Major) {
      // 2x daily: Morning wave (07:30-10:30 LT) + Evening wave (17:30-20:45 LT)
      const morningHr = 7.5 + ((h % 6) * 0.5) + (minuteJitter * 0.35);
      const eveningHr = 17.5 + (((h >>> 4) % 6) * 0.5) + (minuteJitter * 0.35);
      return {
        weeklyFreq: 14,
        waveHoursLocal: [
          Math.round(morningHr * 12) / 12,
          Math.round(eveningHr * 12) / 12,
        ],
        activeDaysMask: [0, 1, 2, 3, 4, 5, 6],
      };
    }
    // Tier 3 secondary regional: 1x daily in morning or midday/afternoon wave
    const slotBase = h % 3 === 0 ? 8.25 : h % 3 === 1 ? 12.25 : 15.25;
    return {
      weeklyFreq: 7,
      waveHoursLocal: [Math.round((slotBase + minuteJitter) * 12) / 12],
      activeDaysMask: [0, 1, 2, 3, 4, 5, 6],
    };
  }

  if (eteMinutes <= 540) {
    // Medium-haul / Oceania (4.5-9h): morning or late-night wave, daily
    const baseHr = h % 2 === 0 ? 9.5 + (h % 5) * 0.5 : 22.0 + (h % 4) * 0.5;
    return {
      weeklyFreq: 7,
      waveHoursLocal: [Math.round((baseHr + minuteJitter * 0.5) * 12) / 12],
      activeDaysMask: [0, 1, 2, 3, 4, 5, 6],
    };
  }

  // Long-haul / Ultra-long-haul (> 9h): Evenly balanced across 3 HKG banks (Morning, Afternoon/Evening, Late-Night)
  // so 80 widebodies turn continuously around the 24h clock with minimal midnight congestion.
  const bankSlot = h % 3;
  let baseHr: number;
  if (bankSlot === 0) {
    // Morning / Midday bank (07:30 - 13:30 LT)
    baseHr = 7.5 + ((h >>> 3) % 12) * 0.5;
  } else if (bankSlot === 1) {
    // Afternoon / Evening bank (14:00 - 20:00 LT)
    baseHr = 14.0 + ((h >>> 3) % 12) * 0.5;
  } else {
    // Late-Night / Red-Eye bank (20:30 - 02:30 LT)
    baseHr = 20.5 + ((h >>> 3) % 12) * 0.5;
  }
  const normalizedHr = Math.round(((baseHr + minuteJitter * 0.4) % 24) * 12) / 12;
  const weeklyFreq = h % 3 === 0 ? 7 : h % 3 === 1 ? 6 : 5;
  return {
    weeklyFreq,
    waveHoursLocal: [normalizedHr],
    activeDaysMask: buildActiveDaysMask(weeklyFreq, h),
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

function ensureSafePair(
  callsignPrefix: string,
  occRegion: string,
  destIcao: string,
  outRaw: string,
  inRaw: string,
  isCargo: boolean,
  usedNumbers: Set<string>,
  tier?: FlightNumberTier
): { outboundFlightNo: string; inboundFlightNo: string } {
  const outNorm = normalizeFlightNumber(outRaw);
  const inNorm = normalizeFlightNumber(inRaw);
  const outNum = extractFlightNumericPart(outNorm);
  const outInBand = isCargo
    ? outNum !== null &&
      ((outNum >= 1 && outNum <= 99) ||
        (outNum >= 2001 && outNum <= 2099) ||
        (outNum >= 3001 && outNum <= 3299))
    : true;

  if (
    outInBand &&
    isFlightNoSafeForDest(outNorm, 'ODD', destIcao) &&
    isFlightNoSafeForDest(inNorm, 'EVEN', destIcao) &&
    !usedNumbers.has(outNorm) &&
    !usedNumbers.has(inNorm)
  ) {
    usedNumbers.add(outNorm);
    usedNumbers.add(inNorm);
    return { outboundFlightNo: outNorm, inboundFlightNo: inNorm };
  }

  const pair = suggestSafeFlightPair(callsignPrefix, occRegion, [], {
    tier: isCargo ? 'TIER4_CARGO' : tier || 'TIER1_FLAGSHIP',
    excludeNumbers: usedNumbers,
  });
  usedNumbers.add(normalizeFlightNumber(pair.outboundFlightNo));
  usedNumbers.add(normalizeFlightNumber(pair.inboundFlightNo));
  return {
    outboundFlightNo: normalizeFlightNumber(pair.outboundFlightNo),
    inboundFlightNo: normalizeFlightNumber(pair.inboundFlightNo),
  };
}

// ============================================================================
// Route Pool Builder (100% Career Coverage, Zero Route-Book Pollution)
// ============================================================================

const ROUTE_POOL_CACHE = new Map<string, TimetableRouteTemplate[]>();
const MAX_ROUTE_POOL_CACHE = 16;

export function buildTimetableRoutePool(
  routes: RoutePair[],
  fleet: Aircraft[],
  profile: PilotProfile,
  customAirports: Record<string, AirportMeta>
): TimetableRouteTemplate[] {
  const airlineIcao = (profile.airlineIcao || 'CPA').toUpperCase();
  const callsignPrefix = (profile.callsignPrefix || 'CX').toUpperCase();
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const pilotMode = profile.pilotMode === 'FREELANCE' ? 'FREELANCE' : 'CAREER';
  const avoidRussianAirspace = profile.avoidRussianAirspace !== false;
  const hasFreighters = fleet.some(
    (ac) =>
      (ac.airlineIcao || airlineIcao).toUpperCase() === airlineIcao &&
      isCargoAircraftType(ac.type)
  );
  const customKeys = Object.keys(customAirports).length;
  const routesSig = fnv1a32(
    routes
      .map((r) => `${r.hubIcao}-${r.destIcao}-${r.outboundFlightNo}-${r.inboundFlightNo}-${r.source || ''}`)
      .join('|')
  );
  const poolCacheKey = `${airlineIcao}|${callsignPrefix}|${homeBase}|${pilotMode}|${
    avoidRussianAirspace ? 1 : 0
  }|${hasFreighters ? 1 : 0}|${customKeys}|${routes.length}:${routesSig}`;
  const cachedPool = ROUTE_POOL_CACHE.get(poolCacheKey);
  if (cachedPool) return cachedPool;

  const templates: TimetableRouteTemplate[] = [];
  const seenUndirectedPairs = new Set<string>();
  const usedFlightNos = new Set<string>();

  const makePairKey = (a: string, b: string, isCargo: boolean) => {
    const [x, y] = [a.toUpperCase(), b.toUpperCase()].sort();
    return `${x}--${y}::${isCargo ? 'C' : 'P'}`;
  };

  const preset = AIRLINE_PRESETS.find(
    (p) =>
      p.id === profile.activeAirlineId ||
      p.airlineIcao.toUpperCase() === airlineIcao
  );
  const coreSeedDests = new Set<string>(
    preset && preset.homeBase.toUpperCase() === homeBase
      ? preset.routes
          .filter((sr) => sr.hubIcao.toUpperCase() === homeBase)
          .map((sr) => sr.destIcao.toUpperCase())
      : []
  );
  const bgHubByIcao = new Map(
    CPA_BACKGROUND_MAINLINE_HUBS.map((h) => [h.icao.toUpperCase(), h])
  );

  // Count non-core personal routes to adapt long-haul frequency smartly for massive 140+ route books
  const personalLongHaulCount = routes.filter((r) => {
    const o = r.hubIcao.toUpperCase();
    const d = r.destIcao.toUpperCase();
    if (o === homeBase && coreSeedDests.has(d)) return false;
    const dist =
      r.distanceNm || calculateGreatCircleNm(o, d, customAirports) || 1800;
    const estMin = r.estMinutes || estimateMinutesFromNm(dist);
    return estMin > 450;
  }).length;

  const allocWavePairs = (
    count: number,
    firstPair: { outboundFlightNo: string; inboundFlightNo: string },
    occRegion: string,
    destIcao: string,
    isCargo: boolean,
    extraTier: FlightNumberTier
  ): Array<{ outbound: string; inbound: string }> => {
    const pairs: Array<{ outbound: string; inbound: string }> = [
      { outbound: firstPair.outboundFlightNo, inbound: firstPair.inboundFlightNo },
    ];
    for (let w = 1; w < count; w += 1) {
      const candidate = suggestSafeFlightPair(callsignPrefix, occRegion, [], {
        tier: isCargo ? 'TIER4_CARGO' : extraTier,
        destIcao,
        seedKey: `${destIcao}-w${w}`,
        excludeNumbers: usedFlightNos,
      });
      const o = normalizeFlightNumber(candidate.outboundFlightNo);
      const i = normalizeFlightNumber(candidate.inboundFlightNo);
      usedFlightNos.add(o);
      usedFlightNos.add(i);
      pairs.push({ outbound: o, inbound: i });
    }
    return pairs;
  };

  const registerPaxRoute = (r: RoutePair, inRouteBook: boolean) => {
    const orig = (r.hubIcao || homeBase).toUpperCase();
    const dest = r.destIcao.toUpperCase();
    if (!orig || !dest || orig === dest) return;
    const isRouteCargo = r.flightTier === 'TIER4_CARGO';
    const pairKey = makePairKey(orig, dest, isRouteCargo);
    if (seenUndirectedPairs.has(pairKey)) return;
    seenUndirectedPairs.add(pairKey);

    const isNonHomeBase = orig !== homeBase;
    const isBuiltInCore = !isNonHomeBase && coreSeedDests.has(dest);
    const isPersonalRoute = inRouteBook && !isBuiltInCore;

    const occRegion = mapRegionToOccRegion(r.region);
    const corridor = buildFlightCorridorPolyline(orig, dest, {
      avoidRussianAirspace,
      customAirports,
    });
    const baseDist =
      r.distanceNm || calculateGreatCircleNm(orig, dest, customAirports) || 1800;
    const dist = corridor.isBypass ? Math.max(baseDist, corridor.distanceNm) : baseDist;
    const baseEte = r.estMinutes || estimateMinutesFromNm(baseDist);
    const ete = corridor.isBypass
      ? Math.min(1060, Math.round(baseEte * Math.min(1.16, corridor.detourFactor)))
      : baseEte;
    const pair = ensureSafePair(
      callsignPrefix,
      occRegion,
      dest,
      r.outboundFlightNo,
      r.inboundFlightNo,
      isRouteCargo,
      usedFlightNos,
      r.flightTier
    );

    const baseWave = computePaxWaveConfig(ete, `${orig}-${dest}`, r.flightTier);
    const matchedBgHub =
      pilotMode === 'CAREER' && !isNonHomeBase && homeBase === 'VHHH' && airlineIcao === 'CPA'
        ? bgHubByIcao.get(dest)
        : undefined;
    const boostedHours =
      pilotMode === 'CAREER' && !isNonHomeBase && homeBase === 'VHHH'
        ? CORE_HUB_EXTRA_WAVES[dest] || matchedBgHub?.waveHoursLocal
        : undefined;

    let waveHoursLocal = boostedHours || baseWave.waveHoursLocal;
    let weeklyFreq = boostedHours
      ? Math.max(7, boostedHours.length * (matchedBgHub?.weeklyFreq || 7))
      : baseWave.weeklyFreq;
    let activeDaysMask = boostedHours
      ? matchedBgHub
        ? buildActiveDaysMask(matchedBgHub.weeklyFreq, fnv1a32(`bg-pax::${dest}`))
        : [0, 1, 2, 3, 4, 5, 6]
      : baseWave.activeDaysMask;

    // P19.4 / DEC-023: Boost direct passenger personal routes from 2-3x/wk up to 5-7x/wk.
    // High-value gateways (incl. HECA, KEWR, KLGA) & regional/medium routes always get 6-7x/wk;
    // long-haul routes get 5-7x/wk (eliminating silent 2-3x/wk downgrades).
    if (isPersonalRoute && !boostedHours) {
      const h = fnv1a32(`personal-freq::${orig}::${dest}`);
      const isGateway = HIGH_VALUE_DIRECT_GATEWAYS.has(dest);
      let targetFreq: number;
      if (isGateway) {
        targetFreq = isNonHomeBase ? 6 : ete <= 720 ? 7 : 6;
      } else if (ete <= 270) {
        targetFreq = isNonHomeBase ? 6 : 7;
      } else if (ete <= 450) {
        targetFreq = isNonHomeBase ? 5 : 6 + (h % 2); // 6-7x/wk
      } else if (ete <= 660) {
        targetFreq = isNonHomeBase ? 5 : 5 + (h % 2); // 5-6x/wk
      } else {
        targetFreq = personalLongHaulCount > 55 && isNonHomeBase ? 5 : 5 + (h % 2); // 5-6x/wk
      }
      waveHoursLocal = [waveHoursLocal[0]];
      weeklyFreq = targetFreq;
      activeDaysMask = buildActiveDaysMask(targetFreq, h);
    }

    const wavePairs = allocWavePairs(
      waveHoursLocal.length,
      pair,
      occRegion,
      dest,
      isRouteCargo,
      isRouteCargo ? 'TIER4_CARGO' : 'TIER2_EXTRA'
    );

    templates.push({
      key: `${isRouteCargo ? 'cargo' : 'pax'}-${orig}-${dest}`,
      hubIcao: orig,
      hubCity: getPreferredZhCity(orig, resolveAirportMeta(orig, customAirports).city),
      destIcao: dest,
      destCity: getPreferredZhCity(dest, r.city || resolveAirportMeta(dest, customAirports).city),
      region: r.region,
      occRegion,
      distanceNm: dist,
      eteMinutes: ete,
      outboundFlightNo: pair.outboundFlightNo,
      inboundFlightNo: pair.inboundFlightNo,
      extraOutboundFlightNo: wavePairs[1]?.outbound,
      extraInboundFlightNo: wavePairs[1]?.inbound,
      wavePairs,
      isCargo: isRouteCargo,
      inRouteBook,
      isPersonalRoute,
      isNonHomeBase,
      isBackgroundBoost: false,
      routeId: inRouteBook ? r.id : undefined,
      flightTier: r.flightTier || (isRouteCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP'),
      opsRestriction: r.opsRestriction,
      weeklyFrequency: weeklyFreq,
      waveHoursLocal,
      activeDaysMask,
      corridorLabelZh: corridor.isBypass ? corridor.corridorLabelZh : undefined,
      corridorLabelEn: corridor.isBypass ? corridor.corridorLabelEn : undefined,
    });
  };

  // 1. ALL user Route Book routes (homeBase AND non-homeBase; personal routes win flight-number priority & are NEVER modified)
  // Register homeBase routes first, then non-homeBase routes
  for (const r of routes) {
    if (r.hubIcao.toUpperCase() === homeBase) {
      registerPaxRoute(r, true);
    }
  }
  for (const r of routes) {
    if (r.hubIcao.toUpperCase() !== homeBase) {
      registerPaxRoute(r, true);
    }
  }

  // 2. Career mode: transparently backfill missing built-in core airline routes (inRouteBook = false, NEVER persisted)
  if (pilotMode === 'CAREER') {
    if (preset && preset.homeBase.toUpperCase() === homeBase) {
      for (const sr of preset.routes) {
        if (sr.hubIcao.toUpperCase() === homeBase) {
          registerPaxRoute(sr, false);
        }
      }
    }

    // 2B. P19.1 Full Mainline High-Utilization Background Hosted Network (CAREER VHHH/CPA only; NEVER persisted to Route Book)
    if (homeBase === 'VHHH' && airlineIcao === 'CPA') {
      for (const hub of CPA_BACKGROUND_MAINLINE_HUBS) {
        if (hub.icao === homeBase) continue;
        const pk = makePairKey(homeBase, hub.icao, false);
        if (seenUndirectedPairs.has(pk)) continue;
        seenUndirectedPairs.add(pk);
        const corridor = buildFlightCorridorPolyline(homeBase, hub.icao, {
          avoidRussianAirspace,
          customAirports,
        });
        const dist =
          corridor.distanceNm ||
          calculateGreatCircleNm(homeBase, hub.icao, customAirports) ||
          1500;
        const ete = estimateMinutesFromNm(dist);
        const firstPair = suggestSafeFlightPair(callsignPrefix, hub.occRegion, [], {
          tier: hub.tier,
          destIcao: hub.icao,
          seedKey: `bg-${hub.icao}-0`,
          excludeNumbers: usedFlightNos,
        });
        const normFirst = {
          outboundFlightNo: normalizeFlightNumber(firstPair.outboundFlightNo),
          inboundFlightNo: normalizeFlightNumber(firstPair.inboundFlightNo),
        };
        usedFlightNos.add(normFirst.outboundFlightNo);
        usedFlightNos.add(normFirst.inboundFlightNo);

        const wavePairs = allocWavePairs(
          hub.waveHoursLocal.length,
          normFirst,
          hub.occRegion,
          hub.icao,
          false,
          hub.tier
        );
        const h = fnv1a32(`bg-pax::${hub.icao}`);
        templates.push({
          key: `pax-bg-${homeBase}-${hub.icao}`,
          hubIcao: homeBase,
          hubCity: getPreferredZhCity(homeBase, resolveAirportMeta(homeBase, customAirports).city),
          destIcao: hub.icao,
          destCity: getPreferredZhCity(
            hub.icao,
            hub.city || resolveAirportMeta(hub.icao, customAirports).city
          ),
          region: hub.region,
          occRegion: hub.occRegion,
          distanceNm: dist,
          eteMinutes: ete,
          outboundFlightNo: normFirst.outboundFlightNo,
          inboundFlightNo: normFirst.inboundFlightNo,
          extraOutboundFlightNo: wavePairs[1]?.outbound,
          extraInboundFlightNo: wavePairs[1]?.inbound,
          wavePairs,
          isCargo: false,
          inRouteBook: false,
          isPersonalRoute: false,
          isNonHomeBase: false,
          isBackgroundBoost: true,
          flightTier: hub.tier,
          weeklyFrequency: hub.weeklyFreq * hub.waveHoursLocal.length,
          waveHoursLocal: hub.waveHoursLocal,
          activeDaysMask: buildActiveDaysMask(hub.weeklyFreq, h),
          corridorLabelZh: corridor.isBypass ? corridor.corridorLabelZh : undefined,
          corridorLabelEn: corridor.isBypass ? corridor.corridorLabelEn : undefined,
        });
      }
    }
  } else if (templates.length < 6) {
    // Freelance mode with empty/small Route Book: generate lightweight dynamic fallback routes around user's hub
    for (const fb of FREELANCE_FALLBACK_HUBS) {
      if (fb.icao === homeBase) continue;
      const pk = makePairKey(homeBase, fb.icao, false);
      if (seenUndirectedPairs.has(pk)) continue;
      seenUndirectedPairs.add(pk);
      const dist = calculateGreatCircleNm(homeBase, fb.icao, customAirports) || 2200;
      const ete = estimateMinutesFromNm(dist);
      const occRegion = mapRegionToOccRegion(fb.region);
      const pair = suggestSafeFlightPair(callsignPrefix, occRegion, [], {
        tier: ete >= 480 ? 'TIER1_FLAGSHIP' : 'TIER3_REGIONAL',
        excludeNumbers: usedFlightNos,
      });
      usedFlightNos.add(normalizeFlightNumber(pair.outboundFlightNo));
      usedFlightNos.add(normalizeFlightNumber(pair.inboundFlightNo));
      const wave = computePaxWaveConfig(ete, fb.icao, ete >= 480 ? 'TIER1_FLAGSHIP' : 'TIER3_REGIONAL');
      templates.push({
        key: `pax-fl-${homeBase}-${fb.icao}`,
        hubIcao: homeBase,
        hubCity: getPreferredZhCity(homeBase, resolveAirportMeta(homeBase, customAirports).city),
        destIcao: fb.icao,
        destCity: getPreferredZhCity(
          fb.icao,
          resolveAirportMeta(fb.icao, customAirports).city || fb.city
        ),
        region: fb.region,
        occRegion,
        distanceNm: dist,
        eteMinutes: ete,
        outboundFlightNo: normalizeFlightNumber(pair.outboundFlightNo),
        inboundFlightNo: normalizeFlightNumber(pair.inboundFlightNo),
        isCargo: false,
        inRouteBook: false,
        isPersonalRoute: false,
        isNonHomeBase: false,
        flightTier: ete >= 480 ? 'TIER1_FLAGSHIP' : 'TIER3_REGIONAL',
        weeklyFrequency: wave.weeklyFreq,
        waveHoursLocal: wave.waveHoursLocal,
        activeDaysMask: wave.activeDaysMask,
      });
    }
  }

  // 3. Dedicated Cargo Backbone Pool (whenever the fleet contains any freighter aircraft)
  if (hasFreighters) {
    for (const hub of CARGO_BACKBONE_HUBS) {
      if (hub.icao === homeBase) continue;
      const cpk = makePairKey(homeBase, hub.icao, true);
      if (seenUndirectedPairs.has(cpk)) continue;
      seenUndirectedPairs.add(cpk);
      const corridor = buildFlightCorridorPolyline(homeBase, hub.icao, {
        avoidRussianAirspace,
        customAirports,
      });
      const dist =
        corridor.distanceNm ||
        calculateGreatCircleNm(homeBase, hub.icao, customAirports) ||
        2800;
      const ete = estimateMinutesFromNm(dist);
      const pair = suggestSafeFlightPair(callsignPrefix, hub.occRegion, [], {
        tier: 'TIER4_CARGO',
        destIcao: hub.icao,
        seedKey: `cargo-${hub.icao}-0`,
        excludeNumbers: usedFlightNos,
      });
      const normFirst = {
        outboundFlightNo: normalizeFlightNumber(pair.outboundFlightNo),
        inboundFlightNo: normalizeFlightNumber(pair.inboundFlightNo),
      };
      usedFlightNos.add(normFirst.outboundFlightNo);
      usedFlightNos.add(normFirst.inboundFlightNo);

      const wavePairs = allocWavePairs(
        hub.waveHoursLocal.length,
        normFirst,
        hub.occRegion,
        hub.icao,
        true,
        'TIER4_CARGO'
      );

      const h = fnv1a32(`cargo-wave::${hub.icao}`);
      templates.push({
        key: `cargo-${homeBase}-${hub.icao}`,
        hubIcao: homeBase,
        hubCity: getPreferredZhCity(homeBase, resolveAirportMeta(homeBase, customAirports).city),
        destIcao: hub.icao,
        destCity: getPreferredZhCity(
          hub.icao,
          hub.city || resolveAirportMeta(hub.icao, customAirports).city
        ),
        region: hub.region,
        occRegion: hub.occRegion,
        distanceNm: dist,
        eteMinutes: ete,
        outboundFlightNo: normFirst.outboundFlightNo,
        inboundFlightNo: normFirst.inboundFlightNo,
        extraOutboundFlightNo: wavePairs[1]?.outbound,
        extraInboundFlightNo: wavePairs[1]?.inbound,
        wavePairs,
        isCargo: true,
        inRouteBook: false,
        flightTier: 'TIER4_CARGO',
        weeklyFrequency: hub.weeklyFreq * hub.waveHoursLocal.length,
        waveHoursLocal: hub.waveHoursLocal,
        activeDaysMask: buildActiveDaysMask(hub.weeklyFreq, h),
        corridorLabelZh: corridor.isBypass ? corridor.corridorLabelZh : undefined,
        corridorLabelEn: corridor.isBypass ? corridor.corridorLabelEn : undefined,
      });
    }
  }

  if (ROUTE_POOL_CACHE.size >= MAX_ROUTE_POOL_CACHE) {
    const oldest = ROUTE_POOL_CACHE.keys().next().value;
    if (oldest) ROUTE_POOL_CACHE.delete(oldest);
  }
  ROUTE_POOL_CACHE.set(poolCacheKey, templates);
  return templates;
}

// ============================================================================
// Periodic Maintenance Selection (5%-8% Weekly Rotation)
// ============================================================================

export function computeMaintenanceRegistrations(
  airlineFleet: Aircraft[],
  simNowMs: number
): Set<string> {
  const result = new Set<string>();
  if (airlineFleet.length < 8) return result;

  // Target ~6.5% (for 181 aircraft -> 12 aircraft = 6.63%, strictly inside 5%-8%)
  const targetCount = Math.max(
    1,
    Math.min(
      Math.floor(airlineFleet.length * 0.08),
      Math.round(airlineFleet.length * 0.066)
    )
  );
  const weekIndex = Math.floor(simNowMs / (7 * 86_400_000));

  // Score each aircraft deterministically for this week so maintenance rotates cleanly every week across all types
  const scored = airlineFleet
    .map((ac) => ({
      reg: ac.registration.toUpperCase(),
      type: ac.type.toUpperCase(),
      score: fnv1a32(`maint-week-${weekIndex}::${ac.registration.toUpperCase()}`),
    }))
    .sort((a, b) => a.score - b.score || a.reg.localeCompare(b.reg));

  // Ensure diverse type spread (at most ceil(typeCount * 0.12) per type, min 1 if type >= 6)
  const typeTotals: Record<string, number> = {};
  for (const ac of airlineFleet) {
    const tp = ac.type.toUpperCase();
    typeTotals[tp] = (typeTotals[tp] || 0) + 1;
  }
  const typePicked: Record<string, number> = {};

  for (const item of scored) {
    if (result.size >= targetCount) break;
    const cap = Math.max(1, Math.ceil((typeTotals[item.type] || 1) * 0.12));
    if ((typePicked[item.type] || 0) >= cap) continue;
    result.add(item.reg);
    typePicked[item.type] = (typePicked[item.type] || 0) + 1;
  }

  return result;
}

// ============================================================================
// Deterministic Slot ID & Outstation Turnaround Helper
// ============================================================================

export function makeTimetableSlotId(
  airlineIcao: string,
  originIcao: string,
  destIcao: string,
  flightNo: string,
  etdMs: number
): string {
  const bucketMin = Math.floor(etdMs / 60_000);
  return `${airlineIcao.toUpperCase()}:${originIcao.toUpperCase()}:${destIcao.toUpperCase()}:${normalizeFlightNumber(
    flightNo
  )}:${bucketMin}`;
}

/**
 * Range-Tiered Aircraft Selection Pools (P19.4 / DEC-023):
 * - Short-haul (<= 4.5h): strictly prefers A21N -> B773 -> A333; widebody A359/B77W/A35K only if regional pool is 100% saturated.
 * - Medium-haul (4.5-7.5h): prefers A333 -> B773 (<= 3,750 NM) -> A359; overflow B77W/A35K.
 * - Long / ULH (> 7.5h): strictly A359 / A35K / B77W (100% long-haul widebody).
 * - Cargo: strictly B748F / B744F (TIER4_CARGO).
 */
function getTypeTiersForTemplate(tpl: TimetableRouteTemplate): {
  primaryTypes: string[];
  overflowTypes: string[];
} {
  if (tpl.isCargo) {
    if (tpl.eteMinutes <= 560) return { primaryTypes: ['B744F', 'B748F'], overflowTypes: [] };
    if (tpl.eteMinutes <= 840) return { primaryTypes: ['B748F', 'B744F'], overflowTypes: [] };
    return { primaryTypes: ['B748F'], overflowTypes: [] };
  }
  if (tpl.eteMinutes <= 270) {
    return {
      primaryTypes: ['A21N', 'B773', 'A333'],
      overflowTypes: ['A359', 'B77W', 'A35K'],
    };
  }
  if (tpl.eteMinutes <= 450) {
    const canUseB773 = tpl.distanceNm <= 3750;
    return {
      primaryTypes: canUseB773 ? ['A333', 'B773', 'A359'] : ['A333', 'A359'],
      overflowTypes: ['B77W', 'A35K'],
    };
  }
  if (tpl.eteMinutes <= 660) {
    return {
      primaryTypes: ['A359', 'B77W', 'A35K'],
      overflowTypes: [],
    };
  }
  return {
    primaryTypes: ['A35K', 'A359', 'B77W'],
    overflowTypes: [],
  };
}

function getPreferredTypesForTemplate(tpl: TimetableRouteTemplate): string[] {
  return getTypeTiersForTemplate(tpl).primaryTypes;
}

function getTurnaroundMinutesForTemplate(tpl: TimetableRouteTemplate): {
  outTurnMin: number;
  baseTurnMin: number;
} {
  if (tpl.isCargo) {
    return tpl.eteMinutes > 540
      ? { outTurnMin: 210, baseTurnMin: 180 }
      : { outTurnMin: 150, baseTurnMin: 150 };
  }
  if (tpl.eteMinutes <= 240) {
    return { outTurnMin: 75, baseTurnMin: 90 };
  }
  if (tpl.eteMinutes <= 480) {
    return { outTurnMin: 110, baseTurnMin: 120 };
  }
  // Keep outTurnMin = 180 (preserves exact published return ETDs) while tightening AI base turn to 150m
  return { outTurnMin: 180, baseTurnMin: 150 };
}

function formatShortUtcHm(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}Z`;
}

// ============================================================================
// Minute-Keyed LRU Cache
// ============================================================================

const TIMETABLE_CACHE = new Map<string, AirlineTimetableSnapshot>();
const MAX_CACHE_ENTRIES = 16;

function buildTimetableCacheKey(
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  logs: FlightLogEntry[],
  routes: RoutePair[],
  profile: PilotProfile,
  minuteBucket: number
): string {
  const airline = (profile.airlineIcao || 'CPA').toUpperCase();
  const base = (profile.homeBase || 'VHHH').toUpperCase();
  const mode = profile.pilotMode === 'FREELANCE' ? 'FL' : 'CR';
  const avoidRu = profile.avoidRussianAirspace !== false ? 'NRU' : 'GC';
  const activeKey = dispatches
    .filter((d) => d.status !== 'COMPLETED')
    .map((d) => {
      const legsKey =
        d.missionPattern === 'MULTI_LEG' && d.legs?.length
          ? `ML[${d.currentLegIndex ?? 0}:${d.legs
              .map(
                (l) =>
                  `${l.flightNumber}:${l.status}:${l.aircraftReg}:${l.scheduledSlotId || ''}:${l.atdUtc || l.scheduledEtdUtc}`
              )
              .join(',')}]`
          : '';
      return `${d.id}:${d.status}:${d.aircraftReg}:${d.outbound?.aircraftReg || ''}:${
        d.inbound?.aircraftReg || ''
      }:${d.outbound?.flightNo || ''}:${d.inbound?.flightNo || ''}:${
        d.scheduledSlotId || ''
      }:${d.scheduledInboundSlotId || ''}:${d.outbound?.etdUtc || ''}:${
        d.outbound?.ataUtc || ''
      }:${d.inbound?.etdUtc || ''}:${legsKey}`;
    })
    .join('|');
  const routeKey = `${routes.length}:${fnv1a32(
    routes
      .map((r) => `${r.hubIcao}-${r.destIcao}-${r.outboundFlightNo}-${r.inboundFlightNo}`)
      .join('|')
  )}`;
  const lastLog = logs[0];
  const logKey = `${logs.length}:${lastLog?.id || ''}:${lastLog?.ataUtc || ''}:${
    lastLog?.aircraftReg || ''
  }`;
  const fleetKey = `${fleet.length}:${fleet[0]?.registration || ''}:${
    fleet[fleet.length - 1]?.registration || ''
  }`;
  return `${minuteBucket}::${airline}::${base}::${mode}::${avoidRu}::${fleetKey}::${routeKey}::${activeKey}::${logKey}`;
}

export function clearTimetableCache(): void {
  TIMETABLE_CACHE.clear();
  ROUTE_POOL_CACHE.clear();
}

// ============================================================================
// Main Timetable Computation Engine
// ============================================================================

interface BusyInterval {
  startMs: number;
  endMs: number;
}

function hasIntervalOverlap(
  intervals: BusyInterval[],
  startMs: number,
  endMs: number
): boolean {
  for (const iv of intervals) {
    if (startMs < iv.endMs && endMs > iv.startMs) return true;
  }
  return false;
}

export function buildAirlineTimetable(
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  logs: FlightLogEntry[],
  routes: RoutePair[],
  profile: PilotProfile,
  simNowMs: number,
  customAirports: Record<string, AirportMeta> = {}
): AirlineTimetableSnapshot {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const minuteBucket = Math.floor(simNowMs / 60_000);
  const cacheKey = buildTimetableCacheKey(
    fleet,
    dispatches,
    logs,
    routes,
    profile,
    minuteBucket
  );
  const cached = TIMETABLE_CACHE.get(cacheKey);
  if (cached) {
    const out: AirlineTimetableSnapshot = {
      ...cached,
      simNowMs,
      cacheHit: true,
      computeMs: 0,
    };
    Object.defineProperties(out, {
      cacheHit: { value: true, enumerable: false, configurable: true },
      computeMs: { value: 0, enumerable: false, configurable: true },
    });
    return out;
  }

  const airlineIcao = (profile.airlineIcao || 'CPA').toUpperCase();
  const callsignPrefix = (profile.callsignPrefix || 'CX').toUpperCase();
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const homeCity = getPreferredZhCity(homeBase, resolveAirportMeta(homeBase, customAirports).city);
  const pilotMode = profile.pilotMode === 'FREELANCE' ? 'FREELANCE' : 'CAREER';
  const crewAllocator = createAiCrewAllocator(airlineIcao);

  const airlineFleet = fleet.filter(
    (ac) => (ac.airlineIcao || airlineIcao).toUpperCase() === airlineIcao
  );

  // 1. Build full route pool (user Route Book + Career built-in backfill + Cargo backbone)
  const routePool = buildTimetableRoutePool(routes, airlineFleet, profile, customAirports);

  // 2. Weekly rotating maintenance pool (5%-8% of airline fleet)
  const maintenanceRegs = computeMaintenanceRegistrations(airlineFleet, simNowMs);

  // Hub local offset for operating-day flight number exclusivity & fixed local waves
  const hubOffsetMin = getHubUtcOffsetMinutes(homeBase, simNowMs, customAirports);
  const hubOffsetMs = hubOffsetMin * 60_000;
  const opDayKey = (utcMs: number, fltNo: string) =>
    `${getOperatingDayKey(utcMs, hubOffsetMs)}::${normalizeFlightNumber(fltNo)}`;

  // 3. Index active user tasks, claimed slot locks & global per-operating-day flight exclusivity
  const activeDispatches = dispatches.filter((d) => d.status !== 'COMPLETED');
  const claimedSlotToTask = new Map<string, DispatchTask>();
  const userLockedFlightDays = new Map<string, DispatchTask>();
  const userLoggedFlightDays = new Set<string>();
  const aiOccupiedFlightDays = new Set<string>();
  const hardUserBusyRegs = new Set<string>();
  const tailBusyIntervals = new Map<string, BusyInterval[]>();

  const addBusy = (reg: string, startMs: number, endMs: number) => {
    const key = reg.toUpperCase();
    const list = tailBusyIntervals.get(key) || [];
    list.push({ startMs, endMs });
    tailBusyIntervals.set(key, list);
  };

  for (const task of activeDispatches) {
    if (task.scheduledSlotId) claimedSlotToTask.set(task.scheduledSlotId, task);
    if (task.scheduledInboundSlotId) claimedSlotToTask.set(task.scheduledInboundSlotId, task);

    // P19 Full-Chain Per-Operating-Day Flight Number & Slot Exclusivity for MULTI_LEG tasks
    if (task.missionPattern === 'MULTI_LEG' && task.legs && task.legs.length > 0) {
      for (const leg of task.legs) {
        if (leg.scheduledSlotId) claimedSlotToTask.set(leg.scheduledSlotId, task);
        const legStartMs = new Date(
          leg.atdUtc || leg.scheduledEtdUtc || task.createdAtUtc
        ).getTime();
        const legEndMs = new Date(
          leg.ataUtc || leg.scheduledEtaUtc || new Date(legStartMs + 6 * 3600_000).toISOString()
        ).getTime();
        if (leg.flightNumber && Number.isFinite(legStartMs)) {
          userLockedFlightDays.set(opDayKey(legStartMs, leg.flightNumber), task);
        }
        if (leg.flightNumber && leg.ataUtc) {
          const ataMs = new Date(leg.ataUtc).getTime();
          if (Number.isFinite(ataMs)) {
            userLockedFlightDays.set(opDayKey(ataMs, leg.flightNumber), task);
          }
        }
        if (leg.flightNumber && leg.status === 'IN_FLIGHT') {
          userLockedFlightDays.set(opDayKey(simNowMs, leg.flightNumber), task);
        }
        if (leg.aircraftReg && Number.isFinite(legStartMs) && Number.isFinite(legEndMs)) {
          const rUpper = leg.aircraftReg.toUpperCase();
          const isCurrentOrActive =
            leg.status === 'IN_FLIGHT' ||
            (leg.legIndex === (task.currentLegIndex ?? 0) &&
              (task.status === 'OUTBOUND' ||
                task.status === 'TURNAROUND' ||
                task.status === 'INBOUND' ||
                legStartMs <= simNowMs + 2 * 3600_000));
          if (isCurrentOrActive) hardUserBusyRegs.add(rUpper);
          addBusy(rUpper, legStartMs - 90 * 60_000, legEndMs + 90 * 60_000);
        }
      }
    }

    // Per-operating-day flight number exclusivity for ALL user active/scheduled/turnaround legs
    if (task.outbound?.flightNo) {
      const outStartMs = new Date(
        task.outbound.atdUtc || task.outbound.etdUtc || task.createdAtUtc
      ).getTime();
      if (Number.isFinite(outStartMs)) {
        userLockedFlightDays.set(opDayKey(outStartMs, task.outbound.flightNo), task);
      }
      if (task.outbound.ataUtc) {
        const outAtaMs = new Date(task.outbound.ataUtc).getTime();
        if (Number.isFinite(outAtaMs)) {
          userLockedFlightDays.set(opDayKey(outAtaMs, task.outbound.flightNo), task);
        }
      }
      if (task.status === 'OUTBOUND' || task.status === 'TURNAROUND') {
        userLockedFlightDays.set(opDayKey(simNowMs, task.outbound.flightNo), task);
      }
    }
    if (task.inbound?.flightNo) {
      const inStartMs = new Date(
        task.inbound.atdUtc || task.inbound.etdUtc || task.createdAtUtc
      ).getTime();
      if (Number.isFinite(inStartMs)) {
        userLockedFlightDays.set(opDayKey(inStartMs, task.inbound.flightNo), task);
      }
      if (task.status === 'INBOUND') {
        userLockedFlightDays.set(opDayKey(simNowMs, task.inbound.flightNo), task);
      }
    }

    // Single-Leg Active Tail Lock (P19.1 / DEC-019): NEVER lock completed outbound tail after overnight swap or during INBOUND!
    const occupiedReg = getOccupiedAircraftRegForTask(task, simNowMs);
    if (occupiedReg) {
      hardUserBusyRegs.add(occupiedReg);
    }

    // Reserve only non-completed leg windows in tailBusyIntervals so AI never double-books the active/upcoming tail
    if (task.missionPattern !== 'MULTI_LEG') {
      const reserveLegWindow = (leg?: DispatchTask['outbound']) => {
        if (!leg || leg.ataUtc) return;
        const r = (leg.aircraftReg || task.aircraftReg || '').trim().toUpperCase();
        if (!r) return;
        const sMs = Date.parse(leg.atdUtc || leg.etdUtc || task.createdAtUtc);
        const eMs = Date.parse(
          leg.etaUtc || new Date(sMs + 6 * 3600_000).toISOString()
        );
        if (Number.isFinite(sMs) && Number.isFinite(eMs)) {
          addBusy(r, sMs - 90 * 60_000, Math.max(eMs, sMs + 120 * 60_000) + 90 * 60_000);
        }
      };
      if (task.status === 'SCHEDULED' || task.status === 'OUTBOUND') {
        reserveLegWindow(task.outbound);
        reserveLegWindow(task.inbound);
      } else {
        // TURNAROUND or INBOUND -> outbound already completed & archived (governed by Logbook cooldown); reserve inbound only
        reserveLegWindow(task.inbound);
      }
    }
  }

  // 4. Respect user Logbook intervals, per-day flight locks, 2.5h cooldown & outstation recovery (Sim Time rewind safe)
  const recoveryLegsByReg: Record<string, ScheduledFlightSlot[]> = {};
  const logsByReg = new Map<string, FlightLogEntry[]>();
  const actualDurationByDir = new Map<string, { minutes: number; ataMs: number }>();

  const recordActualDuration = (dep: string, arr: string, mins: number | undefined, ataMs: number) => {
    if (!dep || !arr || !Number.isFinite(mins) || !mins || mins < 45 || mins > 1150) return;
    if (!Number.isFinite(ataMs) || ataMs > simNowMs) return;
    const key = `${dep.toUpperCase()}->${arr.toUpperCase()}`;
    const prev = actualDurationByDir.get(key);
    if (!prev || ataMs >= prev.ataMs) {
      actualDurationByDir.set(key, { minutes: Math.round(mins), ataMs });
    }
  };

  for (const task of activeDispatches) {
    if (task.outbound?.ataUtc && task.outbound.flightMinutes) {
      recordActualDuration(
        task.outbound.depIcao,
        task.outbound.arrIcao,
        task.outbound.flightMinutes,
        Date.parse(task.outbound.ataUtc)
      );
    }
  }

  for (const log of logs) {
    const key = log.aircraftReg.toUpperCase();
    const arr = logsByReg.get(key) || [];
    arr.push(log);
    logsByReg.set(key, arr);

    // Only lock flight numbers from logs that occurred at or before simNowMs (rewind-safe!)
    const logAtdMs = new Date(log.atdUtc).getTime();
    const logAtaMs = new Date(log.ataUtc || log.atdUtc).getTime();
    if (Number.isFinite(logAtdMs) && logAtdMs <= simNowMs && log.flightNo) {
      userLoggedFlightDays.add(opDayKey(logAtdMs, log.flightNo));
      if (Number.isFinite(logAtaMs) && logAtaMs <= simNowMs) {
        userLoggedFlightDays.add(opDayKey(logAtaMs, log.flightNo));
        recordActualDuration(log.depIcao, log.arrIcao, log.durationMinutes, logAtaMs);
      }
    }
  }

  const COOLDOWN_MS = 150 * 60_000; // 2.5h
  const windowStartMs = simNowMs - 48 * 3600_000;
  const windowEndMs = simNowMs + 72 * 3600_000;

  for (const ac of airlineFleet) {
    const regUpper = ac.registration.toUpperCase();
    const acLogs = logsByReg.get(regUpper) || [];
    let latestPastLog: { log: FlightLogEntry; atdMs: number; ataMs: number } | null = null;

    for (const l of acLogs) {
      const atdMs = new Date(l.atdUtc).getTime();
      const ataMs = new Date(l.ataUtc).getTime();
      if (!Number.isFinite(atdMs) || !Number.isFinite(ataMs)) continue;
      // Block AI from overlapping any real user logbook flight + 2.5h post-flight cooldown
      addBusy(regUpper, atdMs - 45 * 60_000, ataMs + COOLDOWN_MS);
      if (ataMs <= simNowMs && (!latestPastLog || ataMs > latestPastLog.ataMs)) {
        latestPastLog = { log: l, atdMs, ataMs };
      }
    }

    if (latestPastLog) {
      const arrIcao = latestPastLog.log.arrIcao.toUpperCase();
      // If user landed this aircraft at an outstation, AI's first leg after rest MUST fly back to homeBase (never teleport)
      if (arrIcao !== homeBase && !hardUserBusyRegs.has(regUpper)) {
        const ops = getAircraftLivingOpsProfile(ac.type);
        const matchingTpl = routePool.find((t) => t.destIcao === arrIcao);
        const distNm =
          matchingTpl?.distanceNm ||
          calculateGreatCircleNm(arrIcao, homeBase, customAirports) ||
          2500;
        const eteMin = matchingTpl?.eteMinutes || estimateMinutesFromNm(distNm);
        const restMin = eteMin >= 360 ? 12 * 60 : Math.max(150, ops.outTurnMin);
        const recAtdMs = roundUpToScheduleStep(latestPastLog.ataMs + restMin * 60_000, 15);
        const recAtaMs = recAtdMs + eteMin * 60_000;

        // Reserve the entire outstation stay + recovery flight + base turn so this tail cannot teleport to homeBase early!
        addBusy(regUpper, latestPastLog.ataMs, recAtaMs + ops.baseTurnMin * 60_000);

        const recFlightNo =
          matchingTpl?.inboundFlightNo ||
          suggestSafeFlightPair(callsignPrefix, '北美', [], {
            tier: isCargoAircraftType(ac.type) ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP',
          }).inboundFlightNo;

        const recSlotId = makeTimetableSlotId(
          airlineIcao,
          arrIcao,
          homeBase,
          recFlightNo,
          recAtdMs
        );
        const recStatus: TimetableSlotStatus =
          simNowMs >= recAtaMs
            ? 'COMPLETED'
            : simNowMs >= recAtdMs
            ? 'AI_AIRBORNE'
            : 'AI_SCHEDULED';

        const recSlot: ScheduledFlightSlot = {
          slotId: recSlotId,
          rotationId: `recovery-${regUpper}-${recAtdMs}`,
          legDirection: 'INBOUND',
          airlineIcao,
          callsignPrefix,
          flightNumber: normalizeFlightNumber(recFlightNo),
          pairedFlightNumber: matchingTpl?.outboundFlightNo || latestPastLog.log.flightNo,
          originIcao: arrIcao,
          originCity: getPreferredZhCity(arrIcao, resolveAirportMeta(arrIcao, customAirports).city),
          destIcao: homeBase,
          destCity: homeCity,
          region: matchingTpl?.region || '自定义',
          distanceNm: distNm,
          durationMin: eteMin,
          etdMs: recAtdMs,
          etaMs: recAtaMs,
          etdUtc: new Date(recAtdMs).toISOString(),
          etaUtc: new Date(recAtaMs).toISOString(),
          aircraftReg: ac.registration,
          aircraftType: ac.type,
          isCargo: isCargoAircraftType(ac.type),
          inRouteBook: Boolean(matchingTpl?.inRouteBook),
          routeId: matchingTpl?.routeId,
          flightTier: matchingTpl?.flightTier || 'TIER1_FLAGSHIP',
          cruiseFl: pickCruiseFl(eteMin, isCargoAircraftType(ac.type), false, recSlotId),
          crewLabel: crewAllocator.allocate(recSlotId, recAtdMs, recAtaMs),
          status: recStatus,
          isRecoveryFerry: true,
        };
        recoveryLegsByReg[regUpper] = [recSlot];
      }
    }
  }

  // 5. Generate chronological rotation instances across [simNowMs - 72h, simNowMs + 96h]
  const localNowMs = simNowMs + hubOffsetMs;
  const localTodayStartMs =
    Math.floor(localNowMs / 86_400_000) * 86_400_000;

  interface RawRotationInstance {
    tpl: TimetableRouteTemplate;
    waveIdx: number;
    isHighValueGateway: boolean;
    outFlightNo: string;
    inFlightNo: string;
    outEtdMs: number;
    outEtaMs: number;
    outDurMin: number;
    inEtdMs: number;
    inEtaMs: number;
    inDurMin: number;
    outTurnMin: number;
    baseTurnMin: number;
    outSlotId: string;
    inSlotId: string;
    rotationId: string;
  }

  const rawRotations: RawRotationInstance[] = [];
  const DAY_MS = 86_400_000;

  // Sweep local days -3 .. +4 so long-haul flights departing 36h before windowStart still catch their return leg inside the window
  for (let dayOffset = -3; dayOffset <= 4; dayOffset += 1) {
    const localDayStartMs = localTodayStartMs + dayOffset * DAY_MS;
    const localDow = new Date(localDayStartMs).getUTCDay(); // 0=Sun..6=Sat in hub local calendar

    for (const tpl of routePool) {
      if (!tpl.activeDaysMask.includes(localDow)) continue;
      const { outTurnMin, baseTurnMin } = getTurnaroundMinutesForTemplate(tpl);
      const tplOrig = tpl.hubIcao.toUpperCase();
      const tplDest = tpl.destIcao.toUpperCase();
      const actualOutRef = actualDurationByDir.get(`${tplOrig}->${tplDest}`)?.minutes;
      const actualInRef = actualDurationByDir.get(`${tplDest}->${tplOrig}`)?.minutes;

      tpl.waveHoursLocal.forEach((waveHrLocal, waveIdx) => {
        const depLocalMs = localDayStartMs + Math.round(waveHrLocal * 3600_000);
        const outEtdMs = roundUpToScheduleStep(depLocalMs - hubOffsetMs, 15);
        const wp = tpl.wavePairs?.[waveIdx];
        const outFlightNo =
          wp?.outbound ||
          (waveIdx === 1 && tpl.extraOutboundFlightNo
            ? tpl.extraOutboundFlightNo
            : tpl.outboundFlightNo);
        const inFlightNo =
          wp?.inbound ||
          (waveIdx === 1 && tpl.extraInboundFlightNo
            ? tpl.extraInboundFlightNo
            : tpl.inboundFlightNo);

        const outSlotId = makeTimetableSlotId(
          airlineIcao,
          tplOrig,
          tplDest,
          outFlightNo,
          outEtdMs
        );
        const outDurMin = actualOutRef
          ? estimateFlightMinutes(tplOrig, tplDest, tpl.distanceNm, {
              customAirports,
              actualRefMinutes: actualOutRef,
              actualRefDirection: 'SAME',
              seedKey: outSlotId,
            })
          : estimateFlightMinutes(tplOrig, tplDest, tpl.distanceNm, {
              customAirports,
              actualRefMinutes: actualInRef,
              actualRefDirection: actualInRef ? 'OPPOSITE' : undefined,
            });
        const outEtaMs = outEtdMs + outDurMin * 60_000;
        // Single-source published return ETD (P19.3.1 / DEC-022): strictly in-place 15-min rounded
        // from scheduled outbound ETE + turn, NEVER drifted by actual-flight calibration or lock state!
        const inEtdMs = computePublishedReturnEtdMs(outEtdMs, tpl, outTurnMin);
        const inSlotId = makeTimetableSlotId(
          airlineIcao,
          tplDest,
          tplOrig,
          inFlightNo,
          inEtdMs
        );
        const inDurMin = actualInRef
          ? estimateFlightMinutes(tplDest, tplOrig, tpl.distanceNm, {
              customAirports,
              actualRefMinutes: actualInRef,
              actualRefDirection: 'SAME',
              seedKey: inSlotId,
            })
          : estimateFlightMinutes(tplDest, tplOrig, tpl.distanceNm, {
              customAirports,
              actualRefMinutes: actualOutRef,
              actualRefDirection: actualOutRef ? 'OPPOSITE' : undefined,
            });
        const inEtaMs = inEtdMs + inDurMin * 60_000;

        // Include if either outbound or inbound touches [windowStartMs, windowEndMs]
        if (inEtaMs < windowStartMs || outEtdMs > windowEndMs) return;

        rawRotations.push({
          tpl,
          waveIdx,
          isHighValueGateway: HIGH_VALUE_DIRECT_GATEWAYS.has(tplDest),
          outFlightNo,
          inFlightNo,
          outEtdMs,
          outEtaMs,
          outDurMin,
          inEtdMs,
          inEtaMs,
          inDurMin,
          outTurnMin,
          baseTurnMin,
          outSlotId,
          inSlotId,
          rotationId: `${outSlotId}::rot`,
        });
      });
    }
  }

  rawRotations.sort((a, b) => a.outEtdMs - b.outEtdMs || a.outSlotId.localeCompare(b.outSlotId));

  // 6. Assign Tails Chronologically (Zero Overlap, Strict PAX/Cargo + Range, User Claim Authority)
  const slots: ScheduledFlightSlot[] = [];
  const slotsById: Record<string, ScheduledFlightSlot> = {};
  const slotsByReg: Record<string, ScheduledFlightSlot[]> = {};
  const emittedCommercialRouteDayFlight = new Set<string>();
  const registerCommercialSlot = (slot: ScheduledFlightSlot): boolean => {
    const key = `${slot.originIcao.toUpperCase()}::${slot.destIcao.toUpperCase()}::${opDayKey(
      slot.etdMs,
      slot.flightNumber
    )}`;
    if (emittedCommercialRouteDayFlight.has(key)) return false;
    emittedCommercialRouteDayFlight.add(key);
    if (slot.etaMs >= windowStartMs && slot.etdMs <= windowEndMs) {
      slots.push(slot);
      slotsById[slot.slotId] = slot;
    }
    return true;
  };

  // Seed recovery ferry legs into slotsByReg ONLY (keeps aircraft continuity without teleporting,
  // while NEVER polluting commercial timetable.slots or duplicating commercial flight numbers!)
  for (const [regUpper, recList] of Object.entries(recoveryLegsByReg)) {
    for (const rec of recList) {
      slotsByReg[regUpper] = [...(slotsByReg[regUpper] || []), rec];
    }
  }

  // Pre-partition assignable airline fleet by type (excluding MAINT and hard USER_ACTIVE)
  const assignableFleet = airlineFleet.filter((ac) => {
    const r = ac.registration.toUpperCase();
    return !maintenanceRegs.has(r) && !hardUserBusyRegs.has(r);
  });

  const fleetByType = new Map<string, Aircraft[]>();
  for (const ac of assignableFleet) {
    const tp = ac.type.toUpperCase();
    const list = fleetByType.get(tp) || [];
    list.push(ac);
    fleetByType.set(tp, list);
  }

  // P19.1 Cross-Type Load-Balanced + Least-Loaded / Longest-Idle Tail Assignment
  // Eliminates fixed-array starvation (e.g. A333=0/41, B77W=3/36) so all 8 aircraft types rotate proportionally
  const typeAssignedRotations = new Map<string, number>();
  const tailAssignedMinutes = new Map<string, number>();
  const tailLastFreeMs = new Map<string, number>();

  const recordTailLoad = (ac: Aircraft, durationPairMin: number, freeAtMs: number) => {
    const tp = ac.type.toUpperCase();
    const reg = ac.registration.toUpperCase();
    typeAssignedRotations.set(tp, (typeAssignedRotations.get(tp) || 0) + 1);
    tailAssignedMinutes.set(reg, (tailAssignedMinutes.get(reg) || 0) + durationPairMin);
    const prevFree = tailLastFreeMs.get(reg) || 0;
    if (freeAtMs > prevFree) tailLastFreeMs.set(reg, freeAtMs);
  };

  const pickTailForRotation = (rot: RawRotationInstance): Aircraft | null => {
    // baseTurnMin already reserves full hub ground turn after previous rotation; only pad non-homeBase positioning
    const repositionPadMs = rot.tpl.isNonHomeBase ? 60 * 60_000 : 10 * 60_000;
    const needStart = rot.outEtdMs - repositionPadMs;
    const needEnd = rot.inEtaMs + rot.baseTurnMin * 60_000 + (rot.tpl.isNonHomeBase ? 45 * 60_000 : 0);
    // Aircraft range eligibility is evaluated against still-air route ETE (tpl.eteMinutes)
    const maxLegEte = rot.tpl.eteMinutes;
    const { primaryTypes, overflowTypes } = getTypeTiersForTemplate(rot.tpl);
    const seed = fnv1a32(rot.rotationId);
    const isShortOrMediumPax = !rot.tpl.isCargo && maxLegEte <= 450;

    const pickLeastLoadedInType = (list: Aircraft[]): Aircraft | null => {
      let bestAc: Aircraft | null = null;
      let bestGapMs = Infinity;
      let bestMinutes = Infinity;
      let bestTie = Infinity;

      for (let i = 0; i < list.length; i += 1) {
        const ac = list[i];
        const tp = ac.type.toUpperCase();
        if (isCargoAircraftType(tp) !== rot.tpl.isCargo) continue;
        if (getAircraftMaxEteMinutes(tp) < maxLegEte) continue;
        if (tp === 'B773' && (rot.tpl.distanceNm > 3750 || maxLegEte > 450)) continue;
        if (!rot.tpl.isCargo && maxLegEte > 450 && (tp === 'A21N' || tp === 'B773' || tp === 'A333')) {
          continue;
        }
        const reg = ac.registration.toUpperCase();
        const busy = tailBusyIntervals.get(reg) || [];
        if (hasIntervalOverlap(busy, needStart, needEnd)) continue;

        // Best-fit tight turnaround packing: prefer the tail with the smallest idle gap
        // right before needStart (minimizes Swiss-cheese timeline fragmentation so 80 widebodies
        // can sustain maximum weekly long-haul frequency without starving routes!).
        let prevEndMs = -Infinity;
        for (let b = 0; b < busy.length; b += 1) {
          const ivEnd = busy[b].endMs;
          if (ivEnd <= needStart && ivEnd > prevEndMs) {
            prevEndMs = ivEnd;
          }
        }
        // Cap unused tails at a clean 12h bucket so brand-new tails still get drafted fairly
        const gapMs = prevEndMs > -Infinity ? needStart - prevEndMs : 12 * 3600_000;
        const mins = tailAssignedMinutes.get(reg) || 0;
        const tie = (i + seed) % list.length;

        // Bucket gap into 2-hour bands so tightly-packed tails win, with least-loaded breaking ties
        const gapBand = Math.floor(gapMs / (2 * 3600_000));
        const bestGapBand = Number.isFinite(bestGapMs) ? Math.floor(bestGapMs / (2 * 3600_000)) : Infinity;

        if (
          gapBand < bestGapBand ||
          (gapBand === bestGapBand && mins < bestMinutes) ||
          (gapBand === bestGapBand && mins === bestMinutes && tie < bestTie)
        ) {
          bestAc = ac;
          bestGapMs = gapMs;
          bestMinutes = mins;
          bestTie = tie;
        }
      }
      return bestAc;
    };

    const rankTypeTier = (types: string[], orderBiasStep: number): string[] => {
      const eligible = types
        .map((tp, idx) => ({ tp, idx }))
        .filter(({ tp }) => {
          const list = fleetByType.get(tp);
          if (!list || list.length === 0) return false;
          if (isCargoAircraftType(tp) !== rot.tpl.isCargo) return false;
          if (getAircraftMaxEteMinutes(tp) < maxLegEte) return false;
          if (tp === 'B773' && (rot.tpl.distanceNm > 3750 || maxLegEte > 450)) return false;
          return true;
        });

      eligible.sort((a, b) => {
        const sizeA = Math.max(1, (fleetByType.get(a.tp) || []).length);
        const sizeB = Math.max(1, (fleetByType.get(b.tp) || []).length);
        const scoreA = (typeAssignedRotations.get(a.tp) || 0) / sizeA + a.idx * orderBiasStep;
        const scoreB = (typeAssignedRotations.get(b.tp) || 0) / sizeB + b.idx * orderBiasStep;
        if (Math.abs(scoreA - scoreB) > 0.0001) return scoreA - scoreB;
        return ((seed + a.tp.charCodeAt(0)) % 7) - ((seed + b.tp.charCodeAt(0)) % 7);
      });
      return eligible.map((x) => x.tp);
    };

    // Pass 1: Strictly exhaust PRIMARY range-matched tier first (e.g. A21N -> B773 -> A333 for <= 4.5h)
    const rankedPrimary = rankTypeTier(primaryTypes, isShortOrMediumPax ? 0.05 : 0.01);
    for (const tp of rankedPrimary) {
      const found = pickLeastLoadedInType(fleetByType.get(tp) || []);
      if (found) return found;
    }

    // Pass 2: Overflow tier ONLY when primary tier has 0 free aircraft (keeps widebodies off short-haul!)
    if (overflowTypes.length > 0) {
      const rankedOverflow = rankTypeTier(overflowTypes, 0.02);
      for (const tp of rankedOverflow) {
        const found = pickLeastLoadedInType(fleetByType.get(tp) || []);
        if (found) return found;
      }
    }

    // Pass 3: Fallback for non-CPA / custom airline presets whose fleet uses non-CPA type codes (e.g. B789, A388)
    const hasAnyStandardMatch = rankedPrimary.length > 0 || overflowTypes.some((tp) => (fleetByType.get(tp)?.length || 0) > 0);
    if (!hasAnyStandardMatch) {
      return pickLeastLoadedInType(assignableFleet);
    }
    return null;
  };

  const assignRotationBatch = (batch: RawRotationInstance[]) => {
    for (const rot of batch) {
    const outDayKey = opDayKey(rot.outEtdMs, rot.outFlightNo);
    const inDayKey = opDayKey(rot.inEtdMs, rot.inFlightNo);

    // Match explicit slot claim OR per-operating-day flight number lock from active/turnaround user task
    const claimedOutTask =
      claimedSlotToTask.get(rot.outSlotId) || userLockedFlightDays.get(outDayKey);
    const claimedInTask =
      claimedSlotToTask.get(rot.inSlotId) || userLockedFlightDays.get(inDayKey);
    const claimedTask = claimedOutTask || claimedInTask;

    const outBlockedForAi =
      !claimedOutTask &&
      (userLoggedFlightDays.has(outDayKey) || aiOccupiedFlightDays.has(outDayKey));
    const inBlockedForAi =
      !claimedInTask &&
      (userLoggedFlightDays.has(inDayKey) || aiOccupiedFlightDays.has(inDayKey));

    // If neither leg is claimed by user and BOTH legs are already flown/occupied on this operating day, skip cleanly
    if (outBlockedForAi && inBlockedForAi) continue;

    let assignedAc: Aircraft | null = null;
    if (claimedTask) {
      const targetReg = (
        claimedOutTask?.outbound?.aircraftReg ||
        claimedInTask?.inbound?.aircraftReg ||
        claimedTask.aircraftReg
      ).toUpperCase();
      assignedAc =
        airlineFleet.find((a) => a.registration.toUpperCase() === targetReg) ||
        fleet.find((a) => a.registration.toUpperCase() === targetReg) ||
        null;
    }
    if (!assignedAc) {
      assignedAc = pickTailForRotation(rot);
    }
    if (!assignedAc) continue; // Fleet genuinely 100% saturated at this wave -> skip cleanly

    const regUpper = assignedAc.registration.toUpperCase();
    // Reserve tail interval & update load-balancing counters (only if not already reserved by claimedTask)
    if (!claimedTask) {
      const freeAtMs = rot.inEtaMs + rot.baseTurnMin * 60_000;
      addBusy(regUpper, rot.outEtdMs, freeAtMs);
      recordTailLoad(assignedAc, rot.tpl.eteMinutes * 2, freeAtMs);
    }

    const resolveLegStatus = (
      legEtdMs: number,
      legEtaMs: number,
      task?: DispatchTask
    ): TimetableSlotStatus => {
      if (task) {
        return task.status === 'SCHEDULED' ? 'USER_CLAIMED' : 'USER_OPERATING';
      }
      if (simNowMs >= legEtaMs) return 'COMPLETED';
      if (simNowMs >= legEtdMs) return 'AI_AIRBORNE';
      return 'AI_SCHEDULED';
    };

    const outStatus = resolveLegStatus(rot.outEtdMs, rot.outEtaMs, claimedOutTask);
    const inStatus = resolveLegStatus(rot.inEtdMs, rot.inEtaMs, claimedInTask);

    const emitOut = !outBlockedForAi;
    const sameTailBusyForAiIn =
      Boolean(claimedOutTask && !claimedInTask) &&
      hasIntervalOverlap(
        tailBusyIntervals.get(regUpper) || [],
        rot.inEtdMs,
        rot.inEtaMs
      );
    const emitIn = !inBlockedForAi && !sameTailBusyForAiIn;

    if (emitOut && !claimedOutTask) {
      aiOccupiedFlightDays.add(outDayKey);
    }
    if (emitIn && !claimedInTask) {
      aiOccupiedFlightDays.add(inDayKey);
    }

    const tplHubIcao = rot.tpl.hubIcao.toUpperCase();
    const tplHubCity =
      rot.tpl.hubCity ||
      getPreferredZhCity(tplHubIcao, resolveAirportMeta(tplHubIcao, customAirports).city);

    // P19.4 Anti-Cloning Crew Allocation: short quick-turn rotations share one crew across [outEtd..inEta];
    // longer sectors allocate independent non-overlapping crews per leg.
    const sameCrewRoundTrip = emitOut && emitIn && !claimedOutTask && !claimedInTask && rot.outTurnMin <= 120;
    const sharedCrew = sameCrewRoundTrip
      ? crewAllocator.allocate(rot.outSlotId, rot.outEtdMs, rot.inEtaMs)
      : undefined;
    const outCrewLabel = claimedOutTask
      ? 'PIC / Crew'
      : sharedCrew ||
        (emitOut
          ? crewAllocator.allocate(rot.outSlotId, rot.outEtdMs, rot.outEtaMs)
          : '');
    const inCrewLabel = claimedInTask
      ? 'PIC / Crew'
      : sharedCrew ||
        (emitIn
          ? crewAllocator.allocate(rot.inSlotId, rot.inEtdMs, rot.inEtaMs)
          : '');

    const outSlot: ScheduledFlightSlot | null = emitOut
      ? {
          slotId: rot.outSlotId,
          rotationId: rot.rotationId,
          pairedSlotId: emitIn ? rot.inSlotId : undefined,
          legDirection: 'OUTBOUND',
          airlineIcao,
          callsignPrefix,
          flightNumber: rot.outFlightNo,
          pairedFlightNumber: rot.inFlightNo,
          originIcao: tplHubIcao,
          originCity: tplHubCity,
          destIcao: rot.tpl.destIcao,
          destCity: rot.tpl.destCity,
          region: rot.tpl.region,
          distanceNm: rot.tpl.distanceNm,
          durationMin: rot.outDurMin,
          etdMs: rot.outEtdMs,
          etaMs: rot.outEtaMs,
          etdUtc: new Date(rot.outEtdMs).toISOString(),
          etaUtc: new Date(rot.outEtaMs).toISOString(),
          aircraftReg: assignedAc.registration,
          aircraftType: assignedAc.type,
          isCargo: rot.tpl.isCargo,
          inRouteBook: rot.tpl.inRouteBook,
          routeId: rot.tpl.routeId,
          flightTier: rot.tpl.flightTier,
          opsRestriction: rot.tpl.opsRestriction,
          cruiseFl: pickCruiseFl(rot.outDurMin, rot.tpl.isCargo, true, rot.outSlotId),
          crewLabel: outCrewLabel,
          status: outStatus,
          claimedTaskId: claimedOutTask?.id,
          turnaroundMinAfter: rot.outTurnMin,
          corridorLabelZh: rot.tpl.corridorLabelZh,
          corridorLabelEn: rot.tpl.corridorLabelEn,
        }
      : null;

    const inSlot: ScheduledFlightSlot | null = emitIn
      ? {
          slotId: rot.inSlotId,
          rotationId: rot.rotationId,
          pairedSlotId: emitOut ? rot.outSlotId : undefined,
          legDirection: 'INBOUND',
          airlineIcao,
          callsignPrefix,
          flightNumber: rot.inFlightNo,
          pairedFlightNumber: rot.outFlightNo,
          originIcao: rot.tpl.destIcao,
          originCity: rot.tpl.destCity,
          destIcao: tplHubIcao,
          destCity: tplHubCity,
          region: rot.tpl.region,
          distanceNm: rot.tpl.distanceNm,
          durationMin: rot.inDurMin,
          etdMs: rot.inEtdMs,
          etaMs: rot.inEtaMs,
          etdUtc: new Date(rot.inEtdMs).toISOString(),
          etaUtc: new Date(rot.inEtaMs).toISOString(),
          aircraftReg: assignedAc.registration,
          aircraftType: assignedAc.type,
          isCargo: rot.tpl.isCargo,
          inRouteBook: rot.tpl.inRouteBook,
          routeId: rot.tpl.routeId,
          flightTier: rot.tpl.flightTier,
          opsRestriction: rot.tpl.opsRestriction,
          cruiseFl: pickCruiseFl(rot.inDurMin, rot.tpl.isCargo, false, rot.inSlotId),
          crewLabel: inCrewLabel,
          status: inStatus,
          claimedTaskId: claimedInTask?.id,
          prevLegFlightNo: outSlot?.flightNumber,
          prevLegEtaUtc: outSlot?.etaUtc,
          prevLegSummary: outSlot
            ? `${outSlot.flightNumber} (${formatShortUtcHm(outSlot.etaMs)})`
            : undefined,
          corridorLabelZh: rot.tpl.corridorLabelZh,
          corridorLabelEn: rot.tpl.corridorLabelEn,
        }
      : null;

    const regArr = slotsByReg[regUpper] || [];
    if (outSlot && registerCommercialSlot(outSlot)) {
      regArr.push(outSlot);
    }
    if (inSlot && registerCommercialSlot(inSlot)) {
      regArr.push(inSlot);
    }
      slotsByReg[regUpper] = regArr;
    }
  };

  // Priority 1: Core passenger routes primary wave (guaranteed 36/36 100% weekly coverage)
  assignRotationBatch(
    rawRotations.filter(
      (r) => !r.tpl.isBackgroundBoost && !r.tpl.isPersonalRoute && !r.tpl.isCargo && r.waveIdx === 0
    )
  );

  // Priority 2 (6B): Built-In 12 Multi-Leg Fifth-Freedom & Technical-Stop Chains (P19 / DEC-018)
  // Never written into user's Route Book; 100% compliant with 4-tier guard, range limits & per-day exclusivity
  const chains: ScheduledChainInstance[] = [];
  const chainsById: Record<string, ScheduledChainInstance> = {};
  const avoidRussianAirspace = profile.avoidRussianAirspace !== false;

  if (pilotMode === 'CAREER' && homeBase === 'VHHH') {
    const usedChainFlightNos = new Set<string>();
    for (const tpl of routePool) {
      usedChainFlightNos.add(normalizeFlightNumber(tpl.outboundFlightNo));
      usedChainFlightNos.add(normalizeFlightNumber(tpl.inboundFlightNo));
      if (tpl.extraOutboundFlightNo) usedChainFlightNos.add(normalizeFlightNumber(tpl.extraOutboundFlightNo));
      if (tpl.extraInboundFlightNo) usedChainFlightNos.add(normalizeFlightNumber(tpl.extraInboundFlightNo));
      if (tpl.wavePairs) {
        for (const wp of tpl.wavePairs) {
          usedChainFlightNos.add(normalizeFlightNumber(wp.outbound));
          usedChainFlightNos.add(normalizeFlightNumber(wp.inbound));
        }
      }
    }

    const pickChainTail = (
      def: MultiLegChainDefinition,
      maxSectorEte: number,
      needStart: number,
      needEnd: number,
      seedStr: string
    ): Aircraft | null => {
      const seed = fnv1a32(seedStr);
      const tryList = (list: Aircraft[]): Aircraft | null => {
        if (list.length === 0) return null;
        const offset = seed % list.length;
        for (let i = 0; i < list.length; i += 1) {
          const ac = list[(offset + i) % list.length];
          if (isCargoAircraftType(ac.type) !== def.isCargo) continue;
          if (getAircraftMaxEteMinutes(ac.type) < maxSectorEte) continue;
          const busy = tailBusyIntervals.get(ac.registration.toUpperCase()) || [];
          if (!hasIntervalOverlap(busy, needStart, needEnd)) return ac;
        }
        return null;
      };
      for (const tp of def.preferredTypes) {
        const hit = tryList(fleetByType.get(tp) || []);
        if (hit) return hit;
      }
      return tryList(assignableFleet);
    };

    for (const def of MULTI_LEG_CORRIDOR_DEFS) {
      if (def.viaIcao === homeBase || def.farIcao === homeBase) continue;
      const tier: FlightNumberTier = def.isCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP';
      const pair1 = suggestSafeFlightPair(callsignPrefix, def.occRegionLeg1, [], {
        tier,
        excludeNumbers: usedChainFlightNos,
      });
      const out1 = normalizeFlightNumber(pair1.outboundFlightNo);
      const in1 = normalizeFlightNumber(pair1.inboundFlightNo);
      usedChainFlightNos.add(out1);
      usedChainFlightNos.add(in1);

      const pair2 = suggestSafeFlightPair(callsignPrefix, def.occRegionLeg2, [], {
        tier,
        excludeNumbers: usedChainFlightNos,
      });
      const out2 = normalizeFlightNumber(pair2.outboundFlightNo);
      const in2 = normalizeFlightNumber(pair2.inboundFlightNo);
      usedChainFlightNos.add(out2);
      usedChainFlightNos.add(in2);

      const cor1 = buildFlightCorridorPolyline(homeBase, def.viaIcao, {
        avoidRussianAirspace,
        customAirports,
      });
      const cor2 = buildFlightCorridorPolyline(def.viaIcao, def.farIcao, {
        avoidRussianAirspace,
        customAirports,
      });
      const ete1 = estimateMinutesFromNm(cor1.distanceNm);
      const ete2 = estimateMinutesFromNm(cor2.distanceNm);
      const maxSectorEte = Math.max(ete1, ete2);

      // Determine primary corridor label for the chain (prioritize bypass corridor if either leg bypasses Russia)
      const chainCorridorZh = cor1.isBypass
        ? cor1.corridorLabelZh
        : cor2.isBypass
        ? cor2.corridorLabelZh
        : undefined;
      const chainCorridorEn = cor1.isBypass
        ? cor1.corridorLabelEn
        : cor2.isBypass
        ? cor2.corridorLabelEn
        : undefined;

      const activeDaysMask = buildActiveDaysMask(
        def.weeklyFrequency,
        fnv1a32(`ml-days::${def.key}`)
      );

      const farTurnAiMin = 210; // 3.5h far-end AI airframe turn (user crew schedule gets overnight swap in OCC)

      for (let dayOffset = -3; dayOffset <= 4; dayOffset += 1) {
        const localDayStartMs = localTodayStartMs + dayOffset * DAY_MS;
        const localDow = new Date(localDayStartMs).getUTCDay();
        if (!activeDaysMask.includes(localDow)) continue;

        const depLocalMs = localDayStartMs + Math.round(def.waveHourLocal * 3600_000);
        const etd0 = roundUpToScheduleStep(depLocalMs - hubOffsetMs, 5);
        const eta0 = etd0 + ete1 * 60_000;
        const etd1 = roundUpToScheduleStep(eta0 + def.midTurnMin * 60_000, 5);
        const eta1 = etd1 + ete2 * 60_000;
        const etd2 = roundUpToScheduleStep(eta1 + farTurnAiMin * 60_000, 5);
        const eta2 = etd2 + ete2 * 60_000;
        const etd3 = roundUpToScheduleStep(eta2 + def.midTurnMin * 60_000, 5);
        const eta3 = etd3 + ete1 * 60_000;

        if (eta3 < windowStartMs || etd0 > windowEndMs) continue;

        const slotId0 = makeTimetableSlotId(airlineIcao, homeBase, def.viaIcao, out1, etd0);
        const slotId1 = makeTimetableSlotId(airlineIcao, def.viaIcao, def.farIcao, out2, etd1);
        const slotId2 = makeTimetableSlotId(airlineIcao, def.farIcao, def.viaIcao, in2, etd2);
        const slotId3 = makeTimetableSlotId(airlineIcao, def.viaIcao, homeBase, in1, etd3);
        const chainId = `chain::${def.key}::${slotId0}`;

        const legSpecs = [
          {
            idx: 0,
            slotId: slotId0,
            nextSlotId: slotId1,
            dir: 'OUTBOUND' as const,
            flt: out1,
            pairedFlt: in1,
            orig: homeBase,
            origCity: homeCity,
            dest: def.viaIcao,
            destCity: def.viaCity,
            dist: cor1.distanceNm,
            ete: ete1,
            etdMs: etd0,
            etaMs: eta0,
            turnAfter: def.midTurnMin,
            corZh: cor1.isBypass ? cor1.corridorLabelZh : undefined,
            corEn: cor1.isBypass ? cor1.corridorLabelEn : undefined,
          },
          {
            idx: 1,
            slotId: slotId1,
            nextSlotId: slotId2,
            dir: 'OUTBOUND' as const,
            flt: out2,
            pairedFlt: in2,
            orig: def.viaIcao,
            origCity: def.viaCity,
            dest: def.farIcao,
            destCity: def.farCity,
            dist: cor2.distanceNm,
            ete: ete2,
            etdMs: etd1,
            etaMs: eta1,
            turnAfter: farTurnAiMin,
            corZh: cor2.isBypass ? cor2.corridorLabelZh : undefined,
            corEn: cor2.isBypass ? cor2.corridorLabelEn : undefined,
          },
          {
            idx: 2,
            slotId: slotId2,
            nextSlotId: slotId3,
            dir: 'INBOUND' as const,
            flt: in2,
            pairedFlt: out2,
            orig: def.farIcao,
            origCity: def.farCity,
            dest: def.viaIcao,
            destCity: def.viaCity,
            dist: cor2.distanceNm,
            ete: ete2,
            etdMs: etd2,
            etaMs: eta2,
            turnAfter: def.midTurnMin,
            corZh: cor2.isBypass ? cor2.corridorLabelZh : undefined,
            corEn: cor2.isBypass ? cor2.corridorLabelEn : undefined,
          },
          {
            idx: 3,
            slotId: slotId3,
            nextSlotId: undefined,
            dir: 'INBOUND' as const,
            flt: in1,
            pairedFlt: out1,
            orig: def.viaIcao,
            origCity: def.viaCity,
            dest: homeBase,
            destCity: homeCity,
            dist: cor1.distanceNm,
            ete: ete1,
            etdMs: etd3,
            etaMs: eta3,
            turnAfter: undefined,
            corZh: cor1.isBypass ? cor1.corridorLabelZh : undefined,
            corEn: cor1.isBypass ? cor1.corridorLabelEn : undefined,
          },
        ];

        const claimedTasks = legSpecs.map(
          (ls) =>
            claimedSlotToTask.get(ls.slotId) ||
            userLockedFlightDays.get(opDayKey(ls.etdMs, ls.flt))
        );
        const anyClaimedTask = claimedTasks.find(Boolean);

        // Ensure no unclaimed leg violates per-operating-day exclusivity
        const legBlockedForAi = legSpecs.map((ls, i) => {
          if (claimedTasks[i]) return false;
          const dk = opDayKey(ls.etdMs, ls.flt);
          return userLoggedFlightDays.has(dk) || aiOccupiedFlightDays.has(dk);
        });
        if (legBlockedForAi.every(Boolean)) continue;

        let assignedAc: Aircraft | null = null;
        if (anyClaimedTask) {
          const targetReg = (
            anyClaimedTask.legs?.[0]?.aircraftReg || anyClaimedTask.aircraftReg
          ).toUpperCase();
          assignedAc =
            airlineFleet.find((a) => a.registration.toUpperCase() === targetReg) ||
            fleet.find((a) => a.registration.toUpperCase() === targetReg) ||
            null;
        }
        if (!assignedAc) {
          assignedAc = pickChainTail(
            def,
            maxSectorEte,
            etd0 - 60 * 60_000,
            eta3 + 240 * 60_000,
            chainId
          );
        }
        if (!assignedAc) continue;

        const regUpper = assignedAc.registration.toUpperCase();
        if (!anyClaimedTask) {
          addBusy(regUpper, etd0 - 45 * 60_000, eta3 + 240 * 60_000);
        }

        const emittedSlots: ScheduledFlightSlot[] = [];
        for (let i = 0; i < legSpecs.length; i += 1) {
          const ls = legSpecs[i];
          if (legBlockedForAi[i]) continue;
          const cTask = claimedTasks[i];
          const legStatus: TimetableSlotStatus = cTask
            ? cTask.status === 'SCHEDULED'
              ? 'USER_CLAIMED'
              : 'USER_OPERATING'
            : simNowMs >= ls.etaMs
            ? 'COMPLETED'
            : simNowMs >= ls.etdMs
            ? 'AI_AIRBORNE'
            : 'AI_SCHEDULED';

          if (!cTask) {
            aiOccupiedFlightDays.add(opDayKey(ls.etdMs, ls.flt));
          }

          // Respect per-leg tail override if user task swapped aircraft at far end
          const userLegMatch = cTask?.legs?.find(
            (ul) =>
              ul.scheduledSlotId === ls.slotId ||
              normalizeFlightNumber(ul.flightNumber) === normalizeFlightNumber(ls.flt)
          );
          const legReg = userLegMatch?.aircraftReg || assignedAc.registration;
          const legAcType = userLegMatch?.aircraftType || assignedAc.type;
          const legRegUpper = legReg.toUpperCase();

          const prevSpec = i > 0 ? legSpecs[i - 1] : undefined;
          const slotObj: ScheduledFlightSlot = {
            slotId: ls.slotId,
            rotationId: chainId,
            pairedSlotId: ls.nextSlotId,
            legDirection: ls.dir,
            airlineIcao,
            callsignPrefix,
            flightNumber: ls.flt,
            pairedFlightNumber: ls.pairedFlt,
            originIcao: ls.orig,
            originCity: ls.origCity,
            destIcao: ls.dest,
            destCity: ls.destCity,
            region: def.region,
            distanceNm: ls.dist,
            durationMin: ls.ete,
            etdMs: ls.etdMs,
            etaMs: ls.etaMs,
            etdUtc: new Date(ls.etdMs).toISOString(),
            etaUtc: new Date(ls.etaMs).toISOString(),
            aircraftReg: legReg,
            aircraftType: legAcType,
            isCargo: def.isCargo,
            inRouteBook: false,
            flightTier: tier,
            cruiseFl: pickCruiseFl(ls.ete, def.isCargo, ls.dir === 'OUTBOUND', ls.slotId),
            crewLabel: cTask
              ? 'PIC / Crew'
              : crewAllocator.allocate(ls.slotId, ls.etdMs, ls.etaMs),
            status: legStatus,
            claimedTaskId: cTask?.id,
            turnaroundMinAfter: ls.turnAfter,
            prevLegFlightNo: prevSpec?.flt,
            prevLegEtaUtc: prevSpec ? new Date(prevSpec.etaMs).toISOString() : undefined,
            prevLegSummary: prevSpec
              ? `${prevSpec.flt} (${formatShortUtcHm(prevSpec.etaMs)})`
              : undefined,
            corridorLabelZh: ls.corZh,
            corridorLabelEn: ls.corEn,
            chainId,
            chainLegIndex: i,
            chainTotalLegs: 4,
            viaIcao: def.viaIcao,
            viaCity: def.viaCity,
            farIcao: def.farIcao,
            farCity: def.farCity,
            isFifthFreedom: def.isFifthFreedom,
            nextChainSlotId: ls.nextSlotId,
          };

          emittedSlots.push(slotObj);
          if (registerCommercialSlot(slotObj)) {
            slotsByReg[legRegUpper] = [...(slotsByReg[legRegUpper] || []), slotObj];
          }
        }

        if (emittedSlots.length >= 2) {
          const firstSlot = emittedSlots[0];
          const chainInst: ScheduledChainInstance = {
            chainId,
            chainKey: def.key,
            category: def.category,
            airlineIcao,
            homeBaseIcao: homeBase,
            viaIcao: def.viaIcao,
            viaCity: def.viaCity,
            farIcao: def.farIcao,
            farCity: def.farCity,
            region: def.region,
            isCargo: def.isCargo,
            isFifthFreedom: def.isFifthFreedom,
            corridorLabelZh: chainCorridorZh,
            corridorLabelEn: chainCorridorEn,
            legSlotIds: [slotId0, slotId1, slotId2, slotId3],
            outboundFlightNos: [out1, out2],
            inboundFlightNos: [in2, in1],
            firstEtdMs: etd0,
            firstEtdUtc: new Date(etd0).toISOString(),
            totalFlightMin: (ete1 + ete2) * 2,
            midTurnMin: def.midTurnMin,
            aircraftReg: firstSlot.aircraftReg,
            aircraftType: firstSlot.aircraftType,
            status: firstSlot.status,
          };
          chains.push(chainInst);
          chainsById[chainId] = chainInst;
        }
      }
    }
    chains.sort((a, b) => a.firstEtdMs - b.firstEtdMs);
  }

  // Helper: partition a batch of single-wave rotations into staggered round-robin frequency passes
  // (pass 0..N), chronologically sorted within each pass to minimize timeline fragmentation.
  const buildStaggeredRoundRobinPasses = (
    list: RawRotationInstance[],
    prioritizeHomeBaseFirst = true
  ): RawRotationInstance[][] => {
    const byRoute = new Map<string, RawRotationInstance[]>();
    for (const r of list) {
      const arr = byRoute.get(r.tpl.key) || [];
      arr.push(r);
      byRoute.set(r.tpl.key, arr);
    }
    const routeEntries = Array.from(byRoute.entries()).map(([key, rots]) => {
      rots.sort((a, b) => a.outEtdMs - b.outEtdMs);
      const offset = fnv1a32(`rr::${key}`) % Math.max(1, rots.length);
      const staggered = rots.map((_, i) => rots[(i + offset) % rots.length]);
      return {
        key,
        isNonHomeBase: Boolean(rots[0]?.tpl.isNonHomeBase),
        isGateway: Boolean(rots[0]?.isHighValueGateway),
        staggered,
      };
    });
    routeEntries.sort((a, b) => {
      if (prioritizeHomeBaseFirst && a.isNonHomeBase !== b.isNonHomeBase) {
        return a.isNonHomeBase ? 1 : -1;
      }
      if (a.isGateway !== b.isGateway) return a.isGateway ? -1 : 1;
      return a.key.localeCompare(b.key);
    });
    const maxLen = routeEntries.reduce((m, e) => Math.max(m, e.staggered.length), 0);
    const passes: RawRotationInstance[][] = [];
    for (let pass = 0; pass < maxLen; pass += 1) {
      const passBatch: RawRotationInstance[] = [];
      for (const entry of routeEntries) {
        if (pass < entry.staggered.length) {
          passBatch.push(entry.staggered[pass]);
        }
      }
      passBatch.sort((a, b) => a.outEtdMs - b.outEtdMs || a.outSlotId.localeCompare(b.outSlotId));
      passes.push(passBatch);
    }
    return passes;
  };

  // Stage 3 & 5 Split-Pass Fairness:
  // First guarantee Flagships/Key Gateways (EGLL/KJFK/YSSY/HECA/KEWR/KLGA) passes 0..4 (5x/wk),
  // then advance ALL remaining Personal & Background direct PAX routes through passes 0..4
  // (preventing ANY route from starving to 0x/wk even at 193 simultaneous routes!),
  // then top up Flagships & Remaining routes through passes 5..7 (6-7x/wk).
  const isFlagshipStage3 = (r: RawRotationInstance) =>
    !r.tpl.isCargo &&
    r.waveIdx === 0 &&
    (Boolean(r.tpl.isPersonalRoute) || Boolean(r.tpl.isBackgroundBoost)) &&
    !r.tpl.isNonHomeBase &&
    FLAGSHIP_TRUNK_GATEWAYS.has(r.tpl.destIcao.toUpperCase());

  const flagshipPasses = buildStaggeredRoundRobinPasses(
    rawRotations.filter(isFlagshipStage3),
    true
  );
  const remainingPasses = buildStaggeredRoundRobinPasses(
    rawRotations.filter(
      (r) =>
        !r.tpl.isCargo &&
        r.waveIdx === 0 &&
        (Boolean(r.tpl.isPersonalRoute) || Boolean(r.tpl.isBackgroundBoost)) &&
        !isFlagshipStage3(r)
    ),
    true
  );

  // Stage 3A: Flagship Trunks & Key Gateways base 5 passes
  for (let p = 0; p < Math.min(5, flagshipPasses.length); p += 1) {
    assignRotationBatch(flagshipPasses[p]);
  }

  // Stage 4: Full Cargo Backbone (dedicated B748F / B744F fleet, independent of passenger widebodies)
  assignRotationBatch(rawRotations.filter((r) => r.tpl.isCargo));

  // Stage 5A: Remaining Personal & Background Direct PAX base 5 passes (guarantees 100% 7-day coverage!)
  for (let p = 0; p < Math.min(5, remainingPasses.length); p += 1) {
    assignRotationBatch(remainingPasses[p]);
  }

  // Stage 3B: Top up Flagship Trunks & Key Gateways to 6-7x/wk
  for (let p = 5; p < flagshipPasses.length; p += 1) {
    assignRotationBatch(flagshipPasses[p]);
  }

  // Stage 5B: Top up Remaining Personal & Background Direct PAX to 6-7x/wk
  for (let p = 5; p < remainingPasses.length; p += 1) {
    assignRotationBatch(remainingPasses[p]);
  }

  // Stage 6: Multi-Daily Extra Waves (waveIdx >= 1 across Core, Personal & Background PAX, wave 1 before wave 2..4)
  const extraPaxWaves = rawRotations
    .filter((r) => !r.tpl.isCargo && r.waveIdx >= 1)
    .sort((a, b) => a.waveIdx - b.waveIdx || a.outEtdMs - b.outEtdMs);
  assignRotationBatch(extraPaxWaves);

  // 7. Sort per-tail schedules & attach prevLegSummary (so base departures know which AI inbound arrived before them!)
  const upcomingByReg: Record<string, AircraftUpcomingFlight[]> = {};
  const upcomingHorizonMs = simNowMs + 48 * 3600_000;

  for (const [regUpper, list] of Object.entries(slotsByReg)) {
    list.sort((a, b) => a.etdMs - b.etdMs);
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const curr = list[i];
      if (!curr.prevLegSummary && prev.destIcao === curr.originIcao) {
        curr.prevLegFlightNo = prev.flightNumber;
        curr.prevLegEtaUtc = prev.etaUtc;
        curr.prevLegSummary = `${prev.flightNumber} (${formatShortUtcHm(prev.etaMs)})`;
      }
    }

    upcomingByReg[regUpper] = list
      .filter((s) => s.etdMs > simNowMs && s.etdMs <= upcomingHorizonMs)
      .slice(0, 4)
      .map((s) => ({
        slotId: s.slotId,
        pairedSlotId: s.pairedSlotId,
        legDirection: s.legDirection,
        flightNumber: s.flightNumber,
        pairedFlightNumber: s.pairedFlightNumber,
        originIcao: s.originIcao,
        originCity: s.originCity,
        destIcao: s.destIcao,
        destCity: s.destCity,
        region: s.region,
        distanceNm: s.distanceNm,
        durationMin: s.durationMin,
        etdUtc: s.etdUtc,
        etaUtc: s.etaUtc,
        etdMs: s.etdMs,
        etaMs: s.etaMs,
        isCargo: s.isCargo,
        inRouteBook: s.inRouteBook,
        routeId: s.routeId,
        flightTier: s.flightTier,
        opsRestriction: s.opsRestriction,
        isClaimedByUser: s.status === 'USER_CLAIMED' || s.status === 'USER_OPERATING',
        claimedTaskId: s.claimedTaskId,
        prevLegSummary: s.prevLegSummary,
      }));
  }

  slots.sort((a, b) => a.etdMs - b.etdMs);

  const computeMs = Math.max(
    0,
    Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 100) /
      100
  );

  const occupiedFlightDayKeys = new Set<string>([
    ...userLockedFlightDays.keys(),
    ...userLoggedFlightDays,
    ...aiOccupiedFlightDays,
  ]);

  const snapshot: AirlineTimetableSnapshot = {
    simNowMs,
    minuteBucket,
    hubOffsetMs,
    airlineIcao,
    homeBaseIcao: homeBase,
    pilotMode,
    routePool,
    slots,
    slotsById,
    slotsByReg,
    upcomingByReg,
    maintenanceRegs,
    recoveryLegsByReg,
    occupiedFlightDayKeys,
    chains,
    chainsById,
    cacheHit: false,
    computeMs,
  };
  Object.defineProperties(snapshot, {
    cacheHit: { value: false, enumerable: false, configurable: true },
    computeMs: { value: computeMs, enumerable: false, configurable: true },
  });

  if (TIMETABLE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = TIMETABLE_CACHE.keys().next().value;
    if (oldestKey) TIMETABLE_CACHE.delete(oldestKey);
  }
  TIMETABLE_CACHE.set(cacheKey, snapshot);

  return snapshot;
}

// ============================================================================
// Weekly Built-In Coverage Audit Helper (7-Day Cycle)
// ============================================================================

export function computeWeeklyTimetableCoverage(
  fleet: Aircraft[],
  routes: RoutePair[],
  profile: PilotProfile,
  simNowMs: number,
  customAirports: Record<string, AirportMeta> = {}
): {
  totalPaxTemplates: number;
  coveredDestIcaos: Set<string>;
  uncoveredDestIcaos: string[];
  coveragePct: number;
} {
  const coveredDestIcaos = new Set<string>();
  // Sample 3 overlapping rolling snapshots across a 7-day cycle (Day 0, Day +3, Day +6)
  let totalPaxTemplates = 0;
  let paxTemplates: TimetableRouteTemplate[] = [];
  for (const offsetDays of [0, 3, 6]) {
    const snap = buildAirlineTimetable(
      fleet,
      [],
      [],
      routes,
      profile,
      simNowMs + offsetDays * 86_400_000,
      customAirports
    );
    if (offsetDays === 0) {
      paxTemplates = snap.routePool.filter((t) => !t.isCargo && !t.isBackgroundBoost);
      totalPaxTemplates = paxTemplates.length;
    }
    for (const s of snap.slots) {
      if (!s.isCargo && s.legDirection === 'OUTBOUND') {
        coveredDestIcaos.add(s.destIcao.toUpperCase());
      }
    }
  }
  const uncoveredDestIcaos = paxTemplates
    .map((t) => t.destIcao.toUpperCase())
    .filter((icao) => !coveredDestIcaos.has(icao));
  const coveragePct =
    totalPaxTemplates > 0
      ? Math.round(((totalPaxTemplates - uncoveredDestIcaos.length) / totalPaxTemplates) * 100)
      : 100;
  return {
    totalPaxTemplates,
    coveredDestIcaos,
    uncoveredDestIcaos,
    coveragePct,
  };
}

// ============================================================================
// FIDS (Flight Information Display System) Query Builder
// ============================================================================

export interface FidsQueryOptions {
  airportIcao: string;
  direction: 'DEP' | 'ARR';
  windowHours: 6 | 24;
  category: 'ALL' | 'PAX' | 'CARGO';
  searchQuery?: string;
}

export function buildFidsRows(
  timetable: AirlineTimetableSnapshot,
  dispatches: DispatchTask[],
  options: FidsQueryOptions
): FidsRow[] {
  const targetIcao = options.airportIcao.trim().toUpperCase();
  const simNowMs = timetable.simNowMs;
  const pastLookbackMs = simNowMs - 60 * 60_000; // show flights up to 1h ago for realism
  const futureCutoffMs = simNowMs + options.windowHours * 3600_000;
  const q = (options.searchQuery || '').trim().toUpperCase();

  const rows: FidsRow[] = [];
  const seenSlotIds = new Set<string>();

  for (const slot of timetable.slots) {
    const isMatchDir =
      options.direction === 'DEP'
        ? slot.originIcao.toUpperCase() === targetIcao
        : slot.destIcao.toUpperCase() === targetIcao;
    if (!isMatchDir) continue;

    if (options.category === 'PAX' && slot.isCargo) continue;
    if (options.category === 'CARGO' && !slot.isCargo) continue;

    const refTimeMs = options.direction === 'DEP' ? slot.etdMs : slot.etaMs;
    if (refTimeMs < pastLookbackMs || refTimeMs > futureCutoffMs) continue;

    if (q) {
      const origZh = getPreferredZhCity(slot.originIcao, slot.originCity);
      const destZh = getPreferredZhCity(slot.destIcao, slot.destCity);
      const hay = `${slot.flightNumber} ${slot.originIcao} ${slot.destIcao} ${slot.originCity} ${slot.destCity} ${origZh} ${destZh} ${slot.aircraftReg} ${slot.aircraftType}`.toUpperCase();
      if (!hay.includes(q)) continue;
    }

    // Determine crisp FIDS operational status
    let fidsStatus: FidsRowStatus = 'SCHEDULED';
    let operatorType: FidsRow['operatorType'] = 'AI';
    let progressPct: number | undefined;

    if (slot.status === 'USER_OPERATING') {
      fidsStatus = 'USER_OPERATING';
      operatorType = 'USER_ACTIVE';
    } else if (slot.status === 'USER_CLAIMED') {
      fidsStatus = 'USER_CLAIMED';
      operatorType = 'USER_CLAIMED';
    } else if (simNowMs >= slot.etdMs && simNowMs < slot.etaMs) {
      fidsStatus = options.direction === 'ARR' ? 'ESTIMATED' : 'AIRBORNE';
      progressPct = Math.round(
        ((simNowMs - slot.etdMs) / Math.max(60_000, slot.etaMs - slot.etdMs)) * 100
      );
    } else if (simNowMs >= slot.etaMs) {
      fidsStatus = 'TURNAROUND';
    } else {
      // Check if aircraft is currently turning around at origin before this departure
      const regSlots = timetable.slotsByReg[slot.aircraftReg.toUpperCase()] || [];
      const prevSlot = regSlots.find(
        (p) => p.etaMs <= simNowMs && p.etaMs >= simNowMs - 4 * 3600_000 && p.destIcao === slot.originIcao
      );
      fidsStatus = prevSlot && slot.etdMs - simNowMs <= 3 * 3600_000 ? 'TURNAROUND' : 'SCHEDULED';
    }

    // For ARR rows, locate the aircraft's next departure from targetIcao so pilot can bid the onward leg!
    let nextDepartureSlot: ScheduledFlightSlot | undefined;
    if (options.direction === 'ARR') {
      const regSlots = timetable.slotsByReg[slot.aircraftReg.toUpperCase()] || [];
      nextDepartureSlot = regSlots.find(
        (n) =>
          n.originIcao.toUpperCase() === targetIcao &&
          n.etdMs >= slot.etaMs &&
          n.etdMs > simNowMs &&
          n.status === 'AI_SCHEDULED'
      );
    }

    const canClaim =
      options.direction === 'DEP' &&
      slot.status === 'AI_SCHEDULED' &&
      slot.etdMs > simNowMs - 10 * 60_000;

    seenSlotIds.add(slot.slotId);
    rows.push({
      slotId: slot.slotId,
      pairedSlotId: slot.pairedSlotId,
      flightNumber: slot.flightNumber,
      pairedFlightNumber: slot.pairedFlightNumber,
      direction: options.direction,
      scheduledTimeUtc: options.direction === 'DEP' ? slot.etdUtc : slot.etaUtc,
      scheduledTimeMs: refTimeMs,
      otherAirportIcao: options.direction === 'DEP' ? slot.destIcao : slot.originIcao,
      otherAirportCity: options.direction === 'DEP' ? slot.destCity : slot.originCity,
      originIcao: slot.originIcao,
      destIcao: slot.destIcao,
      aircraftReg: slot.aircraftReg,
      aircraftType: slot.aircraftType,
      isCargo: slot.isCargo,
      inRouteBook: slot.inRouteBook,
      routeId: slot.routeId,
      region: slot.region,
      distanceNm: slot.distanceNm,
      durationMin: slot.durationMin,
      status: fidsStatus,
      operatorType,
      crewLabel: slot.crewLabel,
      progressPct,
      canClaim,
      claimedTaskId: slot.claimedTaskId,
      nextDepartureSlot,
      prevLegSummary: slot.prevLegSummary,
      viaIcao: slot.viaIcao,
      viaCity: slot.viaCity,
      chainId: slot.chainId,
      chainLegIndex: slot.chainLegIndex,
      chainTotalLegs: slot.chainTotalLegs,
      isFifthFreedom: slot.isFifthFreedom,
      corridorLabelZh: slot.corridorLabelZh,
      corridorLabelEn: slot.corridorLabelEn,
      slot,
    });
  }

  // Also project any non-timetable manual user dispatches (including MULTI_LEG chains) at this airport into FIDS
  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
    if (d.missionPattern === 'MULTI_LEG' && d.legs && d.legs.length > 0) {
      for (const leg of d.legs) {
        if (leg.status === 'COMPLETED') continue;
        if (leg.scheduledSlotId && seenSlotIds.has(leg.scheduledSlotId)) continue;
        const dep = leg.originIcao.toUpperCase();
        const arr = leg.destIcao.toUpperCase();
        const isMatch = options.direction === 'DEP' ? dep === targetIcao : arr === targetIcao;
        if (!isMatch) continue;
        const isCargo = isCargoAircraftType(leg.aircraftType || d.aircraftType);
        if (options.category === 'PAX' && isCargo) continue;
        if (options.category === 'CARGO' && !isCargo) continue;

        const etdIso = leg.atdUtc || leg.scheduledEtdUtc;
        const etaIso = leg.ataUtc || leg.scheduledEtaUtc;
        const refIso = options.direction === 'DEP' ? etdIso : etaIso;
        const refMs = new Date(refIso).getTime();
        if (!Number.isFinite(refMs) || refMs < pastLookbackMs || refMs > futureCutoffMs) continue;
        if (q) {
          const hay = `${leg.flightNumber} ${dep} ${arr} ${d.city} ${leg.aircraftReg} ${leg.aircraftType}`.toUpperCase();
          if (!hay.includes(q)) continue;
        }
        const syntheticSlotId = leg.scheduledSlotId || `user-ml-${d.id}-${leg.legIndex}`;
        const syntheticSlot: ScheduledFlightSlot = {
          slotId: syntheticSlotId,
          rotationId: d.chainId || `user-chain-${d.id}`,
          legDirection: leg.legIndex < d.legs.length / 2 ? 'OUTBOUND' : 'INBOUND',
          airlineIcao: timetable.airlineIcao,
          callsignPrefix: leg.flightNumber.replace(/\d+.*$/, '') || 'CX',
          flightNumber: leg.flightNumber,
          pairedFlightNumber: leg.flightNumber,
          originIcao: dep,
          originCity: resolveAirportMeta(dep).city || dep,
          destIcao: arr,
          destCity: resolveAirportMeta(arr).city || arr,
          region: d.region,
          distanceNm: 0,
          durationMin: leg.plannedBlockMin || 240,
          etdMs: new Date(etdIso).getTime(),
          etaMs: new Date(etaIso).getTime(),
          etdUtc: etdIso,
          etaUtc: etaIso,
          aircraftReg: leg.aircraftReg,
          aircraftType: leg.aircraftType,
          isCargo,
          inRouteBook: false,
          cruiseFl: leg.ofpBriefing?.cruiseFl || 'FL370',
          crewLabel: leg.role === 'DEADHEAD' ? 'DEADHEAD' : 'PIC',
          status: leg.status === 'IN_FLIGHT' ? 'USER_OPERATING' : 'USER_CLAIMED',
          claimedTaskId: d.id,
          chainId: d.chainId,
          chainLegIndex: leg.legIndex,
          chainTotalLegs: d.legs.length,
          isFifthFreedom: leg.isFifthFreedom,
        };
        rows.push({
          slotId: syntheticSlotId,
          flightNumber: leg.flightNumber,
          pairedFlightNumber: leg.flightNumber,
          direction: options.direction,
          scheduledTimeUtc: refIso,
          scheduledTimeMs: refMs,
          otherAirportIcao: options.direction === 'DEP' ? arr : dep,
          otherAirportCity: options.direction === 'DEP' ? syntheticSlot.destCity : syntheticSlot.originCity,
          originIcao: dep,
          destIcao: arr,
          aircraftReg: leg.aircraftReg,
          aircraftType: leg.aircraftType,
          isCargo,
          inRouteBook: false,
          region: d.region,
          distanceNm: 0,
          durationMin: syntheticSlot.durationMin,
          status: leg.status === 'IN_FLIGHT' ? 'USER_OPERATING' : 'USER_CLAIMED',
          operatorType: leg.status === 'IN_FLIGHT' ? 'USER_ACTIVE' : 'USER_CLAIMED',
          crewLabel: syntheticSlot.crewLabel,
          canClaim: false,
          claimedTaskId: d.id,
          chainId: d.chainId,
          chainLegIndex: leg.legIndex,
          chainTotalLegs: d.legs.length,
          isFifthFreedom: leg.isFifthFreedom,
          slot: syntheticSlot,
        });
      }
      continue;
    }
    const legs = [
      d.outbound ? { leg: d.outbound, slotId: d.scheduledSlotId, dir: 'OUTBOUND' as const } : null,
      d.inbound ? { leg: d.inbound, slotId: d.scheduledInboundSlotId, dir: 'INBOUND' as const } : null,
    ].filter((x): x is NonNullable<typeof x> => Boolean(x));

    for (const item of legs) {
      if (item.slotId && seenSlotIds.has(item.slotId)) continue;
      const dep = item.leg.depIcao.toUpperCase();
      const arr = item.leg.arrIcao.toUpperCase();
      const isMatch =
        options.direction === 'DEP' ? dep === targetIcao : arr === targetIcao;
      if (!isMatch) continue;
      const isCargo = isCargoAircraftType(item.leg.aircraftType || d.aircraftType);
      if (options.category === 'PAX' && isCargo) continue;
      if (options.category === 'CARGO' && !isCargo) continue;

      const etdIso = item.leg.atdUtc || item.leg.etdUtc;
      const etaIso = item.leg.ataUtc || item.leg.etaUtc;
      const refIso = options.direction === 'DEP' ? etdIso : etaIso;
      const refMs = new Date(refIso).getTime();
      if (!Number.isFinite(refMs) || refMs < pastLookbackMs || refMs > futureCutoffMs) continue;

      const reg = item.leg.aircraftReg || d.aircraftReg;
      const tp = item.leg.aircraftType || d.aircraftType;
      if (q) {
        const hay = `${item.leg.flightNo} ${dep} ${arr} ${d.city} ${reg} ${tp}`.toUpperCase();
        if (!hay.includes(q)) continue;
      }

      const syntheticSlotId = `user-task-${d.id}-${item.dir}`;
      const syntheticSlot: ScheduledFlightSlot = {
        slotId: syntheticSlotId,
        rotationId: `user-rot-${d.id}`,
        legDirection: item.dir,
        airlineIcao: timetable.airlineIcao,
        callsignPrefix: item.leg.flightNo.replace(/\d+.*$/, '') || 'CX',
        flightNumber: item.leg.flightNo,
        pairedFlightNumber: d.inbound?.flightNo || d.outbound?.flightNo || item.leg.flightNo,
        originIcao: dep,
        originCity: dep === targetIcao ? timetable.homeBaseIcao : d.city,
        destIcao: arr,
        destCity: arr === targetIcao ? timetable.homeBaseIcao : d.city,
        region: d.region,
        distanceNm: 0,
        durationMin: item.leg.flightMinutes || 240,
        etdMs: new Date(etdIso).getTime(),
        etaMs: new Date(etaIso).getTime(),
        etdUtc: etdIso,
        etaUtc: etaIso,
        aircraftReg: reg,
        aircraftType: tp,
        isCargo,
        inRouteBook: Boolean(d.routeId),
        routeId: d.routeId,
        cruiseFl: item.leg.ofpBriefing?.cruiseFl || 'FL360',
        crewLabel: item.leg.crewRole === 'DEADHEAD' ? 'DEADHEAD' : 'PIC',
        status: d.status === 'SCHEDULED' ? 'USER_CLAIMED' : 'USER_OPERATING',
        claimedTaskId: d.id,
      };

      rows.push({
        slotId: syntheticSlotId,
        flightNumber: item.leg.flightNo,
        pairedFlightNumber: syntheticSlot.pairedFlightNumber,
        direction: options.direction,
        scheduledTimeUtc: refIso,
        scheduledTimeMs: refMs,
        otherAirportIcao: options.direction === 'DEP' ? arr : dep,
        otherAirportCity: d.city,
        originIcao: dep,
        destIcao: arr,
        aircraftReg: reg,
        aircraftType: tp,
        isCargo,
        inRouteBook: Boolean(d.routeId),
        routeId: d.routeId,
        region: d.region,
        distanceNm: 0,
        durationMin: syntheticSlot.durationMin,
        status: d.status === 'SCHEDULED' ? 'USER_CLAIMED' : 'USER_OPERATING',
        operatorType: d.status === 'SCHEDULED' ? 'USER_CLAIMED' : 'USER_ACTIVE',
        crewLabel: syntheticSlot.crewLabel,
        canClaim: false,
        claimedTaskId: d.id,
        slot: syntheticSlot,
      });
    }
  }

  rows.sort((a, b) => a.scheduledTimeMs - b.scheduledTimeMs || a.flightNumber.localeCompare(b.flightNumber));
  return rows;
}

// ============================================================================
// P18.3 & P19.2 Overnight Turnaround & Next-Cycle Fixed Return Alignment Helper
// ============================================================================

export interface OvernightReturnOption {
  slotId?: string;
  flightNumber?: string;
  inboundEtdUtc: string;
  inboundEtaUtc: string;
  turnaroundMinutes: number;
  recommendedAircraftReg: string;
  recommendedAircraftType: string;
  swappedTail: boolean;
  isEarlierOption: boolean; // true when rest < preferredMinRestHours (e.g. 14h..21.9h)
}

export interface OvernightReturnMatch {
  inboundSlot?: ScheduledFlightSlot;
  inboundEtdUtc: string;
  inboundEtaUtc: string;
  turnaroundMinutes: number;
  recommendedAircraftReg: string;
  recommendedAircraftType: string;
  swappedTail: boolean;
  preferredMinRestHours: number;
  alternativeReturns: OvernightReturnOption[];
}

/**
 * Resolves the next fixed-schedule return departure after an overnight crew rest
 * and automatically recommends a fresh compatible tail arriving at the outstation for that return leg.
 *
 * P19.2 Long-Haul Layover Default:
 * - For user-flown long-haul sectors (eteMinutes > 360, i.e. > 6h), even on 2-4x daily trunk routes,
 *   defaults to a well-rested next-day return (>= 22h, preferring 22h-28h) rather than an early 15-17h turn.
 * - Still returns all fixed return candidates >= 14h in `alternativeReturns` so the pilot can manually pick
 *   an earlier same-day / early-morning return in the expanded OCC card without affecting AI fleet rotations.
 */
export function resolveOvernightReturnAlignment(params: {
  timetable: AirlineTimetableSnapshot;
  outstationIcao: string;
  homeBaseIcao: string;
  outboundEtaUtc: string;
  outboundAircraftReg: string;
  outboundAircraftType: string;
  eteMinutes: number;
  fleet: Aircraft[];
  minRestHours?: number;
  preferredMinRestHours?: number;
  outboundActualMin?: number;
  customAirports?: Record<string, AirportMeta>;
}): OvernightReturnMatch {
  const outstation = params.outstationIcao.trim().toUpperCase();
  const homeBase = params.homeBaseIcao.trim().toUpperCase();
  const outRegUpper = params.outboundAircraftReg.trim().toUpperCase();
  const outTypeUpper = params.outboundAircraftType.trim().toUpperCase();
  const outEtaMs = new Date(params.outboundEtaUtc).getTime();
  const legalMinRestHours = params.minRestHours ?? 14;
  const preferredMinRestHours =
    params.preferredMinRestHours ??
    (params.eteMinutes > 360 ? Math.max(22, legalMinRestHours) : legalMinRestHours);
  const legalMinRestMs = legalMinRestHours * 3600_000;
  const maxSearchMs = 56 * 3600_000;

  // Helper to select a distinct compatible tail for overnight crew handover (never deadlock on outbound tail)
  const pickFreshCompatibleTail = (preferredReg?: string, salt = 0): Aircraft | undefined => {
    const pref = preferredReg?.trim().toUpperCase();
    if (pref && pref !== outRegUpper) {
      const found = params.fleet.find((a) => a.registration.toUpperCase() === pref);
      if (found) return found;
    }
    const isCargo = isCargoAircraftType(outTypeUpper);
    const sameTypeDiffReg = params.fleet.filter(
      (a) =>
        a.registration.toUpperCase() !== outRegUpper &&
        a.type.toUpperCase() === outTypeUpper &&
        !params.timetable.maintenanceRegs.has(a.registration.toUpperCase())
    );
    if (sameTypeDiffReg.length > 0) {
      const idx =
        fnv1a32(`overnight-swap::${outstation}::${outEtaMs}::${salt}`) %
        sameTypeDiffReg.length;
      return sameTypeDiffReg[idx];
    }
    const compatDiffReg = params.fleet.filter(
      (a) =>
        a.registration.toUpperCase() !== outRegUpper &&
        isCargoAircraftType(a.type) === isCargo &&
        getAircraftMaxEteMinutes(a.type) >= params.eteMinutes &&
        !params.timetable.maintenanceRegs.has(a.registration.toUpperCase())
    );
    if (compatDiffReg.length > 0) {
      const idx =
        fnv1a32(`overnight-swap-compat::${outstation}::${outEtaMs}::${salt}`) %
        compatDiffReg.length;
      return compatDiffReg[idx];
    }
    return undefined;
  };

  // 1. Collect all fixed-schedule return departures (outstation -> homeBase) >= legal minimum rest (14h)
  const allCandidates = params.timetable.slots
    .filter(
      (s) =>
        !s.isRecoveryFerry &&
        s.originIcao.toUpperCase() === outstation &&
        s.destIcao.toUpperCase() === homeBase &&
        s.etdMs >= outEtaMs + legalMinRestMs &&
        s.etdMs <= outEtaMs + maxSearchMs &&
        isCargoAircraftType(s.aircraftType) === isCargoAircraftType(outTypeUpper)
    )
    .sort((a, b) => a.etdMs - b.etdMs);

  const buildOptionFromSlot = (slot: ScheduledFlightSlot, idx: number): OvernightReturnOption => {
    const turnaroundMinutes = Math.max(
      legalMinRestHours * 60,
      Math.round((slot.etdMs - outEtaMs) / 60_000)
    );
    const swapTail = pickFreshCompatibleTail(slot.aircraftReg, idx);
    const recReg = swapTail?.registration || slot.aircraftReg || params.outboundAircraftReg;
    const recType = swapTail?.type || slot.aircraftType || params.outboundAircraftType;
    return {
      slotId: slot.slotId,
      flightNumber: slot.flightNumber,
      inboundEtdUtc: slot.etdUtc,
      inboundEtaUtc: slot.etaUtc,
      turnaroundMinutes,
      recommendedAircraftReg: recReg,
      recommendedAircraftType: recType,
      swappedTail: recReg.toUpperCase() !== outRegUpper,
      isEarlierOption: turnaroundMinutes < preferredMinRestHours * 60,
    };
  };

  // Deduplicate closely spaced slots and cap alternative list to 4 crisp choices
  const alternativeReturns: OvernightReturnOption[] = [];
  const seenEtd = new Set<number>();
  for (let i = 0; i < allCandidates.length; i += 1) {
    const s = allCandidates[i];
    const etdBucket = Math.floor(s.etdMs / (15 * 60_000));
    if (seenEtd.has(etdBucket)) continue;
    seenEtd.add(etdBucket);
    alternativeReturns.push(buildOptionFromSlot(s, i));
    if (alternativeReturns.length >= 4) break;
  }

  // 2. Pick the default return slot:
  //    - For long-haul (> 6h), prefer 22h-28.5h first, then earliest >= 22h; if none in window, use 27h next-day fallback.
  //    - For medium-haul (<= 6h), pick earliest >= legalMinRestHours.
  let chosenSlot: ScheduledFlightSlot | undefined;
  if (preferredMinRestHours > legalMinRestHours) {
    chosenSlot =
      allCandidates.find((s) => {
        const restHrs = (s.etdMs - outEtaMs) / 3600_000;
        return restHrs >= preferredMinRestHours && restHrs <= 28.5;
      }) ||
      allCandidates.find((s) => (s.etdMs - outEtaMs) / 3600_000 >= preferredMinRestHours);
  } else {
    chosenSlot = allCandidates[0];
  }

  if (chosenSlot) {
    const chosenOpt =
      alternativeReturns.find((opt) => opt.slotId === chosenSlot!.slotId) ||
      buildOptionFromSlot(chosenSlot, 0);
    if (!alternativeReturns.some((opt) => opt.slotId === chosenOpt.slotId)) {
      alternativeReturns.push(chosenOpt);
      alternativeReturns.sort(
        (a, b) => new Date(a.inboundEtdUtc).getTime() - new Date(b.inboundEtdUtc).getTime()
      );
    }
    return {
      inboundSlot: chosenSlot,
      inboundEtdUtc: chosenOpt.inboundEtdUtc,
      inboundEtaUtc: chosenOpt.inboundEtaUtc,
      turnaroundMinutes: chosenOpt.turnaroundMinutes,
      recommendedAircraftReg: chosenOpt.recommendedAircraftReg,
      recommendedAircraftType: chosenOpt.recommendedAircraftType,
      swappedTail: chosenOpt.swappedTail,
      preferredMinRestHours,
      alternativeReturns,
    };
  }

  // Fallback: next-day fixed cycle offset = 24h + 3h ground turn = 27h, rounded UP to official 15-min UTC schedule mark
  const rawFallbackEtdMs = outEtaMs + Math.max(preferredMinRestHours * 60, 27 * 60) * 60_000;
  const fallbackEtdMs = roundUpToScheduleStep(rawFallbackEtdMs, 15);
  const fallbackTurnMin = Math.max(
    preferredMinRestHours * 60,
    Math.round((fallbackEtdMs - outEtaMs) / 60_000)
  );
  const customApts = params.customAirports || {};
  const corr = buildFlightCorridorPolyline(outstation, homeBase, {
    avoidRussianAirspace: true,
    customAirports: customApts,
  });
  const calibratedReturnMin = params.outboundActualMin
    ? estimateFlightMinutes(outstation, homeBase, corr.distanceNm, {
        customAirports: customApts,
        actualRefMinutes: params.outboundActualMin,
        actualRefDirection: 'OPPOSITE',
      })
    : estimateFlightMinutes(outstation, homeBase, corr.distanceNm, {
        customAirports: customApts,
      }) || params.eteMinutes;
  const fallbackEtaMs = fallbackEtdMs + calibratedReturnMin * 60_000;
  const swapTail = pickFreshCompatibleTail(undefined, 99);
  const recReg = swapTail?.registration || params.outboundAircraftReg;
  const recType = swapTail?.type || params.outboundAircraftType;
  const fallbackOption: OvernightReturnOption = {
    inboundEtdUtc: new Date(fallbackEtdMs).toISOString(),
    inboundEtaUtc: new Date(fallbackEtaMs).toISOString(),
    turnaroundMinutes: fallbackTurnMin,
    recommendedAircraftReg: recReg,
    recommendedAircraftType: recType,
    swappedTail: recReg.toUpperCase() !== outRegUpper,
    isEarlierOption: false,
  };
  const mergedAlts = [...alternativeReturns, fallbackOption].sort(
    (a, b) => new Date(a.inboundEtdUtc).getTime() - new Date(b.inboundEtdUtc).getTime()
  );
  return {
    inboundEtdUtc: fallbackOption.inboundEtdUtc,
    inboundEtaUtc: fallbackOption.inboundEtaUtc,
    turnaroundMinutes: fallbackTurnMin,
    recommendedAircraftReg: recReg,
    recommendedAircraftType: recType,
    swappedTail: fallbackOption.swappedTail,
    preferredMinRestHours,
    alternativeReturns: mergedAlts,
  };
}

// ============================================================================
// P19.3 On-Demand 7-Day Upcoming Return Schedule Picker (Zero Main Cache Cost)
// ============================================================================

export interface UpcomingReturnFlightOption {
  slotId: string;
  flightNumber: string;
  originIcao: string;
  destIcao: string;
  etdMs: number;
  etaMs: number;
  etdUtc: string;
  etaUtc: string;
  boardingUtc: string; // ETD - 45m
  turnaroundMinutes: number;
  durationMin: number;
  aircraftReg: string;
  aircraftType: string;
  isSameDayQuickTurn: boolean;
  isOvernightSwap: boolean;
  isShortRestForPic: boolean;
  dayOffset: number;
  dayOffsetLabelZh: string;
  dayOffsetLabelEn: string;
  isFromLiveTimetable: boolean;
  calibrationNoteZh?: string;
  calibrationNoteEn?: string;
}

function formatDayOffsetLabel(dayOffset: number): { zh: string; en: string } {
  if (dayOffset <= 0) return { zh: '当日', en: 'Same Day' };
  if (dayOffset === 1) return { zh: '次日', en: 'Next Day' };
  if (dayOffset === 2) return { zh: '后日', en: '+2d' };
  return { zh: `+${dayOffset}天`, en: `+${dayOffset}d` };
}

function formatMinCompact(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/**
 * Lightweight on-demand 7-day return schedule projection for the TURNAROUND panel.
 * Independently computes fixed return flights for the target city pair across the next `days` (default 7),
 * rounding all ETDs to official 15-min UTC schedule marks, calibrating return ETE with corridor + wind + outbound actual,
 * and assigning fresh overnight swap tails vs same-day quick-turn tails without slowing the 182-tail global cache.
 */
export function getUpcomingReturnFlightOptions(
  originIcao: string,
  destIcao: string,
  afterMs: number,
  days = 7,
  airline: {
    profile: PilotProfile;
    fleet: Aircraft[];
    routes: RoutePair[];
    timetable?: AirlineTimetableSnapshot;
    customAirports?: Record<string, AirportMeta>;
  },
  options?: {
    outboundFlightNo?: string;
    inboundFlightNo?: string;
    outboundAircraftReg?: string;
    outboundAircraftType?: string;
    outboundActualMin?: number;
    isCargo?: boolean;
  }
): UpcomingReturnFlightOption[] {
  const origin = originIcao.trim().toUpperCase();
  const dest = destIcao.trim().toUpperCase();
  if (!origin || !dest || origin === dest || !Number.isFinite(afterMs)) return [];

  const profile = airline.profile;
  const airlineIcao = (profile.airlineIcao || 'CPA').toUpperCase();
  const callsignPrefix = (profile.callsignPrefix || 'CX').toUpperCase();
  const customAirports = airline.customAirports || {};
  const avoidRussianAirspace = profile.avoidRussianAirspace !== false;
  const outRegUpper = (options?.outboundAircraftReg || '').trim().toUpperCase();
  const outTypeUpper = (options?.outboundAircraftType || 'A359').trim().toUpperCase();
  const wantCargo =
    options?.isCargo !== undefined ? options.isCargo : isCargoAircraftType(outTypeUpper);

  const horizonDays = Math.max(1, Math.min(14, Math.round(days || 7)));
  const minDepMs = afterMs + 90 * 60_000; // Earliest realistic return departure is ATA + 90m
  const maxDepMs = afterMs + horizonDays * 86_400_000 + 6 * 3600_000;

  // 1. Compute calibrated return duration (corridor + opposite wind bias + optional outbound actual reference)
  const corridor = buildFlightCorridorPolyline(origin, dest, {
    avoidRussianAirspace,
    customAirports,
  });
  const distNm =
    corridor.distanceNm || calculateGreatCircleNm(origin, dest, customAirports) || 2500;
  const hasActualRef =
    typeof options?.outboundActualMin === 'number' &&
    Number.isFinite(options.outboundActualMin) &&
    options.outboundActualMin >= 45;
  const returnDurMin = estimateFlightMinutes(origin, dest, distNm, {
    customAirports,
    actualRefMinutes: hasActualRef ? options?.outboundActualMin : undefined,
    actualRefDirection: hasActualRef ? 'OPPOSITE' : undefined,
  });
  const calibrationNoteZh = hasActualRef
    ? `参考去程 ${formatMinCompact(options!.outboundActualMin!)}`
    : undefined;
  const calibrationNoteEn = hasActualRef
    ? `Ref. out ${formatMinCompact(options!.outboundActualMin!)}`
    : undefined;

  const isLongHaulSector =
    returnDurMin > 360 || (hasActualRef && (options?.outboundActualMin || 0) > 360);

  // Helper to select a distinct compatible tail for overnight/cross-day return flights
  const airlineFleet = airline.fleet.filter(
    (ac) => (ac.airlineIcao || airlineIcao).toUpperCase() === airlineIcao
  );
  const maintSet =
    airline.timetable?.maintenanceRegs ||
    computeMaintenanceRegistrations(airlineFleet, afterMs);

  const pickSwapTail = (salt: string, preferredReg?: string): { reg: string; type: string } => {
    const pref = preferredReg?.trim().toUpperCase();
    if (pref && pref !== outRegUpper) {
      const hit = airline.fleet.find((a) => a.registration.toUpperCase() === pref);
      if (hit) return { reg: hit.registration, type: hit.type };
    }
    const sameType = airlineFleet.filter(
      (a) =>
        a.registration.toUpperCase() !== outRegUpper &&
        a.type.toUpperCase() === outTypeUpper &&
        !maintSet.has(a.registration.toUpperCase())
    );
    if (sameType.length > 0) {
      const pick = sameType[fnv1a32(`ret7-swap::${salt}`) % sameType.length];
      return { reg: pick.registration, type: pick.type };
    }
    const compat = airlineFleet.filter(
      (a) =>
        a.registration.toUpperCase() !== outRegUpper &&
        isCargoAircraftType(a.type) === wantCargo &&
        getAircraftMaxEteMinutes(a.type) >= returnDurMin &&
        !maintSet.has(a.registration.toUpperCase())
    );
    if (compat.length > 0) {
      const pick = compat[fnv1a32(`ret7-compat::${salt}`) % compat.length];
      return { reg: pick.registration, type: pick.type };
    }
    return {
      reg: options?.outboundAircraftReg || airlineFleet[0]?.registration || 'B-LXA',
      type: options?.outboundAircraftType || airlineFleet[0]?.type || 'A359',
    };
  };

  const hubOffsetMs =
    airline.timetable?.hubOffsetMs ??
    getHubUtcOffsetMinutes(dest, afterMs, customAirports) * 60_000;

  const results: UpcomingReturnFlightOption[] = [];
  const seenRouteDayFlight = new Set<string>();

  const pushOption = (raw: {
    slotId: string;
    flightNumber: string;
    etdMs: number;
    durationMin?: number;
    preferredReg?: string;
    preferredType?: string;
    isFromLiveTimetable: boolean;
  }) => {
    if (raw.etdMs < minDepMs || raw.etdMs > maxDepMs) return;
    // In-place rounding only (P19.3.1 / DEC-022): align this flight's own ETD to official 15-min mark
    const roundedEtdMs = roundUpToScheduleStep(raw.etdMs, 15);
    const fltNorm = normalizeFlightNumber(raw.flightNumber);
    const opDay = getOperatingDayKey(roundedEtdMs, hubOffsetMs);
    const flightDayKey = `${origin}::${dest}::${opDay}::${fltNorm}`;

    // Hard Invariant 1: Max 1 flight per (originIcao, destIcao, operatingDayKey, flightNumber)
    if (seenRouteDayFlight.has(flightDayKey)) return;
    // Hard Invariant 2: Minimum 6-hour separation for the exact same flight number (blocks midnight-edge twins!)
    if (
      results.some(
        (existing) =>
          existing.flightNumber === fltNorm &&
          Math.abs(existing.etdMs - roundedEtdMs) < 6 * 3600_000
      )
    ) {
      return;
    }
    seenRouteDayFlight.add(flightDayKey);

    const turnMin = Math.max(90, Math.round((roundedEtdMs - afterMs) / 60_000));
    const isSameDayQuickTurn = turnMin <= 240;
    const isOvernightSwap = !isSameDayQuickTurn;
    const dayOffset = Math.max(0, Math.floor((roundedEtdMs - afterMs) / 86_400_000 + 0.15));
    const dayLabels = formatDayOffsetLabel(dayOffset);

    let recReg = options?.outboundAircraftReg || raw.preferredReg || 'B-LXA';
    let recType = options?.outboundAircraftType || raw.preferredType || 'A359';
    if (isOvernightSwap) {
      const swapped = pickSwapTail(`${origin}-${dest}-${roundedEtdMs}`, raw.preferredReg);
      recReg = swapped.reg;
      recType = swapped.type;
    }

    const legDur = raw.durationMin || returnDurMin;
    const etaMs = roundedEtdMs + legDur * 60_000;
    const boardingMs = roundedEtdMs - 45 * 60_000;

    results.push({
      slotId:
        raw.isFromLiveTimetable && raw.slotId
          ? raw.slotId
          : makeTimetableSlotId(airlineIcao, origin, dest, fltNorm, roundedEtdMs),
      flightNumber: fltNorm,
      originIcao: origin,
      destIcao: dest,
      etdMs: roundedEtdMs,
      etaMs,
      etdUtc: new Date(roundedEtdMs).toISOString(),
      etaUtc: new Date(etaMs).toISOString(),
      boardingUtc: new Date(boardingMs).toISOString(),
      turnaroundMinutes: turnMin,
      durationMin: legDur,
      aircraftReg: recReg,
      aircraftType: recType,
      isSameDayQuickTurn,
      isOvernightSwap,
      isShortRestForPic: isLongHaulSector && turnMin < 22 * 60,
      dayOffset,
      dayOffsetLabelZh: dayLabels.zh,
      dayOffsetLabelEn: dayLabels.en,
      isFromLiveTimetable: raw.isFromLiveTimetable,
      calibrationNoteZh,
      calibrationNoteEn,
    });
  };

  // 2. Harvest live commercial slots from existing timetable snapshot first (skip recovery ferries!)
  if (airline.timetable?.slots?.length) {
    for (const s of airline.timetable.slots) {
      if (
        !s.isRecoveryFerry &&
        s.originIcao.toUpperCase() === origin &&
        s.destIcao.toUpperCase() === dest &&
        s.isCargo === wantCargo &&
        s.etdMs >= minDepMs &&
        s.etdMs <= maxDepMs
      ) {
        pushOption({
          slotId: s.slotId,
          flightNumber: s.flightNumber,
          etdMs: s.etdMs,
          durationMin: hasActualRef ? returnDurMin : s.durationMin,
          preferredReg: s.aircraftReg,
          preferredType: s.aircraftType,
          isFromLiveTimetable: true,
        });
      }
    }
  }

  // 3. Project full 7-day fixed schedule from route pool templates using the EXACT same published ETD formula
  const pool = buildTimetableRoutePool(airline.routes, airlineFleet, profile, customAirports);
  const matchingTemplates = pool.filter(
    (tpl) =>
      tpl.isCargo === wantCargo &&
      ((tpl.hubIcao.toUpperCase() === dest && tpl.destIcao.toUpperCase() === origin) ||
        (tpl.hubIcao.toUpperCase() === origin && tpl.destIcao.toUpperCase() === dest))
  );

  const localAfterMs = afterMs + hubOffsetMs;
  const localStartDayMs = Math.floor(localAfterMs / 86_400_000) * 86_400_000;

  if (matchingTemplates.length > 0) {
    for (const tpl of matchingTemplates) {
      const isReverseOfTemplate = tpl.hubIcao.toUpperCase() === dest;
      const { outTurnMin } = getTurnaroundMinutesForTemplate(tpl);

      for (let d = -1; d <= horizonDays + 1; d += 1) {
        const localDayStart = localStartDayMs + d * 86_400_000;
        const dow = new Date(localDayStart).getUTCDay();
        if (tpl.activeDaysMask.length > 0 && !tpl.activeDaysMask.includes(dow) && tpl.weeklyFrequency >= 4) {
          continue;
        }
        tpl.waveHoursLocal.forEach((waveHr, waveIdx) => {
          const outDepMs = roundUpToScheduleStep(
            localDayStart + Math.round(waveHr * 3600_000) - hubOffsetMs,
            15
          );
          const retDepMs = isReverseOfTemplate
            ? computePublishedReturnEtdMs(outDepMs, tpl, outTurnMin)
            : outDepMs;
          const wp = tpl.wavePairs?.[waveIdx];
          const fltNo = isReverseOfTemplate
            ? wp?.inbound ||
              (waveIdx === 1 && tpl.extraInboundFlightNo
                ? tpl.extraInboundFlightNo
                : tpl.inboundFlightNo)
            : wp?.outbound ||
              (waveIdx === 1 && tpl.extraOutboundFlightNo
                ? tpl.extraOutboundFlightNo
                : tpl.outboundFlightNo);
          pushOption({
            slotId: makeTimetableSlotId(airlineIcao, origin, dest, fltNo, retDepMs),
            flightNumber: options?.inboundFlightNo && waveIdx === 0 ? options.inboundFlightNo : fltNo,
            etdMs: retDepMs,
            durationMin: returnDurMin,
            isFromLiveTimetable: false,
          });
        });
      }
    }
  }

  // 4. Fallback if route is ad-hoc / not in pool (or < 3 options found across 7 days): synthesize clean daily fixed schedule on official 15-min UTC mark
  if (results.length < 3) {
    const fallbackFlt =
      options?.inboundFlightNo ||
      suggestSafeFlightPair(callsignPrefix, '欧洲', [], {
        tier: wantCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP',
        destIcao: origin,
      }).inboundFlightNo;
    // Anchor first fixed return at ATA + 3h (rounded UP to nearest 15-min mark, e.g. 02:24Z + 3h -> 05:30Z!)
    const baseTurnMs = isLongHaulSector ? 180 * 60_000 : 105 * 60_000;
    const anchorEtdMs = roundUpToScheduleStep(afterMs + baseTurnMs, 15);
    for (let d = 0; d < horizonDays; d += 1) {
      const dayEtdMs = anchorEtdMs + d * 86_400_000;
      pushOption({
        slotId: makeTimetableSlotId(airlineIcao, origin, dest, fallbackFlt, dayEtdMs),
        flightNumber: fallbackFlt,
        etdMs: dayEtdMs,
        durationMin: returnDurMin,
        isFromLiveTimetable: false,
      });
    }
  }

  results.sort((a, b) => a.etdMs - b.etdMs || a.flightNumber.localeCompare(b.flightNumber));
  return results;
}

// ============================================================================
// P19.2 Read-Only Full Company Network Directory (Zero Route-Book / Cloud Bloat)
// ============================================================================

export type CompanyNetworkCategory = 'PAX' | 'CARGO' | 'MULTI_LEG';
export type CompanyNetworkSourceKind = 'CORE' | 'PERSONAL' | 'BACKGROUND' | 'CARGO' | 'MULTI_LEG';

export interface CompanyNetworkEntry {
  id: string;
  category: CompanyNetworkCategory;
  sourceKind: CompanyNetworkSourceKind;
  hubIcao: string;
  destIcao: string;
  destIata: string;
  destCity: string;
  viaIcao?: string;
  viaCity?: string;
  region: Region;
  distanceNm: number;
  eteMinutes: number;
  estFlightTimeDisplay: string;
  outboundFlightNo: string;
  inboundFlightNo: string;
  waveCountPerDay: number;
  weeklyFrequency: number;
  preferredTypes: string[];
  corridorLabelZh?: string;
  corridorLabelEn?: string;
  flightTier?: FlightNumberTier;
  opsRestriction?: string;
  isCargo: boolean;
  isMultiLeg: boolean;
  inRouteBook: boolean;
  existingRouteId?: string;
  routePairPreview: RoutePair;
}

export interface CompanyNetworkDirectory {
  hubIcao: string;
  hubCity: string;
  airlineIcao: string;
  paxDestinationCount: number;
  cargoDestinationCount: number;
  multiLegChainCount: number;
  avgDailyFlights: number;
  entries: CompanyNetworkEntry[];
}

function formatCompactEteRange(eteMin: number): string {
  const low = Math.max(45, Math.floor((eteMin - 15) / 15) * 15);
  const high = Math.max(low + 25, Math.ceil((eteMin + 15) / 15) * 15);
  const fmt = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;
  return `${fmt(low)}–${fmt(high)}`;
}

/**
 * Pure read-only directory of the airline's full hosted network (Core PAX + Background PAX + Cargo Backbone + Multi-Leg Chains).
 * Directly derived from `buildTimetableRoutePool` and `MULTI_LEG_CORRIDOR_DEFS` — NEVER mutates user `routes` or Supabase.
 */
export function buildCompanyNetworkDirectory(
  fleet: Aircraft[],
  routes: RoutePair[],
  profile: PilotProfile,
  customAirports: Record<string, AirportMeta> = {}
): CompanyNetworkDirectory {
  const airlineIcao = (profile.airlineIcao || 'CPA').toUpperCase();
  const callsignPrefix = (profile.callsignPrefix || 'CX').toUpperCase();
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const hubMeta = resolveAirportMeta(homeBase, customAirports);
  const hubCity = hubMeta.city || homeBase;
  const pilotMode = profile.pilotMode === 'FREELANCE' ? 'FREELANCE' : 'CAREER';
  const avoidRussianAirspace = profile.avoidRussianAirspace !== false;

  const airlineFleet = fleet.filter(
    (ac) => (ac.airlineIcao || airlineIcao).toUpperCase() === airlineIcao
  );
  const routePool = buildTimetableRoutePool(routes, airlineFleet, profile, customAirports);

  const userRouteByPair = new Map<string, RoutePair>();
  for (const r of routes) {
    const pairKey = [r.hubIcao.toUpperCase(), r.destIcao.toUpperCase()].sort().join('--');
    if (!userRouteByPair.has(pairKey)) {
      userRouteByPair.set(pairKey, r);
    }
  }

  const entries: CompanyNetworkEntry[] = [];
  let paxDestinationCount = 0;
  let cargoDestinationCount = 0;
  let multiLegChainCount = 0;
  let totalWeeklySingleFlights = 0;

  for (const tpl of routePool) {
    const origIcao = tpl.hubIcao.toUpperCase();
    const origMeta = resolveAirportMeta(origIcao, customAirports);
    const destMeta = resolveAirportMeta(tpl.destIcao, customAirports);
    const pairKey = [origIcao, tpl.destIcao.toUpperCase()].sort().join('--');
    const existing = userRouteByPair.get(pairKey);
    const preferredTypes = getPreferredTypesForTemplate(tpl);
    const estDisplay =
      existing?.estFlightTimeDisplay || formatCompactEteRange(tpl.eteMinutes);
    const sourceKind: CompanyNetworkSourceKind = tpl.isCargo
      ? 'CARGO'
      : tpl.isPersonalRoute
      ? 'PERSONAL'
      : tpl.isBackgroundBoost
      ? 'BACKGROUND'
      : 'CORE';

    if (tpl.isCargo) cargoDestinationCount += 1;
    else paxDestinationCount += 1;

    totalWeeklySingleFlights += tpl.weeklyFrequency * 2;

    const preview: RoutePair = existing || {
      id: `company-preview-${tpl.key}`,
      airlineIcao,
      region: tpl.region,
      city: tpl.destCity,
      hubIcao: origIcao,
      hubIata: origMeta.iata || origIcao.slice(1),
      destIcao: tpl.destIcao,
      destIata: destMeta.iata || tpl.destIcao.slice(1),
      destTimezone: destMeta.timezone || 'UTC',
      outboundFlightNo: tpl.outboundFlightNo,
      inboundFlightNo: tpl.inboundFlightNo,
      distanceNm: tpl.distanceNm,
      distanceDisplay: `~${tpl.distanceNm.toLocaleString()} NM`,
      estFlightTimeDisplay: estDisplay,
      estMinutes: tpl.eteMinutes,
      flightTier: tpl.flightTier,
      opsRestriction: tpl.opsRestriction,
      notes: tpl.isCargo
        ? '全货机骨干网络'
        : tpl.isPersonalRoute
        ? '个人收录航线（AI 托管）'
        : tpl.isBackgroundBoost
        ? '公司高频托管网络'
        : '公司核心定期正班',
      source: 'EXPLORE',
    };

    entries.push({
      id: `dir-${tpl.key}`,
      category: tpl.isCargo ? 'CARGO' : 'PAX',
      sourceKind,
      hubIcao: origIcao,
      destIcao: tpl.destIcao,
      destIata: destMeta.iata || tpl.destIcao.slice(1),
      destCity: tpl.destCity,
      region: tpl.region,
      distanceNm: tpl.distanceNm,
      eteMinutes: tpl.eteMinutes,
      estFlightTimeDisplay: estDisplay,
      outboundFlightNo: tpl.outboundFlightNo,
      inboundFlightNo: tpl.inboundFlightNo,
      waveCountPerDay: tpl.waveHoursLocal.length,
      weeklyFrequency: tpl.weeklyFrequency,
      preferredTypes,
      corridorLabelZh: tpl.corridorLabelZh,
      corridorLabelEn: tpl.corridorLabelEn,
      flightTier: tpl.flightTier,
      opsRestriction: tpl.opsRestriction,
      isCargo: tpl.isCargo,
      isMultiLeg: false,
      inRouteBook: Boolean(existing),
      existingRouteId: existing?.id,
      routePairPreview: preview,
    });
  }

  // Include Multi-Leg Fifth-Freedom & Technical-Stop Chains for CAREER VHHH/CPA
  if (pilotMode === 'CAREER' && homeBase === 'VHHH' && airlineIcao === 'CPA') {
    const usedNums = new Set<string>();
    for (const tpl of routePool) {
      usedNums.add(normalizeFlightNumber(tpl.outboundFlightNo));
      usedNums.add(normalizeFlightNumber(tpl.inboundFlightNo));
    }

    for (const def of MULTI_LEG_CORRIDOR_DEFS) {
      const leg1Corr = buildFlightCorridorPolyline(homeBase, def.viaIcao, {
        avoidRussianAirspace,
        customAirports,
      });
      const leg2Corr = buildFlightCorridorPolyline(def.viaIcao, def.farIcao, {
        avoidRussianAirspace,
        customAirports,
      });
      const dist1 =
        leg1Corr.distanceNm || calculateGreatCircleNm(homeBase, def.viaIcao, customAirports) || 4000;
      const dist2 =
        leg2Corr.distanceNm ||
        calculateGreatCircleNm(def.viaIcao, def.farIcao, customAirports) ||
        4500;
      const totalDist = dist1 + dist2;
      const ete1 = estimateMinutesFromNm(dist1);
      const ete2 = estimateMinutesFromNm(dist2);
      const totalEte = ete1 + ete2;

      const pair = suggestSafeFlightPair(callsignPrefix, def.occRegionLeg2, [], {
        tier: def.isCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP',
        destIcao: def.farIcao,
        seedKey: `dir-ml-${def.key}`,
        excludeNumbers: usedNums,
      });
      const outNo = normalizeFlightNumber(pair.outboundFlightNo);
      const inNo = normalizeFlightNumber(pair.inboundFlightNo);
      usedNums.add(outNo);
      usedNums.add(inNo);

      const farMeta = resolveAirportMeta(def.farIcao, customAirports);
      const existing = userRouteByPair.get([homeBase, def.farIcao.toUpperCase()].sort().join('--'));
      const estDisplay = formatCompactEteRange(totalEte);
      const corridorZh = leg1Corr.isBypass
        ? leg1Corr.corridorLabelZh
        : leg2Corr.isBypass
        ? leg2Corr.corridorLabelZh
        : undefined;
      const corridorEn = leg1Corr.isBypass
        ? leg1Corr.corridorLabelEn
        : leg2Corr.isBypass
        ? leg2Corr.corridorLabelEn
        : undefined;

      multiLegChainCount += 1;
      // Each chain rotation contributes 2 HKG movements (DEP + ARR)
      totalWeeklySingleFlights += def.weeklyFrequency * 2;

      const preview: RoutePair = existing || {
        id: `company-preview-${def.key}`,
        airlineIcao,
        region: def.region,
        city: def.farCity,
        hubIcao: homeBase,
        hubIata: hubMeta.iata || homeBase.slice(1),
        destIcao: def.farIcao,
        destIata: farMeta.iata || def.farIcao.slice(1),
        destTimezone: farMeta.timezone || 'UTC',
        outboundFlightNo: outNo,
        inboundFlightNo: inNo,
        distanceNm: totalDist,
        distanceDisplay: `~${totalDist.toLocaleString()} NM`,
        estFlightTimeDisplay: estDisplay,
        estMinutes: totalEte,
        flightTier: def.isCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP',
        notes: `经停 ${def.viaIcao} (${def.viaCity}) · 第五航权联程`,
        source: 'EXPLORE',
      };

      entries.push({
        id: `dir-${def.key}`,
        category: 'MULTI_LEG',
        sourceKind: 'MULTI_LEG',
        hubIcao: homeBase,
        destIcao: def.farIcao,
        destIata: farMeta.iata || def.farIcao.slice(1),
        destCity: def.farCity,
        viaIcao: def.viaIcao,
        viaCity: def.viaCity,
        region: def.region,
        distanceNm: totalDist,
        eteMinutes: totalEte,
        estFlightTimeDisplay: estDisplay,
        outboundFlightNo: outNo,
        inboundFlightNo: inNo,
        waveCountPerDay: 1,
        weeklyFrequency: def.weeklyFrequency,
        preferredTypes: def.preferredTypes,
        corridorLabelZh: corridorZh,
        corridorLabelEn: corridorEn,
        flightTier: def.isCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP',
        isCargo: def.isCargo,
        isMultiLeg: true,
        inRouteBook: Boolean(existing),
        existingRouteId: existing?.id,
        routePairPreview: preview,
      });
    }
  }

  return {
    hubIcao: homeBase,
    hubCity,
    airlineIcao,
    paxDestinationCount,
    cargoDestinationCount,
    multiLegChainCount,
    avgDailyFlights: Math.round(totalWeeklySingleFlights / 7),
    entries,
  };
}
