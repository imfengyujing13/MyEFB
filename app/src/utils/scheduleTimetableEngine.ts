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
  isCargo: boolean;
  inRouteBook: boolean;
  routeId?: string;
  flightTier?: FlightNumberTier;
  opsRestriction?: string;
  weeklyFrequency: number; // 1..14 rotations per week (7 = daily, 14 = 2x daily)
  waveHoursLocal: number[]; // Home base local departure hours (24h, e.g. [8.5, 17.5] or [23.5])
  activeDaysMask: number[]; // Day-of-week indices [0..6] (0=Sun..6=Sat)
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
  cacheHit: boolean;
  computeMs: number;
}

export function getOperatingDayKey(utcMs: number, hubOffsetMs: number): string {
  if (!Number.isFinite(utcMs)) return '1970-01-01';
  return new Date(utcMs + hubOffsetMs).toISOString().slice(0, 10);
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
  return Math.max(65, Math.min(960, Math.round((nm / 455) * 60 + 28)));
}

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
  { icao: 'ZSPD', city: '上海浦东', region: '大中华', occRegion: '中国大陆', weeklyFreq: 7, waveHoursLocal: [2.0, 14.5] },
  { icao: 'RJAA', city: '东京成田', region: '日韩', occRegion: '日韩港台', weeklyFreq: 7, waveHoursLocal: [1.5] },
  { icao: 'RKSI', city: '首尔仁川', region: '日韩', occRegion: '日韩港台', weeklyFreq: 7, waveHoursLocal: [3.0] },
  { icao: 'WSSS', city: '新加坡', region: '东南亚', occRegion: '东南亚', weeklyFreq: 7, waveHoursLocal: [4.0] },
  { icao: 'YSSY', city: '悉尼', region: '大洋洲', occRegion: '大洋洲', weeklyFreq: 5, waveHoursLocal: [1.0] },
  { icao: 'OMDB', city: '迪拜', region: '中东', occRegion: '中东/非洲', weeklyFreq: 7, waveHoursLocal: [0.5] },
  { icao: 'PANC', city: '安克雷奇', region: '北美', occRegion: '北美', weeklyFreq: 7, waveHoursLocal: [15.0] },
  { icao: 'EDDF', city: '法兰克福', region: '欧洲', occRegion: '欧洲', weeklyFreq: 7, waveHoursLocal: [23.5] },
  { icao: 'EHAM', city: '阿姆斯特丹', region: '欧洲', occRegion: '欧洲', weeklyFreq: 6, waveHoursLocal: [0.75] },
  { icao: 'EGLL', city: '伦敦希思罗', region: '欧洲', occRegion: '欧洲', weeklyFreq: 5, waveHoursLocal: [2.25] },
  { icao: 'KLAX', city: '洛杉矶', region: '北美', occRegion: '北美', weeklyFreq: 6, waveHoursLocal: [16.0] },
  { icao: 'KJFK', city: '纽约肯尼迪', region: '北美', occRegion: '北美', weeklyFreq: 5, waveHoursLocal: [13.5] },
  { icao: 'KIAH', city: '休斯顿', region: '北美', occRegion: '北美', weeklyFreq: 4, waveHoursLocal: [14.0] },
  { icao: 'KMIA', city: '迈阿密', region: '北美', occRegion: '北美', weeklyFreq: 4, waveHoursLocal: [15.5] },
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

  const templates: TimetableRouteTemplate[] = [];
  const seenPaxDest = new Set<string>();
  const usedFlightNos = new Set<string>();

  const registerPaxRoute = (r: RoutePair, inRouteBook: boolean) => {
    const dest = r.destIcao.toUpperCase();
    if (!dest || dest === homeBase || seenPaxDest.has(dest)) return;
    seenPaxDest.add(dest);

    const occRegion = mapRegionToOccRegion(r.region);
    const dist =
      r.distanceNm || calculateGreatCircleNm(homeBase, dest, customAirports) || 1800;
    const ete = r.estMinutes || estimateMinutesFromNm(dist);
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
    const wave = computePaxWaveConfig(ete, dest, r.flightTier);

    // For 2x daily short-haul waves, allocate a clean TIER2_EXTRA second pair so two aircraft NEVER share a flight number simultaneously
    let extraPair: { outbound: string; inbound: string } | undefined;
    if (wave.waveHoursLocal.length >= 2) {
      const candidate = suggestSafeFlightPair(callsignPrefix, occRegion, [], {
        tier: 'TIER2_EXTRA',
        excludeNumbers: usedFlightNos,
      });
      usedFlightNos.add(normalizeFlightNumber(candidate.outboundFlightNo));
      usedFlightNos.add(normalizeFlightNumber(candidate.inboundFlightNo));
      extraPair = {
        outbound: normalizeFlightNumber(candidate.outboundFlightNo),
        inbound: normalizeFlightNumber(candidate.inboundFlightNo),
      };
    }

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
      extraOutboundFlightNo: extraPair?.outbound,
      extraInboundFlightNo: extraPair?.inbound,
      isCargo: false,
      inRouteBook,
      routeId: inRouteBook ? r.id : undefined,
      flightTier: r.flightTier || 'TIER1_FLAGSHIP',
      opsRestriction: r.opsRestriction,
      weeklyFrequency: wave.weeklyFreq,
      waveHoursLocal: wave.waveHoursLocal,
      activeDaysMask: wave.activeDaysMask,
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
  const hasFreighters = fleet.some(
    (ac) =>
      (ac.airlineIcao || airlineIcao).toUpperCase() === airlineIcao &&
      isCargoAircraftType(ac.type)
  );
  if (hasFreighters) {
    for (const hub of CARGO_BACKBONE_HUBS) {
      if (hub.icao === homeBase) continue;
      const dist = calculateGreatCircleNm(homeBase, hub.icao, customAirports) || 2800;
      const ete = estimateMinutesFromNm(dist);
      const pair = suggestSafeFlightPair(callsignPrefix, hub.occRegion, [], {
        tier: 'TIER4_CARGO',
        excludeNumbers: usedFlightNos,
      });
      const outNo = normalizeFlightNumber(pair.outboundFlightNo);
      const inNo = normalizeFlightNumber(pair.inboundFlightNo);
      usedFlightNos.add(outNo);
      usedFlightNos.add(inNo);

      let extraCargo: { outbound: string; inbound: string } | undefined;
      if (hub.waveHoursLocal.length >= 2) {
        const second = suggestSafeFlightPair(callsignPrefix, hub.occRegion, [], {
          tier: 'TIER4_CARGO',
          excludeNumbers: usedFlightNos,
        });
        usedFlightNos.add(normalizeFlightNumber(second.outboundFlightNo));
        usedFlightNos.add(normalizeFlightNumber(second.inboundFlightNo));
        extraCargo = {
          outbound: normalizeFlightNumber(second.outboundFlightNo),
          inbound: normalizeFlightNumber(second.inboundFlightNo),
        };
      }

      const h = fnv1a32(`cargo-wave::${hub.icao}`);
      templates.push({
        key: `cargo-${homeBase}-${hub.icao}`,
        hubIcao: homeBase,
        destIcao: hub.icao,
        destCity: resolveAirportMeta(hub.icao, customAirports).city || hub.city,
        region: hub.region,
        occRegion: hub.occRegion,
        distanceNm: dist,
        eteMinutes: ete,
        outboundFlightNo: outNo,
        inboundFlightNo: inNo,
        extraOutboundFlightNo: extraCargo?.outbound,
        extraInboundFlightNo: extraCargo?.inbound,
        isCargo: true,
        inRouteBook: false,
        flightTier: 'TIER4_CARGO',
        weeklyFrequency: hub.weeklyFreq,
        waveHoursLocal: hub.waveHoursLocal,
        activeDaysMask: buildActiveDaysMask(hub.weeklyFreq, h),
      });
    }
  }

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
  const activeKey = dispatches
    .filter((d) => d.status !== 'COMPLETED')
    .map(
      (d) =>
        `${d.id}:${d.status}:${d.aircraftReg}:${d.outbound?.aircraftReg || ''}:${
          d.inbound?.aircraftReg || ''
        }:${d.outbound?.flightNo || ''}:${d.inbound?.flightNo || ''}:${
          d.scheduledSlotId || ''
        }:${d.scheduledInboundSlotId || ''}:${d.outbound?.etdUtc || ''}:${
          d.outbound?.ataUtc || ''
        }:${d.inbound?.etdUtc || ''}`
    )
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
  return `${minuteBucket}::${airline}::${base}::${mode}::${fleetKey}::${routeKey}::${activeKey}::${logKey}`;
}

