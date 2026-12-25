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
  isBackgroundBoost?: boolean;
  routeId?: string;
  flightTier?: FlightNumberTier;
  opsRestriction?: string;
  weeklyFrequency: number; // 1..14 rotations per week (7 = daily, 14 = 2x daily)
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
// Deterministic Hash & Crew Pool
// ============================================================================

function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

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
  return pool[fnv1a32(`${code}::tt-crew::${seedKey}`) % pool.length];
}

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
  return Math.max(65, Math.min(1050, Math.round((nm / 462) * 60 + 28)));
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

  // Europe & North America Flagship Trunks (Central Asia / North Pacific Bypass — feeds B77W / A359 / A35K)
  { icao: 'EGLL', city: '伦敦希思罗', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.5, 8.75, 13.5, 22.75] },
  { icao: 'EGCC', city: '曼彻斯特', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [1.25] },
  { icao: 'LFPG', city: '巴黎戴高乐', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.25, 12.25] },
  { icao: 'EDDF', city: '法兰克福', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [10.5, 23.5] },
  { icao: 'EDDM', city: '慕尼黑', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [1.0] },
  { icao: 'EHAM', city: '阿姆斯特丹', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.75, 12.75] },
  { icao: 'LIMC', city: '米兰马尔彭萨', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [1.5] },
  { icao: 'LIRF', city: '罗马菲乌米奇诺', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 6, waveHoursLocal: [11.75] },
  { icao: 'LEMD', city: '马德里', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [0.0] },
  { icao: 'LEBL', city: '巴塞罗那', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 6, waveHoursLocal: [23.25] },
  { icao: 'LSZH', city: '苏黎世', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 7, waveHoursLocal: [23.75] },
  { icao: 'EBBR', city: '布鲁塞尔', region: '欧洲', occRegion: '欧洲', tier: 'TIER2_EXTRA', weeklyFreq: 6, waveHoursLocal: [0.5] },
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

  // Long-haul / Ultra-long-haul (> 9h): Classic late-night primary wave (22:30-02:30 LT) + selective daytime wave (10:00-13:30 LT)
  const isDaytimeWave = h % 4 === 0;
  const baseHr = isDaytimeWave
    ? 10.0 + ((h >>> 3) % 7) * 0.5
    : 22.5 + ((h >>> 3) % 8) * 0.5; // 22.5 .. 26.0 (wraps into 00:00..02:00 LT next day cleanly)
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
  const poolCacheKey = `${airlineIcao}|${callsignPrefix}|${homeBase}|${pilotMode}|${
    avoidRussianAirspace ? 1 : 0
  }|${hasFreighters ? 1 : 0}|${customKeys}|${routes.length}:${routes
    .slice(0, 12)
    .map((r) => `${r.destIcao}-${r.outboundFlightNo}`)
    .join(',')}`;
  const cachedPool = ROUTE_POOL_CACHE.get(poolCacheKey);
  if (cachedPool) return cachedPool;

  const templates: TimetableRouteTemplate[] = [];
  const seenPaxDest = new Set<string>();
  const usedFlightNos = new Set<string>();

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
    const dest = r.destIcao.toUpperCase();
    if (!dest || dest === homeBase || seenPaxDest.has(dest)) return;
    seenPaxDest.add(dest);

    const occRegion = mapRegionToOccRegion(r.region);
    const corridor = buildFlightCorridorPolyline(homeBase, dest, {
      avoidRussianAirspace,
      customAirports,
    });
    const baseDist =
      r.distanceNm || calculateGreatCircleNm(homeBase, dest, customAirports) || 1800;
    const dist = corridor.isBypass ? Math.max(baseDist, corridor.distanceNm) : baseDist;
    const baseEte = r.estMinutes || estimateMinutesFromNm(baseDist);
    const ete = corridor.isBypass
      ? Math.min(1040, Math.round(baseEte * Math.min(1.16, corridor.detourFactor)))
      : baseEte;
    const pair = ensureSafePair(
      callsignPrefix,
      occRegion,
      dest,
      r.outboundFlightNo,
      r.inboundFlightNo,
      false,
      usedFlightNos,
      r.flightTier
    );
    const baseWave = computePaxWaveConfig(ete, dest, r.flightTier);
    const boostedHours =
      pilotMode === 'CAREER' && homeBase === 'VHHH' ? CORE_HUB_EXTRA_WAVES[dest] : undefined;
    const waveHoursLocal = boostedHours || baseWave.waveHoursLocal;
    const weeklyFreq = boostedHours ? Math.max(7, boostedHours.length * 7) : baseWave.weeklyFreq;
    const activeDaysMask = boostedHours ? [0, 1, 2, 3, 4, 5, 6] : baseWave.activeDaysMask;

    const wavePairs = allocWavePairs(
      waveHoursLocal.length,
      pair,
      occRegion,
      dest,
      false,
      'TIER2_EXTRA'
    );

    templates.push({
      key: `pax-${homeBase}-${dest}`,
      hubIcao: homeBase,
      destIcao: dest,
      destCity: r.city || resolveAirportMeta(dest, customAirports).city || dest,
      region: r.region,
      occRegion,
      distanceNm: dist,
      eteMinutes: ete,
      outboundFlightNo: pair.outboundFlightNo,
      inboundFlightNo: pair.inboundFlightNo,
      extraOutboundFlightNo: wavePairs[1]?.outbound,
      extraInboundFlightNo: wavePairs[1]?.inbound,
      wavePairs,
      isCargo: false,
      inRouteBook,
      isBackgroundBoost: false,
      routeId: inRouteBook ? r.id : undefined,
      flightTier: r.flightTier || 'TIER1_FLAGSHIP',
      opsRestriction: r.opsRestriction,
      weeklyFrequency: weeklyFreq,
      waveHoursLocal,
      activeDaysMask,
      corridorLabelZh: corridor.isBypass ? corridor.corridorLabelZh : undefined,
      corridorLabelEn: corridor.isBypass ? corridor.corridorLabelEn : undefined,
    });
  };

  // 1. User's own Route Book routes for this hub / airline (highest priority, inRouteBook = true)
  for (const r of routes) {
    if (r.hubIcao.toUpperCase() === homeBase) {
      registerPaxRoute(r, true);
    }
  }

  // 2. Career mode: transparently backfill missing built-in core airline routes (inRouteBook = false, NEVER persisted)
  if (pilotMode === 'CAREER') {
    const preset = AIRLINE_PRESETS.find(
      (p) =>
        p.id === profile.activeAirlineId ||
        p.airlineIcao.toUpperCase() === airlineIcao
    );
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
        if (hub.icao === homeBase || seenPaxDest.has(hub.icao)) continue;
        seenPaxDest.add(hub.icao);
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
          destIcao: hub.icao,
          destCity: hub.city || resolveAirportMeta(hub.icao, customAirports).city || hub.icao,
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
      if (fb.icao === homeBase || seenPaxDest.has(fb.icao)) continue;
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
      seenPaxDest.add(fb.icao);
      templates.push({
        key: `pax-fl-${homeBase}-${fb.icao}`,
        hubIcao: homeBase,
        destIcao: fb.icao,
        destCity: resolveAirportMeta(fb.icao, customAirports).city || fb.city,
        region: fb.region,
        occRegion,
        distanceNm: dist,
        eteMinutes: ete,
        outboundFlightNo: normalizeFlightNumber(pair.outboundFlightNo),
        inboundFlightNo: normalizeFlightNumber(pair.inboundFlightNo),
        isCargo: false,
        inRouteBook: false,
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
        destIcao: hub.icao,
        destCity: hub.city || resolveAirportMeta(hub.icao, customAirports).city || hub.icao,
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

function getPreferredTypesForTemplate(tpl: TimetableRouteTemplate): string[] {
  if (tpl.isCargo) {
    if (tpl.eteMinutes <= 560) return ['B744F', 'B748F'];
    if (tpl.eteMinutes <= 840) return ['B748F', 'B744F'];
    return ['B748F'];
  }
  if (tpl.eteMinutes <= 210) {
    return ['A21N', 'B773', 'A333', 'A359'];
  }
  if (tpl.eteMinutes <= 330) {
    return ['B773', 'A333', 'A21N', 'A359', 'B77W'];
  }
  if (tpl.eteMinutes <= 450) {
    return ['A333', 'B773', 'A359', 'B77W'];
  }
  if (tpl.eteMinutes <= 660) {
    return ['A359', 'B77W', 'A35K', 'A333'];
  }
  return ['A35K', 'A359', 'B77W'];
}

function getTurnaroundMinutesForTemplate(tpl: TimetableRouteTemplate): {
  outTurnMin: number;
  baseTurnMin: number;
} {
  if (tpl.isCargo) {
    return tpl.eteMinutes > 540
      ? { outTurnMin: 210, baseTurnMin: 240 }
      : { outTurnMin: 150, baseTurnMin: 180 };
  }
  if (tpl.eteMinutes <= 240) {
    return { outTurnMin: 75, baseTurnMin: 105 };
  }
  if (tpl.eteMinutes <= 480) {
    return { outTurnMin: 110, baseTurnMin: 150 };
  }
  return { outTurnMin: 180, baseTurnMin: 240 };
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
  const routeKey = `${routes.length}:${routes
    .slice(0, 12)
    .map((r) => `${r.destIcao}-${r.outboundFlightNo}`)
    .join(',')}`;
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
  const homeCity = resolveAirportMeta(homeBase, customAirports).city || homeBase;
  const pilotMode = profile.pilotMode === 'FREELANCE' ? 'FREELANCE' : 'CAREER';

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
        const recAtdMs = latestPastLog.ataMs + restMin * 60_000;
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
          originCity: resolveAirportMeta(arrIcao, customAirports).city || arrIcao,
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
          crewLabel: pickAiCrewLabel(airlineIcao, recSlotId),
          status: recStatus,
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
    outFlightNo: string;
    inFlightNo: string;
    outEtdMs: number;
    outEtaMs: number;
    inEtdMs: number;
    inEtaMs: number;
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

      tpl.waveHoursLocal.forEach((waveHrLocal, waveIdx) => {
        const depLocalMs = localDayStartMs + Math.round(waveHrLocal * 3600_000);
        const outEtdMs = depLocalMs - hubOffsetMs;
        const outEtaMs = outEtdMs + tpl.eteMinutes * 60_000;
        const inEtdMs = outEtaMs + outTurnMin * 60_000;
        const inEtaMs = inEtdMs + tpl.eteMinutes * 60_000;

        // Include if either outbound or inbound touches [windowStartMs, windowEndMs]
        if (inEtaMs < windowStartMs || outEtdMs > windowEndMs) return;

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
          homeBase,
          tpl.destIcao,
          outFlightNo,
          outEtdMs
        );
        const inSlotId = makeTimetableSlotId(
          airlineIcao,
          tpl.destIcao,
          homeBase,
          inFlightNo,
          inEtdMs
        );

        rawRotations.push({
          tpl,
          outFlightNo,
          inFlightNo,
          outEtdMs,
          outEtaMs,
          inEtdMs,
          inEtaMs,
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

  // Seed recovery legs into slotsByReg (and slots if within window)
  for (const [regUpper, recList] of Object.entries(recoveryLegsByReg)) {
    for (const rec of recList) {
      if (rec.etaMs >= windowStartMs && rec.etdMs <= windowEndMs) {
        slots.push(rec);
        slotsById[rec.slotId] = rec;
      }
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
    const needStart = rot.outEtdMs - 60 * 60_000;
    const needEnd = rot.inEtaMs + rot.baseTurnMin * 60_000;
    const preferredTypes = getPreferredTypesForTemplate(rot.tpl);
    const seed = fnv1a32(rot.rotationId);

    const pickLeastLoadedInType = (list: Aircraft[]): Aircraft | null => {
      let bestAc: Aircraft | null = null;
      let bestMinutes = Infinity;
      let bestFreeMs = Infinity;
      let bestTie = Infinity;

      for (let i = 0; i < list.length; i += 1) {
        const ac = list[i];
        const tp = ac.type.toUpperCase();
        if (isCargoAircraftType(tp) !== rot.tpl.isCargo) continue;
        if (getAircraftMaxEteMinutes(tp) < rot.tpl.eteMinutes) continue;
        if (tp === 'B773' && (rot.tpl.distanceNm > 3750 || rot.tpl.eteMinutes > 450)) continue;
        const reg = ac.registration.toUpperCase();
        const busy = tailBusyIntervals.get(reg) || [];
        if (hasIntervalOverlap(busy, needStart, needEnd)) continue;

        const mins = tailAssignedMinutes.get(reg) || 0;
        const lastFree = tailLastFreeMs.get(reg) || 0;
        const tie = (i + seed) % list.length;
        if (
          mins < bestMinutes ||
          (mins === bestMinutes && lastFree < bestFreeMs) ||
          (mins === bestMinutes && lastFree === bestFreeMs && tie < bestTie)
        ) {
          bestAc = ac;
          bestMinutes = mins;
          bestFreeMs = lastFree;
          bestTie = tie;
        }
      }
      return bestAc;
    };

    // Sort all eligible preferred types by LOWEST current utilization ratio (assignedRotations / fleetTypeCount)
    const rankedTypes = preferredTypes
      .filter((tp) => {
        const list = fleetByType.get(tp);
        if (!list || list.length === 0) return false;
        if (isCargoAircraftType(tp) !== rot.tpl.isCargo) return false;
        if (getAircraftMaxEteMinutes(tp) < rot.tpl.eteMinutes) return false;
        if (tp === 'B773' && (rot.tpl.distanceNm > 3750 || rot.tpl.eteMinutes > 450)) return false;
        return true;
      })
      .sort((a, b) => {
        const sizeA = Math.max(1, (fleetByType.get(a) || []).length);
        const sizeB = Math.max(1, (fleetByType.get(b) || []).length);
        const utilA = (typeAssignedRotations.get(a) || 0) / sizeA;
        const utilB = (typeAssignedRotations.get(b) || 0) / sizeB;
        if (Math.abs(utilA - utilB) > 0.0001) return utilA - utilB;
        return ((seed + a.charCodeAt(0)) % 7) - ((seed + b.charCodeAt(0)) % 7);
      });

    // Pass 1: Least-utilized compatible preferred type first
    for (const tp of rankedTypes) {
      const found = pickLeastLoadedInType(fleetByType.get(tp) || []);
      if (found) return found;
    }

    // Pass 2: Any remaining compatible aircraft in airline fleet
    return pickLeastLoadedInType(assignableFleet);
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
      addBusy(regUpper, rot.outEtdMs - 45 * 60_000, freeAtMs);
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
          originIcao: homeBase,
          originCity: homeCity,
          destIcao: rot.tpl.destIcao,
          destCity: rot.tpl.destCity,
          region: rot.tpl.region,
          distanceNm: rot.tpl.distanceNm,
          durationMin: rot.tpl.eteMinutes,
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
          cruiseFl: pickCruiseFl(rot.tpl.eteMinutes, rot.tpl.isCargo, true, rot.outSlotId),
          crewLabel: claimedOutTask
            ? 'PIC / Crew'
            : pickAiCrewLabel(airlineIcao, rot.outSlotId),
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
          destIcao: homeBase,
          destCity: homeCity,
          region: rot.tpl.region,
          distanceNm: rot.tpl.distanceNm,
          durationMin: rot.tpl.eteMinutes,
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
          cruiseFl: pickCruiseFl(rot.tpl.eteMinutes, rot.tpl.isCargo, false, rot.inSlotId),
          crewLabel: claimedInTask
            ? 'PIC / Crew'
            : pickAiCrewLabel(airlineIcao, rot.inSlotId),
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
    if (outSlot) {
      if (outSlot.etaMs >= windowStartMs && outSlot.etdMs <= windowEndMs) {
        slots.push(outSlot);
        slotsById[outSlot.slotId] = outSlot;
      }
      regArr.push(outSlot);
    }
    if (inSlot) {
      if (inSlot.etaMs >= windowStartMs && inSlot.etdMs <= windowEndMs) {
        slots.push(inSlot);
        slotsById[inSlot.slotId] = inSlot;
      }
      regArr.push(inSlot);
    }
      slotsByReg[regUpper] = regArr;
    }
  };

  // Priority 1: Core passenger routes (guaranteed 36/36 100% weekly coverage)
  assignRotationBatch(
    rawRotations.filter((r) => !r.tpl.isBackgroundBoost && !r.tpl.isCargo)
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
        const etd0 = depLocalMs - hubOffsetMs;
        const eta0 = etd0 + ete1 * 60_000;
        const etd1 = eta0 + def.midTurnMin * 60_000;
        const eta1 = etd1 + ete2 * 60_000;
        const etd2 = eta1 + farTurnAiMin * 60_000;
        const eta2 = etd2 + ete2 * 60_000;
        const etd3 = eta2 + def.midTurnMin * 60_000;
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
            crewLabel: cTask ? 'PIC / Crew' : pickAiCrewLabel(airlineIcao, ls.slotId),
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
          if (slotObj.etaMs >= windowStartMs && slotObj.etdMs <= windowEndMs) {
            slots.push(slotObj);
            slotsById[slotObj.slotId] = slotObj;
          }
          slotsByReg[legRegUpper] = [...(slotsByReg[legRegUpper] || []), slotObj];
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

  // Priority 3: High-Frequency Background Mainline PAX & Full Cargo Backbone Waves (load-balanced across all 8 types)
  assignRotationBatch(
    rawRotations.filter((r) => Boolean(r.tpl.isBackgroundBoost) || r.tpl.isCargo)
  );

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
      const hay = `${slot.flightNumber} ${slot.originIcao} ${slot.destIcao} ${slot.originCity} ${slot.destCity} ${slot.aircraftReg} ${slot.aircraftType}`.toUpperCase();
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

  // Fallback: next-day fixed cycle offset = 24h + realistic 3h ground turn = 27h (1620m, always >= 22h)
  const fallbackTurnMin = Math.max(preferredMinRestHours * 60, 27 * 60);
  const fallbackEtdMs = outEtaMs + fallbackTurnMin * 60_000;
  const fallbackEtaMs = fallbackEtdMs + params.eteMinutes * 60_000;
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
// P19.2 Read-Only Full Company Network Directory (Zero Route-Book / Cloud Bloat)
// ============================================================================

export type CompanyNetworkCategory = 'PAX' | 'CARGO' | 'MULTI_LEG';
export type CompanyNetworkSourceKind = 'CORE' | 'BACKGROUND' | 'CARGO' | 'MULTI_LEG';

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

  const userRouteByDest = new Map<string, RoutePair>();
  for (const r of routes) {
    if (r.hubIcao.toUpperCase() === homeBase) {
      userRouteByDest.set(r.destIcao.toUpperCase(), r);
    }
  }

  const entries: CompanyNetworkEntry[] = [];
  let paxDestinationCount = 0;
  let cargoDestinationCount = 0;
  let multiLegChainCount = 0;
  let totalWeeklySingleFlights = 0;

  for (const tpl of routePool) {
    const destMeta = resolveAirportMeta(tpl.destIcao, customAirports);
    const existing = userRouteByDest.get(tpl.destIcao.toUpperCase());
    const preferredTypes = getPreferredTypesForTemplate(tpl);
    const estDisplay =
      existing?.estFlightTimeDisplay || formatCompactEteRange(tpl.eteMinutes);
    const sourceKind: CompanyNetworkSourceKind = tpl.isCargo
      ? 'CARGO'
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
      hubIcao: homeBase,
      hubIata: hubMeta.iata || homeBase.slice(1),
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
        : tpl.isBackgroundBoost
        ? '公司高频托管网络'
        : '公司核心定期正班',
      source: 'EXPLORE',
    };

    entries.push({
      id: `dir-${tpl.key}`,
      category: tpl.isCargo ? 'CARGO' : 'PAX',
      sourceKind,
      hubIcao: homeBase,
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
      const existing = userRouteByDest.get(def.farIcao.toUpperCase());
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