export function clearTimetableCache(): void {
  TIMETABLE_CACHE.clear();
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

    const taskRegs = new Set<string>([task.aircraftReg.toUpperCase()]);
    if (task.outbound?.aircraftReg) taskRegs.add(task.outbound.aircraftReg.toUpperCase());
    if (task.inbound?.aircraftReg) taskRegs.add(task.inbound.aircraftReg.toUpperCase());

    const isActivelyOperating =
      task.status === 'OUTBOUND' ||
      task.status === 'TURNAROUND' ||
      task.status === 'INBOUND';

    const firstEtdMs = new Date(
      task.outbound?.atdUtc ||
        task.outbound?.etdUtc ||
        task.inbound?.atdUtc ||
        task.inbound?.etdUtc ||
        task.createdAtUtc
    ).getTime();
    const lastEtaMs = new Date(
      task.inbound?.etaUtc ||
        task.outbound?.etaUtc ||
        new Date(firstEtdMs + 6 * 3600_000).toISOString()
    ).getTime();

    // Unclaimed-slot manual SCHEDULED tasks or imminent (<2h) claimed tasks lock the tail as USER_ACTIVE now;
    // future claimed slots (>2h away) reserve their time window so AI still flies prior legs cleanly to hand over!
    const isImminent =
      isActivelyOperating ||
      !task.scheduledSlotId ||
      (Number.isFinite(firstEtdMs) && firstEtdMs <= simNowMs + 2 * 3600_000);

    for (const r of taskRegs) {
      if (isImminent) hardUserBusyRegs.add(r);
      if (Number.isFinite(firstEtdMs) && Number.isFinite(lastEtaMs)) {
        addBusy(r, firstEtdMs - 90 * 60_000, Math.max(lastEtaMs, firstEtdMs + 120 * 60_000) + 90 * 60_000);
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

        const outFlightNo =
          waveIdx === 1 && tpl.extraOutboundFlightNo
            ? tpl.extraOutboundFlightNo
            : tpl.outboundFlightNo;
        const inFlightNo =
          waveIdx === 1 && tpl.extraInboundFlightNo
            ? tpl.extraInboundFlightNo
            : tpl.inboundFlightNo;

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

  const pickTailForRotation = (rot: RawRotationInstance): Aircraft | null => {
    const needStart = rot.outEtdMs - 60 * 60_000;
    const needEnd = rot.inEtaMs + rot.baseTurnMin * 60_000;
    const preferredTypes = getPreferredTypesForTemplate(rot.tpl);
    const seed = fnv1a32(rot.rotationId);

    const tryCandidates = (list: Aircraft[]): Aircraft | null => {
      if (list.length === 0) return null;
      const offset = seed % list.length;
      for (let i = 0; i < list.length; i += 1) {
        const ac = list[(offset + i) % list.length];
        if (isCargoAircraftType(ac.type) !== rot.tpl.isCargo) continue;
        if (getAircraftMaxEteMinutes(ac.type) < rot.tpl.eteMinutes) continue;
        const busy = tailBusyIntervals.get(ac.registration.toUpperCase()) || [];
        if (!hasIntervalOverlap(busy, needStart, needEnd)) {
          return ac;
        }
      }
      return null;
    };

    // Pass 1: Preferred aircraft types in priority order
    for (const tp of preferredTypes) {
      const found = tryCandidates(fleetByType.get(tp) || []);
      if (found) return found;
    }

    // Pass 2: Any compatible range/cargo aircraft in airline fleet
    return tryCandidates(assignableFleet);
  };

  for (const rot of rawRotations) {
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
    // Reserve tail interval (only if not already reserved by claimedTask)
    if (!claimedTask) {
      addBusy(regUpper, rot.outEtdMs - 45 * 60_000, rot.inEtaMs + rot.baseTurnMin * 60_000);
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
      paxTemplates = snap.routePool.filter((t) => !t.isCargo);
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
      slot,
    });
  }

  // Also project any non-timetable manual user dispatches at this airport into FIDS so user's own flights always appear
  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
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
// P18.3 Overnight Turnaround & Next-Cycle Fixed Return Alignment Helper
// ============================================================================

export interface OvernightReturnMatch {
  inboundSlot?: ScheduledFlightSlot;
  inboundEtdUtc: string;
  inboundEtaUtc: string;
  turnaroundMinutes: number;
  recommendedAircraftReg: string;
  recommendedAircraftType: string;
  swappedTail: boolean;
}

/**
 * Resolves the next fixed-schedule return departure after an overnight crew rest (>= 14h after outbound ETA)
 * and automatically recommends a fresh compatible tail arriving at the outstation for that return leg,
 * so the outbound aircraft can return via AI crew after 2.5-3.5h instead of sitting idle for 27 hours.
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
}): OvernightReturnMatch {
  const outstation = params.outstationIcao.trim().toUpperCase();
  const homeBase = params.homeBaseIcao.trim().toUpperCase();
  const outRegUpper = params.outboundAircraftReg.trim().toUpperCase();
  const outTypeUpper = params.outboundAircraftType.trim().toUpperCase();
  const outEtaMs = new Date(params.outboundEtaUtc).getTime();
  const minRestMs = (params.minRestHours ?? 14) * 3600_000;
  const targetMinEtdMs = outEtaMs + minRestMs;

  // 1. Search timetable for the next cycle's fixed inbound departure (outstation -> homeBase) after overnight rest
  const candidateInbound = params.timetable.slots
    .filter(
      (s) =>
        s.originIcao.toUpperCase() === outstation &&
        s.destIcao.toUpperCase() === homeBase &&
        s.etdMs >= targetMinEtdMs &&
        isCargoAircraftType(s.aircraftType) === isCargoAircraftType(outTypeUpper)
    )
    .sort((a, b) => a.etdMs - b.etdMs)[0];

  // Helper to select a distinct compatible tail for overnight crew handover (never deadlock on outbound tail)
  const pickFreshCompatibleTail = (preferredReg?: string): Aircraft | undefined => {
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
      const idx = fnv1a32(`overnight-swap::${outstation}::${outEtaMs}`) % sameTypeDiffReg.length;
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
      const idx = fnv1a32(`overnight-swap-compat::${outstation}::${outEtaMs}`) % compatDiffReg.length;
      return compatDiffReg[idx];
    }
    return undefined;
  };

  if (candidateInbound) {
    const turnaroundMinutes = Math.max(
      12 * 60,
      Math.round((candidateInbound.etdMs - outEtaMs) / 60_000)
    );
    const swapTail = pickFreshCompatibleTail(candidateInbound.aircraftReg);
    const recReg = swapTail?.registration || candidateInbound.aircraftReg || params.outboundAircraftReg;
    const recType = swapTail?.type || candidateInbound.aircraftType || params.outboundAircraftType;
    return {
      inboundSlot: candidateInbound,
      inboundEtdUtc: candidateInbound.etdUtc,
      inboundEtaUtc: candidateInbound.etaUtc,
      turnaroundMinutes,
      recommendedAircraftReg: recReg,
      recommendedAircraftType: recType,
      swappedTail: recReg.toUpperCase() !== outRegUpper,
    };
  }

  // Fallback: next-day fixed cycle offset = 24h + realistic 3h ground turn = 27h (1620m)
  const fallbackTurnMin = 27 * 60;
  const fallbackEtdMs = outEtaMs + fallbackTurnMin * 60_000;
  const fallbackEtaMs = fallbackEtdMs + params.eteMinutes * 60_000;
  const swapTail = pickFreshCompatibleTail();
  const recReg = swapTail?.registration || params.outboundAircraftReg;
  const recType = swapTail?.type || params.outboundAircraftType;
  return {
    inboundEtdUtc: new Date(fallbackEtdMs).toISOString(),
    inboundEtaUtc: new Date(fallbackEtaMs).toISOString(),
    turnaroundMinutes: fallbackTurnMin,
    recommendedAircraftReg: recReg,
    recommendedAircraftType: recType,
    swappedTail: recReg.toUpperCase() !== outRegUpper,
  };
}
