import { getAllGlobalAirportsList } from '../data/airportDb';
import { DEFAULT_AIRAC_CYCLE } from '../data/seedData';
import {
  buildSimbriefDispatchUrl,
  type SimbriefDispatchUrlParams,
  type SimbriefDispatchUrlResult,
} from '../services/simbriefService';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DestinationTier,
  DispatchTask,
  FlightLogEntry,
  FlightNumberTier,
  PilotDivision,
  PilotProfile,
  Region,
  RoutePair,
  SimbriefUnits,
  TaskLeg,
  TripType,
} from '../types/efb';
import {
  getAircraftCapacitySpec,
  getAircraftMaxEteMinutes,
  isCargoAircraftType,
} from './aircraftSpecs';
import {
  checkFlightNumberConflicts,
  classifyFlightNumberTier,
  extractFlightNumericPart,
  FlightNumberGuardResult,
  inferTierFromFlightNumber,
  isFlightNumberInExpectedTierBand,
  normalizeFlightNumber,
  suggestSafeFlightPair,
} from './flightNumberGuard';
import {
  AircraftLiveSnapshot,
  AircraftLiveState,
  computeLivingFleetSnapshot,
  LivingFleetOverview,
} from './livingFleetEngine';
import {
  AirlineTimetableSnapshot,
  OvernightReturnOption,
  resolveOvernightReturnAlignment,
  roundUpToScheduleStep,
  ScheduledChainInstance,
  ScheduledFlightSlot,
} from './scheduleTimetableEngine';
import { isPolarRoute } from './flightOpsUtils';
import {
  addMinutesUtc,
  calculateGreatCircleNm,
  diffMinutesUtc,
  formatDurationMinutes,
  getActiveClockDate,
  getActiveClockIso,
  getAirportLocalParts,
  resolveAirportMeta,
} from './timeUtils';

export { buildSimbriefDispatchUrl, type SimbriefDispatchUrlParams, type SimbriefDispatchUrlResult };

export type FtlStandard = 'STRICT' | 'FLEXIBLE';

export type DurationBucket =
  | 'ALL'
  | '1-6'
  | '6-8'
  | '8-10'
  | '10-12'
  | '12-14'
  | '14-16';

export type TimeMetric = 'FLIGHT' | 'BLOCK';

export type OccRegion =
  | '中国大陆'
  | '日韩港台'
  | '东南亚'
  | '大洋洲'
  | '欧洲'
  | '北美'
  | '拉美/南美'
  | '中东/非洲';

export type RouteSourceFilter = 'ALL' | 'CATALOG' | 'TYPE_A' | 'TYPE_B';

export type DestinationTierFilter = 'ALL' | DestinationTier;

export const OCC_DESTINATION_TIERS: Array<{
  id: DestinationTierFilter;
  labelZh: string;
  labelEn: string;
}> = [
  { id: 'ALL', labelZh: '全部级别', labelEn: 'All Tiers' },
  { id: 'MEGA_HUB', labelZh: '国际枢纽', labelEn: 'Mega Hub' },
  { id: 'METRO', labelZh: '一线都会', labelEn: 'Metro' },
  { id: 'REGIONAL_CITY', labelZh: '二线特色', labelEn: 'Regional' },
  { id: 'HIDDEN_GEM', labelZh: '小众宝藏', labelEn: 'Hidden Gem' },
];

export const DESTINATION_TIER_BY_ICAO: Record<string, DestinationTier> = {
  // Mega Hubs
  VHHH: 'MEGA_HUB',
  EGLL: 'MEGA_HUB',
  LFPG: 'MEGA_HUB',
  EDDF: 'MEGA_HUB',
  EHAM: 'MEGA_HUB',
  KJFK: 'MEGA_HUB',
  KLAX: 'MEGA_HUB',
  KSFO: 'MEGA_HUB',
  KDFW: 'MEGA_HUB',
  OMDB: 'MEGA_HUB',
  OTHH: 'MEGA_HUB',
  WSSS: 'MEGA_HUB',
  RJAA: 'MEGA_HUB',
  RJTT: 'MEGA_HUB',
  RKSI: 'MEGA_HUB',
  VTBS: 'MEGA_HUB',
  ZBAA: 'MEGA_HUB',
  ZBAD: 'MEGA_HUB',
  ZSPD: 'MEGA_HUB',
  YSSY: 'MEGA_HUB',
  LTFM: 'MEGA_HUB',
  RCTP: 'MEGA_HUB',

  // Metro (Tier-1 global/regional metropolises)
  CYVR: 'METRO',
  KSEA: 'METRO',
  KBOS: 'METRO',
  CYUL: 'METRO',
  KAUS: 'METRO',
  KIAH: 'METRO',
  KMIA: 'METRO',
  MMMX: 'METRO',
  SBGR: 'METRO',
  SCEL: 'METRO',
  SAEZ: 'METRO',
  LOWW: 'METRO',
  LPPT: 'METRO',
  EIDW: 'METRO',
  LGAV: 'METRO',
  ENGM: 'METRO',
  ESSA: 'METRO',
  EFHK: 'METRO',
  EKCH: 'METRO',
  LEMD: 'METRO',
  NZAA: 'METRO',
  YMML: 'METRO',
  RJBB: 'METRO',
  WMKK: 'METRO',
  RPLL: 'METRO',
  FACT: 'METRO',
  HECA: 'METRO',
  ZSSS: 'METRO',
  ZUTF: 'METRO',
  ZUUU: 'METRO',

  // Regional Cities (secondary / distinctive cities)
  PHNL: 'REGIONAL_CITY',
  YBCS: 'REGIONAL_CITY',
  YPPH: 'REGIONAL_CITY',
  NZCH: 'REGIONAL_CITY',
  RJGG: 'REGIONAL_CITY',
  RJFF: 'REGIONAL_CITY',
  RJCC: 'REGIONAL_CITY',
  ROAH: 'REGIONAL_CITY',
  VVNB: 'REGIONAL_CITY',
  RPVM: 'REGIONAL_CITY',
  HKJK: 'REGIONAL_CITY',
  GMMN: 'REGIONAL_CITY',
  CYHZ: 'REGIONAL_CITY',
  ZUCK: 'REGIONAL_CITY',
  ZLXY: 'REGIONAL_CITY',
  ZHHH: 'REGIONAL_CITY',
  ZPPP: 'REGIONAL_CITY',
  ZUGY: 'REGIONAL_CITY',
  ZSQD: 'REGIONAL_CITY',
  ZSAM: 'REGIONAL_CITY',
  ZJSY: 'REGIONAL_CITY',
  ZYHB: 'REGIONAL_CITY',
  ZWWW: 'REGIONAL_CITY',

  // Hidden Gems (scenic / island / challenging approaches)
  NZQN: 'HIDDEN_GEM',
  VRMM: 'HIDDEN_GEM',
  WADD: 'HIDDEN_GEM',
  NTAA: 'HIDDEN_GEM',
  FIMP: 'HIDDEN_GEM',
  PANC: 'HIDDEN_GEM',
  LPMA: 'HIDDEN_GEM',
  LDDU: 'HIDDEN_GEM',
  BIKF: 'HIDDEN_GEM',
  WBKK: 'HIDDEN_GEM',
  VTSP: 'HIDDEN_GEM',
  VTCC: 'HIDDEN_GEM',
  VVPQ: 'HIDDEN_GEM',
  ZPLJ: 'HIDDEN_GEM',
  ZGKL: 'HIDDEN_GEM',
};

export function getDestinationTier(
  icao: string,
  explicitTier?: DestinationTier
): DestinationTier {
  if (explicitTier) return explicitTier;
  return DESTINATION_TIER_BY_ICAO[(icao || '').trim().toUpperCase()] || 'REGIONAL_CITY';
}

export function getDestinationTierMeta(tier: DestinationTier): {
  labelZh: string;
  labelEn: string;
} {
  switch (tier) {
    case 'MEGA_HUB':
      return { labelZh: '国际枢纽', labelEn: 'Mega Hub' };
    case 'METRO':
      return { labelZh: '一线都会', labelEn: 'Metro' };
    case 'REGIONAL_CITY':
      return { labelZh: '二线特色', labelEn: 'Regional' };
    case 'HIDDEN_GEM':
      return { labelZh: '小众宝藏', labelEn: 'Hidden Gem' };
  }
}

export type DutyModeFilter = 'SMART' | 'PIC_PIC' | 'DH_PIC' | 'PIC_DH' | 'ONE_WAY_PIC';

export type OccMissionDutyMode = 'PIC_PIC' | 'DH_PIC' | 'PIC_DH' | 'ONE_WAY_PIC';

export type DemandTag =
  | '日常客运刚需'
  | '干线高峰加密'
  | '旅游旺季加班'
  | '商旅会议加密'
  | '货运刚需'
  | '新航点/第五航权开拓'
  | '外站滞留接机';

export const OCC_DURATION_BUCKETS: Array<{
  id: DurationBucket;
  labelZh: string;
  labelEn: string;
  minMinutes: number;
  maxMinutes: number;
}> = [
  { id: 'ALL', labelZh: '全部时长', labelEn: 'All', minMinutes: 0, maxMinutes: 9999 },
  { id: '1-6', labelZh: '1–6h', labelEn: '1–6h', minMinutes: 60, maxMinutes: 360 },
  { id: '6-8', labelZh: '6–8h', labelEn: '6–8h', minMinutes: 360, maxMinutes: 480 },
  { id: '8-10', labelZh: '8–10h', labelEn: '8–10h', minMinutes: 480, maxMinutes: 600 },
  { id: '10-12', labelZh: '10–12h', labelEn: '10–12h', minMinutes: 600, maxMinutes: 720 },
  { id: '12-14', labelZh: '12–14h', labelEn: '12–14h', minMinutes: 720, maxMinutes: 840 },
  { id: '14-16', labelZh: '14–16h', labelEn: '14–16h', minMinutes: 840, maxMinutes: 990 },
];

export const OCC_REGIONS: OccRegion[] = [
  '中国大陆',
  '日韩港台',
  '东南亚',
  '大洋洲',
  '欧洲',
  '北美',
  '拉美/南美',
  '中东/非洲',
];

export type OccBiddingCategoryFilter = 'ALL' | 'PAX' | 'CARGO';
export type TimetableReadinessKind =
  | 'READY_NOW'
  | 'AI_INBOUND_HANDOVER'
  | 'FUTURE_SCHEDULED';

export interface OccFilterOptions {
  standard: FtlStandard;
  durationBucket: DurationBucket;
  timeMetric: TimeMetric;
  regions: OccRegion[]; // empty = all regions
  source: RouteSourceFilter;
  destinationTier?: DestinationTierFilter;
  category?: OccBiddingCategoryFilter; // P18.2 Timetable Bidding PAX/CARGO filter
  multiLegOnly?: boolean; // P19 Timetable Bidding Multi-Leg / Fifth-Freedom filter
  dutyMode: DutyModeFilter;
  seedOffset: number;
  /** Temporary override to relax pilotDivision & typeRatings for exploratory flying */
  ignoreQualification?: boolean;
  /** When pilot is at/enroute to an outstation, force dispatching from homeBase instead */
  forceHomeBase?: boolean;
  /** Recently shown destination ICAOs for session cooldown anti-repeat */
  excludeDestIcaos?: string[];
  /** Optional focused destination ICAO (e.g. jumped from Company Network directory) */
  focusDestIcao?: string;
}

export interface PilotLocationState {
  currentOrProjectedIcao: string;
  homeBaseIcao: string;
  isAtOutstation: boolean;
  status:
    | 'AT_HOME'
    | 'IN_FLIGHT_TO_OUTSTATION'
    | 'IN_FLIGHT_TO_HOME'
    | 'AT_OUTSTATION_TURNAROUND'
    | 'AT_OUTSTATION_IDLE';
  availableAfterUtc?: string;
  activeFlightNo?: string;
  activeTaskId?: string;
  activeAircraftReg?: string;
  lastCrewRole?: CrewRole;
  lastFlightNo?: string;
  lastArrivalUtc?: string;
}

/**
 * Single Source of Truth for the pilot's current or projected arrival location.
 * Priority 1: Active OUTBOUND / INBOUND (projected arrival airport, available after ETA) or TURNAROUND (parked outstation)
 * Priority 2: Latest Logbook entry of ANY crewRole (including DEADHEAD and PIC) sorted by ataUtc || atdUtc desc
 */
export function getPilotLocationState(
  tasks: DispatchTask[],
  logs: FlightLogEntry[],
  homeBaseIcao: string,
  simNowMs?: number
): PilotLocationState {
  const home = (homeBaseIcao || 'VHHH').trim().toUpperCase();

  // Priority 1a: Airborne OUTBOUND or INBOUND (any role: PIC or DEADHEAD, including MULTI_LEG)
  const airborneTask = tasks.find(
    (t) => t.status === 'OUTBOUND' || t.status === 'INBOUND'
  );
  if (airborneTask) {
    if (airborneTask.missionPattern === 'MULTI_LEG' && airborneTask.legs?.length) {
      const idx = Math.max(
        0,
        Math.min(airborneTask.legs.length - 1, airborneTask.currentLegIndex ?? 0)
      );
      const curLeg = airborneTask.legs[idx];
      const targetIcao = (curLeg.destIcao || home).trim().toUpperCase();
      const isAtOutstation = targetIcao !== home;
      const etaUtc = curLeg.scheduledEtaUtc;
      return {
        currentOrProjectedIcao: targetIcao,
        homeBaseIcao: home,
        isAtOutstation,
        status: isAtOutstation ? 'IN_FLIGHT_TO_OUTSTATION' : 'IN_FLIGHT_TO_HOME',
        availableAfterUtc: etaUtc,
        activeFlightNo: curLeg.flightNumber,
        activeTaskId: airborneTask.id,
        activeAircraftReg: curLeg.aircraftReg || airborneTask.aircraftReg,
        lastCrewRole: curLeg.role || 'PIC',
        lastFlightNo: curLeg.flightNumber,
        lastArrivalUtc: etaUtc,
      };
    }
    const leg = airborneTask.status === 'INBOUND' ? airborneTask.inbound : airborneTask.outbound;
    if (leg) {
      const targetIcao = (leg.arrIcao || home).trim().toUpperCase();
      const isAtOutstation = targetIcao !== home;
      const legRole: CrewRole =
        leg.crewRole ||
        (airborneTask.status === 'INBOUND'
          ? airborneTask.inboundCrewRole
          : airborneTask.outboundCrewRole) ||
        'PIC';
      const etaUtc =
        leg.etaUtc ||
        (leg.atdUtc || leg.etdUtc ? addMinutesUtc(leg.atdUtc || leg.etdUtc, 360) : undefined);

      return {
        currentOrProjectedIcao: targetIcao,
        homeBaseIcao: home,
        isAtOutstation,
        status: isAtOutstation ? 'IN_FLIGHT_TO_OUTSTATION' : 'IN_FLIGHT_TO_HOME',
        availableAfterUtc: etaUtc,
        activeFlightNo: leg.flightNo,
        activeTaskId: airborneTask.id,
        activeAircraftReg: leg.aircraftReg || airborneTask.aircraftReg,
        lastCrewRole: legRole,
        lastFlightNo: leg.flightNo,
        lastArrivalUtc: etaUtc,
      };
    }
  }

  // Priority 1b: Outstation TURNAROUND (including MULTI_LEG intermediate/far-end stop)
  const turnaroundTask = tasks.find((t) => t.status === 'TURNAROUND');
  if (turnaroundTask) {
    if (turnaroundTask.missionPattern === 'MULTI_LEG' && turnaroundTask.legs?.length) {
      const idx = Math.max(
        0,
        Math.min(turnaroundTask.legs.length - 1, turnaroundTask.currentLegIndex ?? 0)
      );
      const nextLeg = turnaroundTask.legs[idx];
      const prevLeg = idx > 0 ? turnaroundTask.legs[idx - 1] : undefined;
      const parkedIcao = (
        turnaroundTask.currentParkedIcao ||
        nextLeg.originIcao ||
        prevLeg?.destIcao ||
        home
      )
        .trim()
        .toUpperCase();
      const isAtOutstation = parkedIcao !== home;
      return {
        currentOrProjectedIcao: parkedIcao,
        homeBaseIcao: home,
        isAtOutstation,
        status: isAtOutstation ? 'AT_OUTSTATION_TURNAROUND' : 'AT_HOME',
        activeFlightNo: nextLeg.flightNumber,
        activeTaskId: turnaroundTask.id,
        activeAircraftReg: nextLeg.aircraftReg || turnaroundTask.aircraftReg,
        lastCrewRole: prevLeg?.role || nextLeg.role || 'PIC',
        lastFlightNo: prevLeg?.flightNumber || nextLeg.flightNumber,
        lastArrivalUtc: prevLeg?.ataUtc,
      };
    }
    if (turnaroundTask.outbound) {
      const parkedIcao = (turnaroundTask.outbound.arrIcao || home).trim().toUpperCase();
      const isAtOutstation = parkedIcao !== home;
      const legRole: CrewRole =
        turnaroundTask.outbound.crewRole || turnaroundTask.outboundCrewRole || 'PIC';
      return {
        currentOrProjectedIcao: parkedIcao,
        homeBaseIcao: home,
        isAtOutstation,
        status: isAtOutstation ? 'AT_OUTSTATION_TURNAROUND' : 'AT_HOME',
        activeFlightNo: turnaroundTask.outbound.flightNo,
        activeTaskId: turnaroundTask.id,
        activeAircraftReg: turnaroundTask.outbound.aircraftReg || turnaroundTask.aircraftReg,
        lastCrewRole: legRole,
        lastFlightNo: turnaroundTask.outbound.flightNo,
        lastArrivalUtc: turnaroundTask.outbound.ataUtc,
      };
    }
  }

  // Priority 2: Latest Logbook entry at or before simNowMs (Sim Time rewind-safe!)
  const eligibleLogs =
    typeof simNowMs === 'number' && Number.isFinite(simNowMs)
      ? logs.filter((l) => {
          const t = new Date(l.ataUtc || l.atdUtc || l.createdAtUtc).getTime();
          return Number.isFinite(t) && t <= simNowMs;
        })
      : logs;

  if (eligibleLogs.length > 0) {
    const sorted = [...eligibleLogs].sort((a, b) => {
      const ta = new Date(a.ataUtc || a.atdUtc || a.createdAtUtc).getTime();
      const tb = new Date(b.ataUtc || b.atdUtc || b.createdAtUtc).getTime();
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    const latest = sorted[0];
    if (latest && latest.arrIcao) {
      const loc = latest.arrIcao.trim().toUpperCase();
      const isAtOutstation = loc !== home;
      return {
        currentOrProjectedIcao: loc,
        homeBaseIcao: home,
        isAtOutstation,
        status: isAtOutstation ? 'AT_OUTSTATION_IDLE' : 'AT_HOME',
        lastCrewRole: latest.crewRole || 'PIC',
        lastFlightNo: latest.flightNo,
        lastArrivalUtc: latest.ataUtc || latest.atdUtc,
      };
    }
  }

  return {
    currentOrProjectedIcao: home,
    homeBaseIcao: home,
    isAtOutstation: false,
    status: 'AT_HOME',
  };
}

export interface ActiveDutyStatus {
  taskId: string;
  status: 'OUTBOUND' | 'INBOUND' | 'TURNAROUND';
  flightNo: string;
  depIcao: string;
  arrIcao: string;
  parkedIcao?: string;
  aircraftReg: string;
  crewRole: CrewRole;
  progressPct?: number;
  etaUtc?: string;
  finalEtaUtc: string;
  isDeadheadOutbound?: boolean;
}

export interface FtlSummary {
  nowIso: string;
  standard: FtlStandard;
  inDuty: boolean;
  activeDuty?: ActiveDutyStatus;
  lastPicLog?: FlightLogEntry;
  restMinutes: number | null;
  clockBeforeLatestLog?: boolean; // True when Sim Clock was rewound earlier than latest PIC log
  longHaulRequiredRestMin: number;
  shortHaulRequiredRestMin: number;
  isRestedForLongHaul: boolean;
  isRestedForShortHaul: boolean;
  rolling7dMinutes: number;
  rolling28dMinutes: number;
  monthlyLimitMinutes: number;
  monthlyQuotaPct: number;
  strandedAircraft: Aircraft[];
}

export interface OccLoadsheet {
  paxCount: number;
  maxPax: number;
  cargoKg: number;
  costIndex: number;
  extraFuelMin: number;
  extraFuelReason?: string; // e.g. 'WX/ATC' | 'TANKERING' | 'PEAK'
  extraFuelSimbriefLabel?: string; // e.g. 'WX' | 'ATC' | 'TANKERING'
}

export interface PreviousLoggedRouteInfo {
  routeString: string;
  flightNo: string;
  airacCycle: string;
}

export interface OccChainLegPreview {
  legIndex: number;
  flightNumber: string;
  originIcao: string;
  originCity: string;
  destIcao: string;
  destCity: string;
  aircraftReg: string;
  aircraftType: string;
  scheduledEtdUtc: string;
  scheduledEtaUtc: string;
  durationMin: number;
  turnaroundMinAfter?: number;
  isOvernightSwap?: boolean;
  scheduledSlotId: string;
  isFifthFreedom: boolean;
  corridorLabelZh?: string;
  corridorLabelEn?: string;
  loadsheet: OccLoadsheet;
}

export interface OccMissionProposal {
  id: string;
  source:
    | 'CATALOG'
    | 'TYPE_A'
    | 'TYPE_B'
    | 'STRANDED'
    | 'OUTSTATION_RETURN'
    | 'FIFTH_FREEDOM';
  originIcao: string;
  originIata: string;
  destIcao: string;
  destIata: string;
  cityZh: string;
  cityEn: string;
  occRegion: OccRegion;
  catalogRegion: Region;
  destinationTier: DestinationTier;
  destTimezone: string;
  distanceNm: number;
  eteMinutes: number;
  blockMinutes: number;
  outboundFlightNo: string;
  inboundFlightNo: string;
  flightTier: FlightNumberTier;
  tierEconLabelZh: string;
  tierEconLabelEn: string;
  demandTag: DemandTag;
  isCargo: boolean;
  isOutstationReturn?: boolean;
  isFifthFreedomExtension?: boolean;
  dutyMode: OccMissionDutyMode;
  outboundCrewRole: CrewRole;
  inboundCrewRole: CrewRole;
  ftlRecommendedDhReason?: string;
  recommendedAircraftReg: string;
  recommendedAircraftType: string;
  recommendedInboundAircraftReg?: string; // P18.3 overnight tail swap (fresh tail on return leg)
  recommendedInboundAircraftType?: string;
  overnightReturnOptions?: OvernightReturnOption[]; // P19.2 fixed return choices (>=14h earlier vs >=22h rested default)
  isExtraSection?: boolean; // True when Dynamic OCC generated a TIER2_EXTRA ad-hoc flight for an existing mainline dest
  recommendedAircraftLiveState?: AircraftLiveState;
  recommendedAircraftTakeover?: boolean;
  handoverSummaryZh?: string;
  handoverSummaryEn?: string;
  // P18.2 Timetable Bidding metadata (present when bidding from live hosted timetable)
  scheduledSlotId?: string;
  scheduledInboundSlotId?: string;
  readinessKind?: TimetableReadinessKind;
  readinessLabelZh?: string;
  readinessLabelEn?: string;
  prevLegSummary?: string;
  hoursUntilEtd?: number;
  reportUtc: string;
  outboundEtdUtc: string;
  outboundEtaUtc: string;
  turnaroundMinutes: number;
  inboundEtdUtc: string;
  inboundEtaUtc: string;
  fdpMinutes: number;
  curfewAdjusted: boolean;
  opsRestriction?: string;
  fifthFreedomStop?: string;
  corridorGuidanceZh: string;
  corridorGuidanceEn: string;
  loadsheet: OccLoadsheet;
  previousLoggedRoute?: PreviousLoggedRouteInfo;
  notes: string;
  existingRouteId?: string;
  isNewRoute: boolean;
  // P19 Multi-Leg Fifth-Freedom / Technical-Stop Chain Metadata
  isMultiLeg?: boolean;
  chainId?: string;
  viaIcao?: string;
  viaCity?: string;
  corridorLabelZh?: string;
  corridorLabelEn?: string;
  chainLegs?: OccChainLegPreview[];
}

interface ExpansionDestination {
  icao: string;
  cityZh: string;
  cityEn: string;
  occRegion: OccRegion;
  catalogRegion: Region;
  destinationTier?: DestinationTier;
  source: 'TYPE_A' | 'TYPE_B';
  demandTag: DemandTag;
  isCargo?: boolean;
  opsRestriction?: string;
  fifthFreedomStop?: string;
  vhhhEteMin?: number;
  notesZh: string;
  notesEn: string;
}

const OCC_EXPANSION_POOL: ExpansionDestination[] = [
  // === 中国大陆 (A类现实加密 & 新建枢纽) ===
  {
    icao: 'ZBAA',
    cityZh: '北京首都',
    cityEn: 'Beijing Capital',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 195,
    notesZh: '京港商务高频干线加密',
    notesEn: 'HKG–PEK high-frequency trunk boost',
  },
  {
    icao: 'ZBAD',
    cityZh: '北京大兴',
    cityEn: 'Beijing Daxing',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '商旅会议加密',
    vhhhEteMin: 190,
    notesZh: '北京南部新枢纽双场联动',
    notesEn: 'Beijing Daxing dual-hub southern gateway',
  },
  {
    icao: 'ZSPD',
    cityZh: '上海浦东',
    cityEn: 'Shanghai Pudong',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 155,
    notesZh: '沪港金融干线加密班次',
    notesEn: 'HKG–PVG financial corridor frequency boost',
  },
  {
    icao: 'ZSSS',
    cityZh: '上海虹桥',
    cityEn: 'Shanghai Hongqiao',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '商旅会议加密',
    vhhhEteMin: 150,
    opsRestriction: '23:00–06:00 宵禁限制',
    notesZh: '上海市区商务快线',
    notesEn: 'Downtown Shanghai business shuttle',
  },
  {
    icao: 'ZUTF',
    cityZh: '成都天府',
    cityEn: 'Chengdu Tianfu',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 165,
    notesZh: '西南国际航空新枢纽',
    notesEn: 'Southwest China international gateway (TFU)',
  },
  {
    icao: 'ZUUU',
    cityZh: '成都双流',
    cityEn: 'Chengdu Shuangliu',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '商旅会议加密',
    vhhhEteMin: 160,
    notesZh: '川港商旅精品快线',
    notesEn: 'Chengdu Shuangliu business corridor',
  },
  {
    icao: 'ZUCK',
    cityZh: '重庆江北',
    cityEn: 'Chongqing',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 145,
    notesZh: '山城西南客运干线',
    notesEn: 'Chongqing Jiangbei regional mainline',
  },
  {
    icao: 'ZLXY',
    cityZh: '西安咸阳',
    cityEn: 'Xi’an',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 175,
    notesZh: '西北文旅与丝路枢纽',
    notesEn: 'Northwest China tourism & Silk Road hub',
  },
  {
    icao: 'ZHHH',
    cityZh: '武汉天河',
    cityEn: 'Wuhan',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 120,
    notesZh: '华中枢纽直飞航线',
    notesEn: 'Central China hub shuttle',
  },
  {
    icao: 'ZPPP',
    cityZh: '昆明长水',
    cityEn: 'Kunming',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 155,
    notesZh: '云贵高原旅游航线（高海拔注意性能）',
    notesEn: 'High-elevation Kunming seasonal service',
  },
  {
    icao: 'ZUGY',
    cityZh: '贵阳龙洞堡',
    cityEn: 'Guiyang',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 125,
    notesZh: '西南避暑文旅加班',
    notesEn: 'Guizhou leisure route expansion',
  },
  {
    icao: 'ZSQD',
    cityZh: '青岛胶东',
    cityEn: 'Qingdao Jiaodong',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 185,
    notesZh: '山东半岛胶东新机场',
    notesEn: 'Qingdao Jiaodong coastal hub',
  },
  {
    icao: 'ZSAM',
    cityZh: '厦门高崎',
    cityEn: 'Xiamen',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 85,
    notesZh: '海峡西岸高频短途快线',
    notesEn: 'Short-haul Xiamen shuttle',
  },
  {
    icao: 'ZJSY',
    cityZh: '三亚凤凰',
    cityEn: 'Sanya',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 90,
    notesZh: '海南热带度假旺季加班',
    notesEn: 'Hainan resort peak season flight',
  },
  {
    icao: 'ZYHB',
    cityZh: '哈尔滨太平',
    cityEn: 'Harbin',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 270,
    notesZh: '冰雪季东北长距离国内线',
    notesEn: 'Winter peak Harbin long domestic leg',
  },
  {
    icao: 'ZWWW',
    cityZh: '乌鲁木齐地窝堡',
    cityEn: 'Urumqi',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 345,
    notesZh: '西北超长直飞新航点（高空急流注意）',
    notesEn: 'Far-west China frontier route',
  },

  // === 港台 / 日韩 ===
  {
    icao: 'RCTP',
    cityZh: '台北桃园',
    cityEn: 'Taipei Taoyuan',
    occRegion: '日韩港台',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 105,
    notesZh: '台港黄金干线高频加班',
    notesEn: 'HKG–TPE golden corridor boost',
  },

  // === 中东 / 非洲 ===
  {
    icao: 'OMDB',
    cityZh: '迪拜',
    cityEn: 'Dubai',
    occRegion: '中东/非洲',
    catalogRegion: '中东',
    source: 'TYPE_A',
    demandTag: '商旅会议加密',
    vhhhEteMin: 440,
    notesZh: '中东核心商贸枢纽加密',
    notesEn: 'Middle East commercial trunk',
  },
  {
    icao: 'OTHH',
    cityZh: '多哈',
    cityEn: 'Doha',
    occRegion: '中东/非洲',
    catalogRegion: '中东',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 465,
    notesZh: '寰宇一家中东枢纽联营加密',
    notesEn: 'oneworld Doha hub frequency boost',
  },
  {
    icao: 'HECA',
    cityZh: '开罗',
    cityEn: 'Cairo',
    occRegion: '中东/非洲',
    catalogRegion: '非洲',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 585,
    notesZh: '北非历史名城直飞开拓航点',
    notesEn: 'North Africa Cairo frontier route',
  },
  {
    icao: 'HKJK',
    cityZh: '内罗毕',
    cityEn: 'Nairobi',
    occRegion: '中东/非洲',
    catalogRegion: '非洲',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 635,
    notesZh: '东非肯尼亚高原枢纽新航点',
    notesEn: 'East Africa Nairobi frontier service',
  },
  {
    icao: 'GMMN',
    cityZh: '卡萨布兰卡',
    cityEn: 'Casablanca',
    occRegion: '中东/非洲',
    catalogRegion: '非洲',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 795,
    notesZh: '北非大西洋沿岸长途开拓',
    notesEn: 'Casablanca long-haul expansion',
  },

  // === 大洋洲 ===
  {
    icao: 'YPPH',
    cityZh: '珀斯',
    cityEn: 'Perth',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 455,
    notesZh: '西澳直飞航线（同经度无时差）',
    notesEn: 'Western Australia zero-jetlag service',
  },
  {
    icao: 'YSSY',
    cityZh: '悉尼',
    cityEn: 'Sydney',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 540,
    opsRestriction: '23:00–06:00 宵禁限制',
    notesZh: '澳新核心干线加班（严格遵守悉尼宵禁）',
    notesEn: 'Sydney trunk boost (strict 23:00–06:00 curfew)',
  },
  {
    icao: 'YMML',
    cityZh: '墨尔本',
    cityEn: 'Melbourne',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    source: 'TYPE_A',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 555,
    notesZh: '维多利亚州南半球干线加密',
    notesEn: 'Melbourne peak season frequency boost',
  },

  // === 欧洲 ===
  {
    icao: 'EDDF',
    cityZh: '法兰克福',
    cityEn: 'Frankfurt',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_A',
    demandTag: '货运刚需',
    isCargo: true,
    opsRestriction: '23:00–05:00 货机/重型机宵禁',
    notesZh: '欧亚航空货运旗舰干线（B748F / B744F 优先）',
    notesEn: 'Europe–Asia flagship cargo corridor (B748F / B744F preferred)',
  },
  {
    icao: 'BIKF',
    cityZh: '雷克雅未克',
    cityEn: 'Reykjavik',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 705,
    notesZh: '极光季冰岛高纬极区特色新航点',
    notesEn: 'Seasonal Iceland polar aurora frontier route',
  },
  {
    icao: 'LFPG',
    cityZh: '巴黎戴高乐',
    cityEn: 'Paris CDG',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_A',
    demandTag: '商旅会议加密',
    vhhhEteMin: 745,
    notesZh: '西欧时尚与会展干线加密',
    notesEn: 'Paris CDG business & leisure boost',
  },
  {
    icao: 'EGLL',
    cityZh: '伦敦希思罗',
    cityEn: 'London Heathrow',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 765,
    opsRestriction: '23:00–06:00 夜间噪音配额',
    notesZh: '港英核心旗舰干线加密',
    notesEn: 'Flagship London Heathrow trunk boost',
  },
  {
    icao: 'LEMD',
    cityZh: '马德里',
    cityEn: 'Madrid',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_B',
    demandTag: '商旅会议加密',
    vhhhEteMin: 790,
    notesZh: '伊比利亚枢纽，可衔接拉美第五航权',
    notesEn: 'Iberian hub & gateway to Latin America',
  },

  // === 北美 / 货运 ===
  {
    icao: 'KLAX',
    cityZh: '洛杉矶',
    cityEn: 'Los Angeles',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 815,
    notesZh: '美西太平洋门户高频加密',
    notesEn: 'US West Coast Pacific gateway boost',
  },
  {
    icao: 'KJFK',
    cityZh: '纽约肯尼迪',
    cityEn: 'New York JFK',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 910,
    notesZh: '美东金融超远程跨极旗舰加密',
    notesEn: 'Ultra-long-haul polar flagship boost',
  },
  {
    icao: 'KIAH',
    cityZh: '休斯顿',
    cityEn: 'Houston',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_B',
    demandTag: '货运刚需',
    isCargo: true,
    vhhhEteMin: 915,
    notesZh: '北美能源与航空货运新航点',
    notesEn: 'North America energy & freighter corridor',
  },
  {
    icao: 'KMIA',
    cityZh: '迈阿密',
    cityEn: 'Miami',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_B',
    demandTag: '货运刚需',
    isCargo: true,
    vhhhEteMin: 945,
    notesZh: '美洲货运南大门超远程航线',
    notesEn: 'Americas cargo gateway ultra-long-haul',
  },

  // === 拉美 / 南美 ===
  {
    icao: 'MMMX',
    cityZh: '墨西哥城',
    cityEn: 'Mexico City',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 925,
    notesZh: '高原超远程拉美门户（海拔 7,316 ft 注意起飞性能）',
    notesEn: 'High-altitude Latin America gateway (7,316 ft)',
  },
  {
    icao: 'SBGR',
    cityZh: '圣保罗',
    cityEn: 'Sao Paulo',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    fifthFreedomStop: 'LEMD',
    vhhhEteMin: 905,
    notesZh: '第五航权经停马德里 LEMD 衔接南美经济中心',
    notesEn: 'Fifth-freedom via LEMD to South America hub',
  },
  {
    icao: 'SCEL',
    cityZh: '圣地亚哥',
    cityEn: 'Santiago',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    fifthFreedomStop: 'NZAA',
    vhhhEteMin: 890,
    notesZh: '南太平洋第五航权经停奥克兰 NZAA 延伸至智利',
    notesEn: 'South Pacific fifth-freedom via NZAA to Chile',
  },
  {
    icao: 'SAEZ',
    cityZh: '布宜诺斯艾利斯',
    cityEn: 'Buenos Aires',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    fifthFreedomStop: 'NZAA',
    vhhhEteMin: 930,
    notesZh: '南美超远程开拓线（经停 NZAA 跨南极圈边缘）',
    notesEn: 'Southern-cone fifth-freedom via NZAA',
  },

  // === P15 精选小众宝藏 / 风景度假 / 特色航点 (14 个) ===
  {
    icao: 'NZQN',
    cityZh: '皇后镇',
    cityEn: 'Queenstown',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    opsRestriction: '山谷地形复杂，严格遵守白天目视/RNP进近',
    notesZh: '新西兰南阿尔卑斯山脉峡谷秘境（MSFS 必飞挑战）',
    notesEn: 'Southern Alps scenic valley RNP approach',
  },
  {
    icao: 'NZCH',
    cityZh: '基督城',
    cityEn: 'Christchurch',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    destinationTier: 'REGIONAL_CITY',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    notesZh: '新西兰南岛门户与南极科考中转站',
    notesEn: 'New Zealand South Island gateway',
  },
  {
    icao: 'NTAA',
    cityZh: '大溪地帕皮提',
    cityEn: 'Tahiti Papeete',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    fifthFreedomStop: 'PHNL',
    notesZh: '南太平洋波利尼西亚海岛秘境（可经停 PHNL 延飞）',
    notesEn: 'South Pacific French Polynesia island gem',
  },
  {
    icao: 'VRMM',
    cityZh: '马尔代夫马累',
    cityEn: 'Malé Maldives',
    occRegion: '东南亚',
    catalogRegion: '东南亚',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    notesZh: '印度洋珊瑚礁岛水上跑道度假秘境',
    notesEn: 'Indian Ocean coral island runway paradise',
  },
  {
    icao: 'WADD',
    cityZh: '巴厘岛',
    cityEn: 'Bali Denpasar',
    occRegion: '东南亚',
    catalogRegion: '东南亚',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    notesZh: '印尼热带火山海岛度假航线',
    notesEn: 'Bali Ngurah Rai tropical island gateway',
  },
  {
    icao: 'ROAH',
    cityZh: '冲绳那霸',
    cityEn: 'Okinawa Naha',
    occRegion: '日韩港台',
    catalogRegion: '日韩',
    destinationTier: 'REGIONAL_CITY',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    notesZh: '琉球群岛碧海短途休闲航线',
    notesEn: 'Okinawa Naha island leisure service',
  },
  {
    icao: 'FIMP',
    cityZh: '毛里求斯',
    cityEn: 'Mauritius',
    occRegion: '中东/非洲',
    catalogRegion: '非洲',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    notesZh: '印度洋南部度假长途秘境航线',
    notesEn: 'Indian Ocean long-haul Mauritius escape',
  },
  {
    icao: 'PANC',
    cityZh: '安克雷奇',
    cityEn: 'Anchorage',
    occRegion: '北美',
    catalogRegion: '北美',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    notesZh: '阿拉斯加冰川极地门户与北太平洋战略中转',
    notesEn: 'Alaska glacial gateway & North Pacific crossroads',
  },
  {
    icao: 'LPMA',
    cityZh: '马德拉丰沙尔',
    cityEn: 'Madeira Funchal',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    opsRestriction: '著名侧风与高架跑道，需特殊进近资质',
    notesZh: '大西洋悬崖高架跑道世界级挑战机场',
    notesEn: 'Iconic Atlantic cliffside elevated runway challenge',
  },
  {
    icao: 'LDDU',
    cityZh: '杜布罗夫尼克',
    cityEn: 'Dubrovnik',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    notesZh: '亚得里亚海明珠滨海进近秘境',
    notesEn: 'Adriatic coast Dubrovnik scenic approach',
  },
  {
    icao: 'ZPLJ',
    cityZh: '丽江三义',
    cityEn: 'Lijiang',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    opsRestriction: '高高原机场 7,358 ft，注意高温减载与地形',
    notesZh: '滇西北雪山高高原秘境旅游支线',
    notesEn: 'Yunnan high-altitude mountain resort (7,358 ft)',
  },
  {
    icao: 'ZGKL',
    cityZh: '桂林两江',
    cityEn: 'Guilin',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    destinationTier: 'HIDDEN_GEM',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    notesZh: '喀斯特峰林山水风景短途支线',
    notesEn: 'Karst peak scenic regional getaway',
  },
  {
    icao: 'KSFO',
    cityZh: '旧金山',
    cityEn: 'San Francisco',
    occRegion: '北美',
    catalogRegion: '北美',
    destinationTier: 'MEGA_HUB',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 775,
    notesZh: '美西硅谷门户平行跑道高频干线加密',
    notesEn: 'San Francisco Bay Area parallel-runway trunk boost',
  },
  {
    icao: 'CYHZ',
    cityZh: '哈利法克斯',
    cityEn: 'Halifax',
    occRegion: '北美',
    catalogRegion: '北美',
    destinationTier: 'REGIONAL_CITY',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    notesZh: '加拿大东岸大西洋门户小众特色航线',
    notesEn: 'Atlantic Canada Halifax niche gateway',
  },
];

export function getTierEconomicMeta(tier: FlightNumberTier): {
  shortZh: string;
  shortEn: string;
  econZh: string;
  econEn: string;
} {
  switch (tier) {
    case 'TIER1_FLAGSHIP':
      return {
        shortZh: 'T1 正班',
        shortEn: 'T1 Flagship',
        econZh: 'Tier 1 旗舰正班 · 高收益',
        econEn: 'Tier 1 Flagship · High Yield',
      };
    case 'TIER2_EXTRA':
      return {
        shortZh: 'T2 加班',
        shortEn: 'T2 Extra',
        econZh: 'Tier 2 干线加密 · 高峰满载',
        econEn: 'Tier 2 Trunk Boost · Peak Load',
      };
    case 'TIER3_REGIONAL':
      return {
        shortZh: 'T3 支线',
        shortEn: 'T3 Regional',
        econZh: 'Tier 3 区域支线 · 刚需保底',
        econEn: 'Tier 3 Regional · Steady Demand',
      };
    case 'TIER4_CARGO':
      return {
        shortZh: 'T4 货机',
        shortEn: 'T4 Cargo',
        econZh: 'Tier 4 全货机 · 货运刚需',
        econEn: 'Tier 4 Freighter · Cargo Demand',
      };
  }
}

export const isFreighterType = isCargoAircraftType;
export { getAircraftMaxEteMinutes, getAircraftCapacitySpec };

function deterministicUnitFloat(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (Math.abs(h) % 10000) / 10000;
}

/**
 * Generates deterministic, realistic commercial loadsheet & fuel policy without exceeding cabin seats or MTOW.
 */
export function computeLoadsheetForMission(
  aircraftType: string,
  eteMinutes: number,
  demandTag: DemandTag,
  seedKey: string
): OccLoadsheet {
  const spec = getAircraftCapacitySpec(aircraftType);
  const r1 = deterministicUnitFloat(`${seedKey}-pax`);
  const r2 = deterministicUnitFloat(`${seedKey}-cargo`);
  const r3 = deterministicUnitFloat(`${seedKey}-ci`);

  // 1. PAX count
  let paxCount = 0;
  if (!spec.isFreighter && spec.maxPax > 0) {
    let minLoad = 0.74;
    let maxLoad = 0.84;
    if (demandTag === '干线高峰加密' || demandTag === '旅游旺季加班') {
      minLoad = 0.88;
      maxLoad = 0.96;
    } else if (demandTag === '商旅会议加密') {
      minLoad = 0.8;
      maxLoad = 0.9;
    } else if (demandTag === '外站滞留接机') {
      minLoad = 0.72;
      maxLoad = 0.82;
    }
    const factor = minLoad + r1 * (maxLoad - minLoad);
    paxCount = Math.min(spec.maxPax, Math.max(1, Math.round(spec.maxPax * factor)));
  }

  // 2. Cargo (KG, range-adjusted to avoid MTOW exceedance)
  let cargoKg = 0;
  if (spec.isFreighter) {
    // Dynamic freighter payload by sector length & airframe MTOW cap (e.g. B744F 110T vs B748F 120T)
    const minKg = Math.min(
      spec.maxCargoKg * 0.72,
      eteMinutes > 660 ? 68000 : eteMinutes > 360 ? 82000 : 95000
    );
    const maxKg = Math.min(
      spec.maxCargoKg,
      eteMinutes > 660 ? 88000 : eteMinutes > 360 ? 102000 : 118000
    );
    cargoKg = Math.min(
      spec.maxCargoKg,
      Math.round((minKg + r2 * Math.max(0, maxKg - minKg)) / 100) * 100
    );
  } else {
    const rangeScale = eteMinutes > 780 ? 0.62 : eteMinutes > 480 ? 0.78 : 0.9;
    const cappedMax = spec.maxCargoKg * rangeScale;
    const minShare = demandTag === '干线高峰加密' || demandTag === '商旅会议加密' ? 0.45 : 0.28;
    const maxShare = 0.78;
    cargoKg = Math.round((cappedMax * (minShare + r2 * (maxShare - minShare))) / 100) * 100;
  }

  // 3. Cost Index
  let ciMin = 25;
  let ciMax = 35;
  if (demandTag === '商旅会议加密') {
    ciMin = 50;
    ciMax = 65;
  } else if (demandTag === '干线高峰加密' || demandTag === '旅游旺季加班') {
    ciMin = 35;
    ciMax = 45;
  } else if (spec.isFreighter || demandTag === '货运刚需') {
    ciMin = 30;
    ciMax = 40;
  } else if (eteMinutes < 240) {
    ciMin = 20;
    ciMax = 30;
  }
  const costIndex = Math.round(ciMin + r3 * (ciMax - ciMin));

  // 4. Extra fuel policy
  let extraFuelMin = 0;
  let extraFuelReason: string | undefined;
  let extraFuelSimbriefLabel: string | undefined;

  if (eteMinutes < 240 && r2 > 0.58) {
    extraFuelMin = 25;
    extraFuelReason = 'TANKERING 带回程油';
    extraFuelSimbriefLabel = 'TANKERING';
  } else if (demandTag === '干线高峰加密' || demandTag === '商旅会议加密') {
    extraFuelMin = 15;
    extraFuelReason = 'ATC 流控';
    extraFuelSimbriefLabel = 'ATC';
  } else if (demandTag === '旅游旺季加班' || eteMinutes >= 720) {
    extraFuelMin = 20;
    extraFuelReason = 'WX/ATC';
    extraFuelSimbriefLabel = 'WX';
  }

  return {
    paxCount,
    maxPax: spec.maxPax,
    cargoKg,
    costIndex,
    extraFuelMin,
    extraFuelReason,
    extraFuelSimbriefLabel,
  };
}

export function formatLoadsheetSummary(
  loadsheet: OccLoadsheet,
  units: SimbriefUnits,
  isZh: boolean
): string {
  const cargoStr =
    units === 'LBS'
      ? `${((loadsheet.cargoKg * 2.20462262) / 1000).toFixed(1)}K LB`
      : `${(loadsheet.cargoKg / 1000).toFixed(1)}T`;
  const parts: string[] = [];
  if (loadsheet.maxPax > 0) {
    parts.push(`${loadsheet.paxCount} PAX`);
  } else {
    parts.push(isZh ? '全货机' : 'FREIGHTER');
  }
  parts.push(isZh ? `${cargoStr} 货` : `${cargoStr} Cargo`);
  parts.push(`CI ${loadsheet.costIndex}`);
  if (loadsheet.extraFuelMin > 0) {
    parts.push(
      isZh
        ? `+${loadsheet.extraFuelMin}m 额外油 (${loadsheet.extraFuelReason || 'WX'})`
        : `+${loadsheet.extraFuelMin}m Extra (${loadsheet.extraFuelSimbriefLabel || 'WX'})`
    );
  }
  return parts.join(' · ');
}

/**
 * Generates a concise 1-line dispatcher corridor advisory based on spherical geometry & region.
 */
export function generateCorridorGuidance(
  originIcao: string,
  destIcao: string,
  occRegion: OccRegion,
  customAirports: Record<string, AirportMeta>
): { zh: string; en: string } {
  const orig = resolveAirportMeta(originIcao, customAirports);
  const dest = resolveAirportMeta(destIcao, customAirports);
  const polar = isPolarRoute(
    orig.lon !== undefined && orig.lat !== undefined ? [orig.lon, orig.lat] : null,
    dest.lon !== undefined && dest.lat !== undefined ? [dest.lon, dest.lat] : null,
    undefined
  );

  if (polar) {
    return {
      zh: '极区高纬走廊 · 巡航留意 NORTH REF (TRUE/MAG) 与极地备降场天气',
      en: 'Polar high-latitude corridor · Monitor NORTH REF (TRUE/MAG) & polar alternates',
    };
  }
  if (occRegion === '北美' || occRegion === '拉美/南美') {
    return {
      zh: '跨太平洋走廊 · 建议由 SimBrief 按高空急流自动匹配 NOPAC/PACOTS 航迹',
      en: 'Transpacific corridor · Let SimBrief optimize NOPAC/PACOTS track with jetstream',
    };
  }
  if (occRegion === '欧洲') {
    return {
      zh: '欧亚走廊 · 留意中亚/黑海偏南航路绕飞及高空切变，由 SimBrief 动态算路',
      en: 'Eurasian corridor · Expect southern Central Asia/Black Sea routing via SimBrief',
    };
  }
  if (occRegion === '中国大陆') {
    return {
      zh: '中国大陆走廊 · 留意大湾区离场流控与米制高度层（RVSM）转换',
      en: 'Mainland China corridor · Watch GBA departure flow control & metric RVSM levels',
    };
  }
  if (occRegion === '东南亚' || occRegion === '大洋洲') {
    return {
      zh: '亚太热带走廊 · 留意南海/赤道对流雷暴绕飞余油与 ETOPS 备降场',
      en: 'Asia-Pacific tropical corridor · Monitor ITCZ convective weather & ETOPS alternates',
    };
  }
  if (occRegion === '日韩港台') {
    return {
      zh: '东亚高频走廊 · 留意西风急流时差与进场高峰等待余油',
      en: 'East Asia trunk corridor · Watch strong westerly jetstream & arrival holding fuel',
    };
  }
  return {
    zh: '跨洋干线走廊 · 推荐由 SimBrief 按实时高空风自动计算最优航路',
    en: 'Long-haul corridor · Let SimBrief compute wind-optimal route',
  };
}

export function findLatestLoggedRoute(
  logs: FlightLogEntry[],
  originIcao: string,
  destIcao: string
): PreviousLoggedRouteInfo | undefined {
  const orig = originIcao.toUpperCase();
  const dest = destIcao.toUpperCase();
  const matched = [...logs]
    .filter(
      (l) =>
        l.routeString &&
        l.routeString.trim().length > 0 &&
        l.depIcao.toUpperCase() === orig &&
        l.arrIcao.toUpperCase() === dest
    )
    .sort((a, b) => new Date(b.ataUtc || b.atdUtc).getTime() - new Date(a.ataUtc || a.atdUtc).getTime())[0];

  if (!matched) return undefined;
  return {
    routeString: matched.routeString.trim(),
    flightNo: matched.flightNo,
    airacCycle: matched.airacCycle || DEFAULT_AIRAC_CYCLE,
  };
}

export function mapCatalogRegionToOccRegion(region: Region, destIcao?: string): OccRegion {
  const icao = (destIcao || '').toUpperCase();
  if (region === '大中华') {
    if (icao.startsWith('RC')) return '日韩港台';
    return '中国大陆';
  }
  if (region === '日韩') return '日韩港台';
  if (region === '东南亚') return '东南亚';
  if (region === '大洋洲') return '大洋洲';
  if (region === '欧洲') return '欧洲';
  if (region === '北美') return '北美';
  if (region === '南美') return '拉美/南美';
  if (region === '中东' || region === '非洲') return '中东/非洲';
  return '欧洲';
}

export function estimateFlightMinutesFromNm(distanceNm: number): number {
  if (!Number.isFinite(distanceNm) || distanceNm <= 0) return 180;
  return Math.max(70, Math.round((distanceNm / 455) * 60 + 25));
}

export function computeFtlSummary(
  logs: FlightLogEntry[],
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  profile: PilotProfile,
  standard: FtlStandard,
  routes: RoutePair[] = []
): FtlSummary {
  const nowIso = getActiveClockIso(profile);
  const nowMs = new Date(nowIso).getTime();

  // Detect active in-duty task (OUTBOUND / INBOUND / TURNAROUND) so OCC never falsely shows "Rested"
  const activeTask = dispatches.find(
    (d) => d.status === 'OUTBOUND' || d.status === 'INBOUND' || d.status === 'TURNAROUND'
  );
  let activeDuty: ActiveDutyStatus | undefined;

  if (activeTask) {
    const isReturn = activeTask.status === 'INBOUND' || activeTask.status === 'TURNAROUND';
    const leg = isReturn ? activeTask.inbound || activeTask.outbound : activeTask.outbound || activeTask.inbound;
    const matchedRoute = routes.find((r) => r.id === activeTask.routeId);
    const fallbackDur = matchedRoute?.estMinutes || 360;

    if (leg) {
      const role: CrewRole =
        leg.crewRole || (isReturn ? activeTask.inboundCrewRole : activeTask.outboundCrewRole) || 'PIC';
      const activeReg = leg.aircraftReg || activeTask.aircraftReg;
      const atdIso = leg.atdUtc || leg.etdUtc || nowIso;
      const etaIso = leg.etaUtc || addMinutesUtc(atdIso, fallbackDur);

      let progressPct: number | undefined;
      if (activeTask.status === 'OUTBOUND' || activeTask.status === 'INBOUND') {
        const atdMs = new Date(atdIso).getTime();
        const etaMs = new Date(etaIso).getTime();
        const totalMs =
          Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs
            ? etaMs - atdMs
            : Math.max(1, diffMinutesUtc(atdIso, etaIso) || fallbackDur) * 60_000;
        const elapsedMs = Number.isFinite(atdMs) ? Math.max(0, nowMs - atdMs) : 0;
        progressPct = Math.min(100, Math.max(0, Math.round((elapsedMs / totalMs) * 100)));
      }

      // Compute final ETA of the whole active trip so pre-scheduled OCC missions never overlap
      let finalEtaUtc = etaIso;
      if (activeTask.status === 'OUTBOUND' && activeTask.tripType === 'ROUND_TRIP' && activeTask.inbound) {
        const inboundEtd =
          activeTask.inbound.etdUtc ||
          addMinutesUtc(etaIso, activeTask.turnaroundMinutes || 120);
        const inboundEta =
          activeTask.inbound.etaUtc || addMinutesUtc(inboundEtd, fallbackDur);
        if (new Date(inboundEta).getTime() > new Date(finalEtaUtc).getTime()) {
          finalEtaUtc = inboundEta;
        }
      } else if (activeTask.status === 'TURNAROUND') {
        const inEtd = activeTask.inbound?.etdUtc || addMinutesUtc(nowIso, 60);
        finalEtaUtc = activeTask.inbound?.etaUtc || addMinutesUtc(inEtd, fallbackDur);
      }

      // Ensure finalEtaUtc is never in the past relative to SimNow
      if (new Date(finalEtaUtc).getTime() < nowMs) {
        finalEtaUtc = addMinutesUtc(nowIso, 60);
      }

      activeDuty = {
        taskId: activeTask.id,
        status: activeTask.status as 'OUTBOUND' | 'INBOUND' | 'TURNAROUND',
        flightNo: leg.flightNo,
        depIcao: leg.depIcao,
        arrIcao: leg.arrIcao,
        parkedIcao: activeTask.currentParkedIcao || (activeTask.status === 'TURNAROUND' ? leg.depIcao : undefined),
        aircraftReg: activeReg,
        crewRole: role,
        progressPct,
        etaUtc: activeTask.status === 'TURNAROUND' ? activeTask.inbound?.etdUtc : etaIso,
        finalEtaUtc,
        isDeadheadOutbound: activeTask.status === 'OUTBOUND' && role === 'DEADHEAD',
      };
    }
  }

  const picLogs = logs
    .filter((l) => l.crewRole !== 'DEADHEAD')
    .sort((a, b) => new Date(b.ataUtc || b.atdUtc).getTime() - new Date(a.ataUtc || a.atdUtc).getTime());

  // Sim Time rewind protection: ignore future-dated logs relative to nowMs so restMinutes is NEVER negative
  const pastPicLogs = picLogs.filter((l) => {
    const tMs = new Date(l.ataUtc || l.atdUtc).getTime();
    return Number.isFinite(tMs) && tMs <= nowMs;
  });
  const clockBeforeLatestLog =
    picLogs.length > 0 &&
    picLogs.some((l) => {
      const tMs = new Date(l.ataUtc || l.atdUtc).getTime();
      return Number.isFinite(tMs) && tMs > nowMs;
    });

  const lastPicLog = pastPicLogs[0];
  let restMinutes: number | null = null;
  if (lastPicLog && !activeDuty) {
    const lastEndIso = lastPicLog.ataUtc || lastPicLog.atdUtc;
    const diff = Math.round((nowMs - new Date(lastEndIso).getTime()) / 60000);
    restMinutes = Number.isFinite(diff) ? Math.max(0, diff) : 0;
  }

  const ms7d = 7 * 24 * 60 * 60 * 1000;
  const ms28d = 28 * 24 * 60 * 60 * 1000;

  let rolling7dMinutes = 0;
  let rolling28dMinutes = 0;

  for (const log of pastPicLogs) {
    const tMs = new Date(log.ataUtc || log.atdUtc).getTime();
    if (Number.isNaN(tMs)) continue;
    const delta = nowMs - tMs;
    if (delta >= -60_000 && delta <= ms28d) {
      rolling28dMinutes += Math.max(0, log.durationMinutes || 0);
      if (delta <= ms7d) {
        rolling7dMinutes += Math.max(0, log.durationMinutes || 0);
      }
    }
  }

  const monthlyLimitMinutes = 6000; // 100h CAD 371 28-day flight time limit
  const monthlyQuotaPct = Math.min(100, Math.round((rolling28dMinutes / monthlyLimitMinutes) * 100));

  const longHaulRequiredRestMin = standard === 'STRICT' ? 36 * 60 : 24 * 60;
  const shortHaulRequiredRestMin = standard === 'STRICT' ? 14 * 60 : 12 * 60;

  const isRestedForLongHaul = !activeDuty && (restMinutes === null || restMinutes >= longHaulRequiredRestMin);
  const isRestedForShortHaul = !activeDuty && (restMinutes === null || restMinutes >= shortHaulRequiredRestMin);

  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const activeRegs = new Set<string>();
  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
    activeRegs.add((d.aircraftReg || '').toUpperCase());
    if (d.outbound?.aircraftReg) activeRegs.add(d.outbound.aircraftReg.toUpperCase());
    if (d.inbound?.aircraftReg) activeRegs.add(d.inbound.aircraftReg.toUpperCase());
  }

  // P19.3 Ghost Stranded Alert Fix:
  // 1) When Living Fleet AI is enabled, released outstation aircraft are automatically rotated by AI — never flag as stranded!
  // 2) Even in static mode, if the pilot is already at another outstation OR a newer flight on another tail has occurred
  //    (e.g. overnight tail swap B-LRC -> B-LQA returning to VHHH), suppress misleading stranded banners.
  const livingEnabled = profile.livingFleetEnabled !== false;
  const pilotLoc = getPilotLocationState(dispatches, logs, homeBase, nowMs);
  const latestAnyLogMs = logs.reduce((maxMs, l) => {
    const t = Date.parse(l.ataUtc || l.atdUtc || '');
    return Number.isFinite(t) && t <= nowMs && t > maxMs ? t : maxMs;
  }, 0);

  const strandedAircraft =
    livingEnabled || pilotLoc.isAtOutstation
      ? []
      : fleet.filter((ac) => {
          const loc = (ac.currentLocation || '').toUpperCase();
          if (!loc || loc === homeBase) return false;
          const regUpper = ac.registration.toUpperCase();
          if (activeRegs.has(regUpper)) return false;
          const latestRegLogMs = logs.reduce((maxMs, l) => {
            if (l.aircraftReg.toUpperCase() !== regUpper) return maxMs;
            const t = Date.parse(l.ataUtc || l.atdUtc || '');
            return Number.isFinite(t) && t <= nowMs && t > maxMs ? t : maxMs;
          }, 0);
          if (latestRegLogMs > 0 && latestAnyLogMs > latestRegLogMs) {
            return false;
          }
          return true;
        });

  return {
    nowIso,
    standard,
    inDuty: Boolean(activeDuty),
    activeDuty,
    lastPicLog,
    restMinutes,
    clockBeforeLatestLog,
    longHaulRequiredRestMin,
    shortHaulRequiredRestMin,
    isRestedForLongHaul,
    isRestedForShortHaul,
    rolling7dMinutes,
    rolling28dMinutes,
    monthlyLimitMinutes,
    monthlyQuotaPct,
    strandedAircraft,
  };
}

function getPreferredTypesForMission(
  eteMinutes: number,
  demandTag: DemandTag,
  isCargo: boolean
): string[] {
  if (isCargo || demandTag === '货运刚需') {
    if (eteMinutes <= 560) return ['B744F', 'B748F', 'B77W'];
    if (eteMinutes <= 840) return ['B748F', 'B744F', 'B77W'];
    return ['B748F', 'B77W'];
  }
  if (eteMinutes <= 210) {
    if (demandTag === '干线高峰加密' || demandTag === '商旅会议加密') {
      return ['B773', 'A333', 'A21N', 'A359'];
    }
    return ['A21N', 'B773', 'A333', 'A359'];
  }
  if (eteMinutes <= 450) {
    if (
      demandTag === '干线高峰加密' ||
      demandTag === '商旅会议加密' ||
      demandTag === '旅游旺季加班'
    ) {
      return ['B773', 'A333', 'A359', 'B77W'];
    }
    return ['A333', 'B773', 'A359', 'B77W'];
  }
  if (eteMinutes <= 740) {
    return ['A359', 'B77W', 'A35K', 'A333'];
  }
  return ['A35K', 'A359', 'B77W'];
}

export function getQualifiedFleetPool(
  fleet: Aircraft[],
  profile: PilotProfile,
  ignoreQualification = false
): Aircraft[] {
  if (ignoreQualification) return fleet;

  const division: PilotDivision = profile.pilotDivision || 'ALL';
  const ratings = (profile.typeRatings || []).map((t) => t.toUpperCase()).filter(Boolean);

  let pool = fleet;
  if (division === 'PAX') {
    pool = pool.filter((a) => !isFreighterType(a.type));
  } else if (division === 'CARGO') {
    const freighters = pool.filter((a) => isFreighterType(a.type));
    if (freighters.length > 0) pool = freighters;
  }

  if (ratings.length > 0) {
    const rated = pool.filter((a) => ratings.includes(a.type.toUpperCase()));
    pool = rated;
  }

  return pool;
}

export function buildTailHandoverSummary(
  snap: AircraftLiveSnapshot | undefined,
  departureIcao: string,
  homeBase: string
): { zh: string; en: string; isTakeover: boolean } | null {
  if (!snap) return null;
  const dep = departureIcao.toUpperCase();
  const home = homeBase.toUpperCase();
  const loc = snap.currentAirportIcao.toUpperCase();

  if (snap.liveState === 'AI_IN_FLIGHT' && snap.activeAiFlight) {
    const fn = snap.activeAiFlight.flightNumber;
    const pct = Math.round(snap.activeAiFlight.progress * 100);
    return {
      zh: `AI 执飞中 (${fn} · ${pct}%) · 接单即自动接管`,
      en: `AI Airborne (${fn} · ${pct}%) · Instant takeover on accept`,
      isTakeover: true,
    };
  }
  if (snap.liveState === 'AI_TURNAROUND') {
    const fn = snap.turnaroundInfo?.prevFlightNumber || '';
    return {
      zh: `AI 过站中 (@${loc}${fn ? ` · ${fn}` : ''}) · 接单即自动接管`,
      en: `AI Turnaround (@${loc}${fn ? ` · ${fn}` : ''}) · Instant takeover on accept`,
      isTakeover: true,
    };
  }
  if (snap.liveState === 'USER_ACTIVE') {
    return {
      zh: `当前由你执勤中 · 请核对任务衔接`,
      en: `Currently on your active duty · Verify turn timing`,
      isTakeover: false,
    };
  }
  // IDLE_READY
  const prev = snap.lastHandover;
  if (loc !== home && loc === dep) {
    return {
      zh: prev
        ? `外站 ${loc} 待命 · 前序 ${prev.by === 'AI' ? 'AI' : '我'}执飞 ${prev.flightNumber} 抵达`
        : `外站 ${loc} 待命可派`,
      en: prev
        ? `Ready @ ${loc} · Arrived via ${prev.by === 'AI' ? 'AI' : 'your'} ${prev.flightNumber}`
        : `Ready at outstation ${loc}`,
      isTakeover: false,
    };
  }
  if (prev?.by === 'AI') {
    return {
      zh: `待命可派 · 前序 AI 执飞 ${prev.flightNumber} 抵港交机`,
      en: `Ready · Handed over by AI (${prev.flightNumber})`,
      isTakeover: false,
    };
  }
  if (prev?.by === 'USER') {
    return {
      zh: `待命可派 · 前序我执飞 ${prev.flightNumber} 抵港整备`,
      en: `Ready · Last flown by you (${prev.flightNumber})`,
      isTakeover: false,
    };
  }
  return {
    zh: `待命可派 · 驻港 ${loc} 整备就绪`,
    en: `Ready · Parked at ${loc}`,
    isTakeover: false,
  };
}

function pickRecommendedAircraft(
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  profile: PilotProfile,
  eteMinutes: number,
  demandTag: DemandTag,
  isCargo: boolean,
  excludeRegs: Set<string>,
  ignoreQualification = false,
  livingFleet?: LivingFleetOverview,
  departureIcao?: string
): Aircraft | undefined {
  const qualifiedFleet = getQualifiedFleetPool(fleet, profile, ignoreQualification);
  if (qualifiedFleet.length === 0) return undefined;

  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const targetDep = (departureIcao || homeBase).toUpperCase();
  const airlineIcao = (profile.airlineIcao || 'CPA').toUpperCase();
  const busyRegs = new Set<string>();
  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
    busyRegs.add(d.aircraftReg.toUpperCase());
    if (d.outbound?.aircraftReg) busyRegs.add(d.outbound.aircraftReg.toUpperCase());
    if (d.inbound?.aircraftReg) busyRegs.add(d.inbound.aircraftReg.toUpperCase());
  }

  // Filter by aircraft range capability
  const rangeCapable = qualifiedFleet.filter(
    (a) => getAircraftMaxEteMinutes(a.type) >= eteMinutes
  );
  const baseEligible = rangeCapable.length > 0 ? rangeCapable : qualifiedFleet;
  const preferredTypes = getPreferredTypesForMission(eteMinutes, demandTag, isCargo);

  // Living Fleet Aware Selection: strictly prefer IDLE_READY (never deadlocks if all AI-busy)
  if (livingFleet) {
    const notUserBusy = baseEligible.filter((a) => {
      const reg = a.registration.toUpperCase();
      if (busyRegs.has(reg) || excludeRegs.has(reg)) return false;
      const snap = livingFleet.byRegistration[reg];
      return snap?.liveState !== 'USER_ACTIVE';
    });
    const sameAirlineCandidates = notUserBusy.filter(
      (a) => (a.airlineIcao || '').toUpperCase() === airlineIcao
    );
    const workingPool =
      sameAirlineCandidates.length > 0
        ? sameAirlineCandidates
        : notUserBusy.length > 0
        ? notUserBusy
        : baseEligible;

    const getSnap = (a: Aircraft) => livingFleet.byRegistration[a.registration.toUpperCase()];

    const sortIdleReady = (list: Aircraft[]) =>
      [...list].sort((a, b) => {
        const sa = getSnap(a);
        const sb = getSnap(b);
        // 1. Parked at departure airport first
        const aAtDep = (sa?.currentAirportIcao || a.currentLocation).toUpperCase() === targetDep ? 0 : 1;
        const bAtDep = (sb?.currentAirportIcao || b.currentLocation).toUpperCase() === targetDep ? 0 : 1;
        if (aAtDep !== bAtDep) return aAtDep - bAtDep;
        // 2. Recently handed over by AI / fresh ready
        const aAiHandover = sa?.lastHandover?.by === 'AI' ? 0 : 1;
        const bAiHandover = sb?.lastHandover?.by === 'AI' ? 0 : 1;
        if (aAiHandover !== bAiHandover) return aAiHandover - bAiHandover;
        // 3. Unflown by user first to spread fleet utilization
        const aZero = a.totalMinutes === 0 ? 0 : 1;
        const bZero = b.totalMinutes === 0 ? 0 : 1;
        if (aZero !== bZero) return aZero - bZero;
        return a.registration.localeCompare(b.registration);
      });

    const sortSoonestAvailable = (list: Aircraft[]) =>
      [...list].sort((a, b) => {
        const sa = getSnap(a);
        const sb = getSnap(b);
        const aRank = sa?.liveState === 'AI_TURNAROUND' ? 0 : 1;
        const bRank = sb?.liveState === 'AI_TURNAROUND' ? 0 : 1;
        if (aRank !== bRank) return aRank - bRank;
        const aEta =
          sa?.turnaroundInfo?.readyAtUtc || sa?.activeAiFlight?.etaUtc || '9999-12-31T00:00:00Z';
        const bEta =
          sb?.turnaroundInfo?.readyAtUtc || sb?.activeAiFlight?.etaUtc || '9999-12-31T00:00:00Z';
        const diff = new Date(aEta).getTime() - new Date(bEta).getTime();
        if (Number.isFinite(diff) && diff !== 0) return diff;
        return a.registration.localeCompare(b.registration);
      });

    const idleReadyPool = workingPool.filter((a) => getSnap(a)?.liveState === 'IDLE_READY');

    // Tier 1: IDLE_READY of preferred type
    for (const t of preferredTypes) {
      const matched = idleReadyPool.filter((a) => a.type.toUpperCase() === t);
      if (matched.length > 0) return sortIdleReady(matched)[0];
    }
    // Tier 2: Any IDLE_READY in workingPool
    if (idleReadyPool.length > 0) {
      return sortIdleReady(idleReadyPool)[0];
    }
    // Tier 3: All matching tails are currently in AI ops -> pick soonest-arriving for instant takeover (never deadlocks)
    for (const t of preferredTypes) {
      const matched = workingPool.filter((a) => a.type.toUpperCase() === t);
      if (matched.length > 0) return sortSoonestAvailable(matched)[0];
    }
    return sortSoonestAvailable(workingPool)[0];
  }

  const idleBase = baseEligible.filter(
    (a) =>
      a.currentLocation.toUpperCase() === targetDep &&
      !busyRegs.has(a.registration.toUpperCase()) &&
      !excludeRegs.has(a.registration.toUpperCase())
  );

  const pool =
    idleBase.filter((a) => (a.airlineIcao || '').toUpperCase() === airlineIcao).length > 0
      ? idleBase.filter((a) => (a.airlineIcao || '').toUpperCase() === airlineIcao)
      : idleBase.length > 0
      ? idleBase
      : baseEligible;

  if (pool.length === 0) return undefined;

  const sortUnflownFirst = (list: Aircraft[]) =>
    [...list].sort((a, b) => {
      const aZero = a.totalMinutes === 0 ? 0 : 1;
      const bZero = b.totalMinutes === 0 ? 0 : 1;
      if (aZero !== bZero) return aZero - bZero;
      const aMs = a.lastFlownAt ? new Date(a.lastFlownAt).getTime() : 0;
      const bMs = b.lastFlownAt ? new Date(b.lastFlownAt).getTime() : 0;
      if (aMs !== bMs) return aMs - bMs;
      if (a.totalMinutes !== b.totalMinutes) return a.totalMinutes - b.totalMinutes;
      return a.registration.localeCompare(b.registration);
    });

  for (const t of preferredTypes) {
    const matched = pool.filter((a) => a.type.toUpperCase() === t);
    if (matched.length > 0) {
      return sortUnflownFirst(matched)[0];
    }
  }

  return sortUnflownFirst(pool)[0];
}

function roundUpToNext15MinUtc(isoUtc: string, addMinutes: number): string {
  const baseMs = new Date(isoUtc).getTime() + addMinutes * 60_000;
  const stepMs = 15 * 60_000;
  const rounded = Math.ceil(baseMs / stepMs) * stepMs;
  return new Date(rounded).toISOString();
}

function getLocalHour24(isoUtc: string, icao: string, customAirports: Record<string, AirportMeta>): number {
  const parts = getAirportLocalParts(new Date(isoUtc), icao, customAirports);
  const hourStr = parts.timeShort.split(':')[0];
  const h = Number(hourStr);
  return Number.isFinite(h) ? h : 12;
}

function computeScheduleWithCurfewCheck(
  scheduleBaseIso: string,
  destIcao: string,
  eteMinutes: number,
  dutyMode: OccMissionDutyMode,
  opsRestriction: string | undefined,
  customAirports: Record<string, AirportMeta>,
  staggerMinutes: number
): {
  reportUtc: string;
  outboundEtdUtc: string;
  outboundEtaUtc: string;
  turnaroundMinutes: number;
  inboundEtdUtc: string;
  inboundEtaUtc: string;
  fdpMinutes: number;
  curfewAdjusted: boolean;
} {
  let outboundEtdUtc = roundUpToNext15MinUtc(scheduleBaseIso, 90 + staggerMinutes);
  let outboundEtaUtc = addMinutesUtc(outboundEtdUtc, eteMinutes);
  let curfewAdjusted = false;

  const hasNightRestriction = Boolean(
    opsRestriction &&
      /(宵禁|夜间|噪音|22:00|23:00|00:00|curfew|night|noise)/i.test(opsRestriction)
  );

  if (hasNightRestriction) {
    const arrHour = getLocalHour24(outboundEtaUtc, destIcao, customAirports);
    if (arrHour >= 22 || arrHour < 6) {
      const hoursToAdd = arrHour >= 22 ? 24 - arrHour + 6.5 : 6.5 - arrHour;
      outboundEtdUtc = addMinutesUtc(outboundEtdUtc, Math.round(hoursToAdd * 60));
      outboundEtaUtc = addMinutesUtc(outboundEtdUtc, eteMinutes);
      curfewAdjusted = true;
    }
  }

  const isLongHaul = eteMinutes > 270;
  // Realistic airline turnaround: short-haul quick turn (105m); long-haul overnight next-cycle (~27h = 24h + 3h ground turn)
  let turnaroundMinutes = isLongHaul
    ? dutyMode === 'DH_PIC'
      ? 27 * 60
      : 27 * 60
    : 105;

  const rawInEtdMs = new Date(outboundEtaUtc).getTime() + turnaroundMinutes * 60_000;
  let inboundEtdUtc = new Date(roundUpToScheduleStep(rawInEtdMs, 15)).toISOString();
  turnaroundMinutes = Math.max(
    45,
    Math.round((new Date(inboundEtdUtc).getTime() - new Date(outboundEtaUtc).getTime()) / 60_000)
  );
  if (hasNightRestriction) {
    const depHour = getLocalHour24(inboundEtdUtc, destIcao, customAirports);
    if (depHour >= 22 || depHour < 6) {
      const hoursToAdd = depHour >= 22 ? 24 - depHour + 6.5 : 6.5 - depHour;
      const adjustedMs = roundUpToScheduleStep(
        new Date(inboundEtdUtc).getTime() + Math.round(hoursToAdd * 60) * 60_000,
        15
      );
      inboundEtdUtc = new Date(adjustedMs).toISOString();
      turnaroundMinutes = Math.max(
        45,
        Math.round((adjustedMs - new Date(outboundEtaUtc).getTime()) / 60_000)
      );
      curfewAdjusted = true;
    }
  }

  const inboundEtaUtc = addMinutesUtc(inboundEtdUtc, eteMinutes);
  const reportUtc = addMinutesUtc(outboundEtdUtc, -75);
  const blockMinutes = eteMinutes + 30;
  const fdpMinutes = isLongHaul
    ? 75 + blockMinutes
    : 75 + blockMinutes * 2 + turnaroundMinutes;

  return {
    reportUtc,
    outboundEtdUtc,
    outboundEtaUtc,
    turnaroundMinutes,
    inboundEtdUtc,
    inboundEtaUtc,
    fdpMinutes,
    curfewAdjusted,
  };
}

/**
 * P19.3 Archived One-Way Return Button Guard:
 * Only show "Schedule Return Leg" on an archived ONE_WAY_OUT task when BOTH hold:
 * 1) Neither Logbook nor active tasks contain any subsequent departure from that outstation after outbound ATA;
 * 2) getPilotLocationState confirms the pilot is STILL currently positioned at that outstation.
 */
export function shouldShowScheduleReturnLeg(
  task: DispatchTask,
  allTasks: DispatchTask[],
  logs: FlightLogEntry[],
  profile: PilotProfile,
  simNowMs?: number
): boolean {
  if (task.status !== 'COMPLETED' || task.tripType !== 'ONE_WAY_OUT' || !task.outbound) {
    return false;
  }
  const homeBase = (profile.homeBase || 'VHHH').trim().toUpperCase();
  const outstation = (task.outbound.arrIcao || '').trim().toUpperCase();
  if (!outstation || outstation === homeBase) return false;

  const outAtaMs = Date.parse(
    task.outbound.ataUtc || task.outbound.etaUtc || task.updatedAtUtc || task.createdAtUtc
  );
  const thresholdMs = Number.isFinite(outAtaMs) ? outAtaMs - 5 * 60_000 : 0;

  // Check Logbook for any subsequent departure from this outstation
  const hasLaterLogDeparture = logs.some((l) => {
    if ((l.depIcao || '').trim().toUpperCase() !== outstation) return false;
    const depMs = Date.parse(l.atdUtc || l.ataUtc || l.createdAtUtc || '');
    return Number.isFinite(depMs) && depMs >= thresholdMs;
  });
  if (hasLaterLogDeparture) return false;

  // Check active/non-completed tasks for any departure from this outstation
  const hasLaterActiveDeparture = allTasks.some((t) => {
    if (t.id === task.id || t.status === 'COMPLETED') return false;
    if (t.missionPattern === 'MULTI_LEG' && t.legs?.length) {
      return t.legs.some((leg) => (leg.originIcao || '').trim().toUpperCase() === outstation);
    }
    const outDep = (t.outbound?.depIcao || '').trim().toUpperCase();
    const inDep = (t.inbound?.depIcao || '').trim().toUpperCase();
    return outDep === outstation || inDep === outstation;
  });
  if (hasLaterActiveDeparture) return false;

  // Confirm pilot's current SSOT location is STILL at this outstation
  const nowMs =
    typeof simNowMs === 'number' && Number.isFinite(simNowMs)
      ? simNowMs
      : getActiveClockDate(profile).getTime();
  const pilotLoc = getPilotLocationState(allTasks, logs, homeBase, nowMs);
  return pilotLoc.isAtOutstation && pilotLoc.currentOrProjectedIcao === outstation;
}

export function resolveDutyRoles(
  mode: OccMissionDutyMode
): { outboundCrewRole: CrewRole; inboundCrewRole: CrewRole; tripType: TripType } {
  switch (mode) {
    case 'DH_PIC':
      return { outboundCrewRole: 'DEADHEAD', inboundCrewRole: 'PIC', tripType: 'ROUND_TRIP' };
    case 'PIC_DH':
      return { outboundCrewRole: 'PIC', inboundCrewRole: 'DEADHEAD', tripType: 'ROUND_TRIP' };
    case 'ONE_WAY_PIC':
      return { outboundCrewRole: 'PIC', inboundCrewRole: 'PIC', tripType: 'ONE_WAY_OUT' };
    case 'PIC_PIC':
    default:
      return { outboundCrewRole: 'PIC', inboundCrewRole: 'PIC', tripType: 'ROUND_TRIP' };
  }
}

function deterministicShuffle<T>(arr: T[], seed: number): T[] {
  const copy = [...arr];
  let s = (seed * 1664525 + 1013904223) >>> 0;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateOccMissions(
  profile: PilotProfile,
  routes: RoutePair[],
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  logs: FlightLogEntry[],
  customAirports: Record<string, AirportMeta>,
  options: OccFilterOptions,
  count = 4
): {
  ftl: FtlSummary;
  pilotLocation: PilotLocationState;
  effectiveDepartureIcao: string;
  isOutstationMode: boolean;
  proposals: OccMissionProposal[];
  livingFleet?: LivingFleetOverview;
} {
  const ftl = computeFtlSummary(logs, fleet, dispatches, profile, options.standard, routes);
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const livingFleet =
    profile.livingFleetEnabled !== false
      ? computeLivingFleetSnapshot(
          fleet,
          dispatches,
          logs,
          routes,
          profile,
          getActiveClockDate(profile).getTime(),
          customAirports
        )
      : undefined;
  const pilotLocation = getPilotLocationState(
    dispatches,
    logs,
    homeBase,
    getActiveClockDate(profile).getTime()
  );
  const isOutstationMode = pilotLocation.isAtOutstation && !options.forceHomeBase;
  const effectiveDepartureIcao = isOutstationMode
    ? pilotLocation.currentOrProjectedIcao
    : homeBase;
  const originMeta = resolveAirportMeta(effectiveDepartureIcao, customAirports);
  const airlinePrefix = profile.callsignPrefix || 'CX';
  const ignoreQual = Boolean(options.ignoreQualification);
  const division: PilotDivision = ignoreQual ? 'ALL' : profile.pilotDivision || 'ALL';
  const destinationTierFilter: DestinationTierFilter = options.destinationTier || 'ALL';
  const cooldownSet = new Set(
    (options.excludeDestIcaos || []).map((c) => c.trim().toUpperCase()).filter(Boolean)
  );

  const qualifiedFleet = getQualifiedFleetPool(fleet, profile, ignoreQual);
  const maxQualifiedEte =
    qualifiedFleet.length > 0
      ? Math.max(...qualifiedFleet.map((a) => getAircraftMaxEteMinutes(a.type)))
      : 1140;

  // Base earliest departure timestamp: strictly after active ETA if airborne
  const nowMs = new Date(ftl.nowIso).getTime();
  const availMs = pilotLocation.availableAfterUtc
    ? new Date(pilotLocation.availableAfterUtc).getTime()
    : NaN;
  const scheduleBaseIso =
    Number.isFinite(availMs) && availMs > nowMs
      ? pilotLocation.availableAfterUtc!
      : ftl.activeDuty
      ? ftl.activeDuty.finalEtaUtc
      : ftl.nowIso;

  const bucketDef =
    OCC_DURATION_BUCKETS.find((b) => b.id === options.durationBucket) || OCC_DURATION_BUCKETS[0];

  const matchesBucket = (eteMinutes: number): boolean => {
    if (eteMinutes > maxQualifiedEte) return false;
    if (options.durationBucket === 'ALL') return true;
    const metricVal = options.timeMetric === 'BLOCK' ? eteMinutes + 30 : eteMinutes;
    return metricVal >= bucketDef.minMinutes && metricVal <= bucketDef.maxMinutes;
  };

  const matchesRegion = (occRegion: OccRegion): boolean => {
    if (options.regions.length === 0) return true;
    return options.regions.includes(occRegion);
  };

  const matchesDestinationTier = (tier: DestinationTier): boolean => {
    if (destinationTierFilter === 'ALL') return true;
    return tier === destinationTierFilter;
  };

  interface RawCandidate {
    key: string;
    source:
      | 'CATALOG'
      | 'TYPE_A'
      | 'TYPE_B'
      | 'STRANDED'
      | 'OUTSTATION_RETURN'
      | 'FIFTH_FREEDOM';
    destIcao: string;
    cityZh: string;
    cityEn: string;
    occRegion: OccRegion;
    catalogRegion: Region;
    destinationTier: DestinationTier;
    destTimezone: string;
    distanceNm: number;
    eteMinutes: number;
    demandTag: DemandTag;
    isCargo: boolean;
    isOutstationReturn?: boolean;
    isFifthFreedomExtension?: boolean;
    opsRestriction?: string;
    fifthFreedomStop?: string;
    notes: string;
    existingRoute?: RoutePair;
    strandedAircraft?: Aircraft;
  }

  const catalogByDest = new Map<string, RoutePair>();
  for (const r of routes) {
    if (r.hubIcao.toUpperCase() === homeBase) {
      catalogByDest.set(r.destIcao.toUpperCase(), r);
    }
  }

  // Helper: balanced selection with cooldown avoidance and cross-tier / cross-region diversity
  const pickBalancedCandidates = (
    pool: RawCandidate[],
    needed: number,
    alreadyUsedDests: Set<string>,
    seedOffset: number
  ): RawCandidate[] => {
    const fresh = pool.filter((c) => !cooldownSet.has(c.destIcao) && !alreadyUsedDests.has(c.destIcao));
    const cooled = pool.filter((c) => cooldownSet.has(c.destIcao) && !alreadyUsedDests.has(c.destIcao));

    const orderPool = (list: RawCandidate[], sOff: number) => {
      if (division === 'CARGO') {
        const dedicatedCargo = list.filter((c) =>
          ['EDDF', 'KIAH', 'KMIA', 'KLAX', 'KJFK', 'ZSPD', 'ZBAA', 'OMDB', 'YSSY', 'EGLL', 'PANC'].includes(
            c.destIcao
          )
        );
        const otherCargo = list.filter((c) => !dedicatedCargo.includes(c));
        return [
          ...deterministicShuffle(dedicatedCargo, sOff + 19),
          ...deterministicShuffle(otherCargo, sOff + 31),
        ];
      }
      return deterministicShuffle(list, sOff + 17);
    };

    const orderedFresh = orderPool(fresh, seedOffset);
    const orderedCooled = orderPool(cooled, seedOffset + 53);
    const selected: RawCandidate[] = [];
    const localUsed = new Set<string>(alreadyUsedDests);

    const pickFromList = (list: RawCandidate[]) => {
      // Pass 1: When destinationTierFilter === 'ALL', ensure diverse destination tiers across slots
      if (destinationTierFilter === 'ALL' && selected.length < needed) {
        const tierOrder: DestinationTier[] = [
          'HIDDEN_GEM',
          'REGIONAL_CITY',
          'METRO',
          'MEGA_HUB',
        ];
        const rotatedTiers = tierOrder.map(
          (_, i) => tierOrder[(i + Math.abs(seedOffset)) % tierOrder.length]
        );
        const usedRegions = new Set<string>(selected.map((s) => s.occRegion));
        for (const targetTier of rotatedTiers) {
          if (selected.length >= needed) break;
          const match =
            list.find(
              (c) =>
                !localUsed.has(c.destIcao) &&
                c.destinationTier === targetTier &&
                !usedRegions.has(c.occRegion)
            ) ||
            list.find((c) => !localUsed.has(c.destIcao) && c.destinationTier === targetTier);
          if (match) {
            selected.push(match);
            localUsed.add(match.destIcao);
            usedRegions.add(match.occRegion);
          }
        }
      }

      // Pass 2: Distinct source + region buckets
      const seenBuckets = new Set<string>(selected.map((s) => `${s.source}-${s.occRegion}`));
      for (const c of list) {
        if (selected.length >= needed) break;
        if (localUsed.has(c.destIcao)) continue;
        const divKey = `${c.source}-${c.occRegion}`;
        if (!seenBuckets.has(divKey)) {
          selected.push(c);
          localUsed.add(c.destIcao);
          seenBuckets.add(divKey);
        }
      }

      // Pass 3: Fill remaining slots from list
      for (const c of list) {
        if (selected.length >= needed) break;
        if (localUsed.has(c.destIcao)) continue;
        selected.push(c);
        localUsed.add(c.destIcao);
      }
    };

    // Prefer fresh (non-cooldown) first; only touch cooldown pool if fresh exhausted
    pickFromList(orderedFresh);
    if (selected.length < needed) {
      pickFromList(orderedCooled);
    }
    return selected;
  };

  const picked: RawCandidate[] = [];
  const usedDests = new Set<string>();

  if (isOutstationMode) {
    // =========================================================================
    // OUTSTATION MODE:
    //   Slot A (index 0): Forced Return Mainline ([OUTSTATION] -> [HOME])
    //   Slots B/C/D: Fifth-Freedom Extensions ([OUTSTATION] -> [ONWARD])
    // =========================================================================
    const outstationIcao = effectiveDepartureIcao;
    const homeMeta = resolveAirportMeta(homeBase, customAirports);
    const matchingHomeRoute = catalogByDest.get(outstationIcao);
    const returnNm =
      matchingHomeRoute?.distanceNm ||
      calculateGreatCircleNm(outstationIcao, homeBase, customAirports) ||
      3000;
    const returnEte = matchingHomeRoute?.estMinutes || estimateFlightMinutesFromNm(returnNm);
    const isCargoMode = division === 'CARGO';

    // Prefer aircraft parked at outstation, or the active aircraft enroute to outstation
    const outstationAircraft =
      qualifiedFleet.find(
        (a) =>
          a.currentLocation.toUpperCase() === outstationIcao &&
          getAircraftMaxEteMinutes(a.type) >= returnEte
      ) ||
      (pilotLocation.activeAircraftReg
        ? qualifiedFleet.find(
            (a) =>
              a.registration.toUpperCase() === pilotLocation.activeAircraftReg?.toUpperCase() &&
              getAircraftMaxEteMinutes(a.type) >= returnEte
          )
        : undefined);

    picked.push({
      key: `outstation-return-${outstationIcao}-${homeBase}`,
      source: 'OUTSTATION_RETURN',
      destIcao: homeBase,
      cityZh: homeMeta.city || homeBase,
      cityEn: homeMeta.city || homeBase,
      occRegion: matchingHomeRoute
        ? mapCatalogRegionToOccRegion(matchingHomeRoute.region, outstationIcao)
        : '中国大陆',
      catalogRegion: matchingHomeRoute?.region || '大中华',
      destinationTier: getDestinationTier(homeBase),
      destTimezone: homeMeta.timezone || 'UTC',
      distanceNm: returnNm,
      eteMinutes: returnEte,
      demandTag: isCargoMode ? '货运刚需' : '日常客运刚需',
      isCargo: isCargoMode,
      isOutstationReturn: true,
      opsRestriction: matchingHomeRoute?.opsRestriction,
      notes:
        pilotLocation.lastCrewRole === 'DEADHEAD'
          ? `外站 ${outstationIcao} 置位衔接 · 休整后 PIC 主飞返港 ${homeBase}`
          : `外站 ${outstationIcao} 返港主线 · 执飞回基地 ${homeBase}`,
      existingRoute: isCargoMode ? undefined : matchingHomeRoute,
      strandedAircraft: outstationAircraft,
    });
    usedDests.add(homeBase);
    usedDests.add(outstationIcao);

    // Build Fifth-Freedom Onward Pool from both routes & expansion pool
    const onwardCandidates: RawCandidate[] = [];
    const seenOnward = new Set<string>([homeBase, outstationIcao]);

    const addOnwardCandidate = (item: {
      icao: string;
      cityZh: string;
      cityEn: string;
      occRegion: OccRegion;
      catalogRegion: Region;
      destinationTier: DestinationTier;
      opsRestriction?: string;
      isCargo?: boolean;
      notesZh: string;
    }) => {
      const code = item.icao.toUpperCase();
      if (seenOnward.has(code)) return;
      if (division === 'PAX' && item.isCargo) return;

      const gcNm = calculateGreatCircleNm(outstationIcao, code, customAirports);
      const maxFifthFreedomNm =
        options.durationBucket === '12-14' ||
        options.durationBucket === '14-16' ||
        options.regions.length > 0
          ? 7400
          : 4850;
      if (!gcNm || gcNm < 220 || gcNm > maxFifthFreedomNm) return;
      const eteMin = estimateFlightMinutesFromNm(gcNm);
      if (!matchesBucket(eteMin) || !matchesRegion(item.occRegion)) return;
      if (!matchesDestinationTier(item.destinationTier)) return;

      seenOnward.add(code);
      const meta = resolveAirportMeta(code, customAirports);
      const forceCargo = division === 'CARGO';
      onwardCandidates.push({
        key: `5f-${outstationIcao}-${code}`,
        source: 'FIFTH_FREEDOM',
        destIcao: code,
        cityZh: item.cityZh,
        cityEn: item.cityEn || meta.city || code,
        occRegion: item.occRegion,
        catalogRegion: item.catalogRegion,
        destinationTier: item.destinationTier,
        destTimezone: meta.timezone || 'UTC',
        distanceNm: gcNm,
        eteMinutes: eteMin,
        demandTag: forceCargo ? '货运刚需' : '新航点/第五航权开拓',
        isCargo: forceCargo || Boolean(item.isCargo),
        isFifthFreedomExtension: true,
        fifthFreedomStop: outstationIcao,
        opsRestriction: item.opsRestriction,
        notes: `经 ${outstationIcao} 第五航权延伸至 ${item.cityZh} · ${item.notesZh}`,
      });
    };

    for (const exp of OCC_EXPANSION_POOL) {
      addOnwardCandidate({
        icao: exp.icao,
        cityZh: exp.cityZh,
        cityEn: exp.cityEn,
        occRegion: exp.occRegion,
        catalogRegion: exp.catalogRegion,
        destinationTier: getDestinationTier(exp.icao, exp.destinationTier),
        opsRestriction: exp.opsRestriction,
        isCargo: exp.isCargo,
        notesZh: exp.notesZh,
      });
    }
    for (const r of routes) {
      const destUpper = r.destIcao.toUpperCase();
      const occReg = mapCatalogRegionToOccRegion(r.region, destUpper);
      const meta = resolveAirportMeta(destUpper, customAirports);
      addOnwardCandidate({
        icao: destUpper,
        cityZh: r.city,
        cityEn: meta.city || r.city,
        occRegion: occReg,
        catalogRegion: r.region,
        destinationTier: getDestinationTier(destUpper, r.destinationTier),
        opsRestriction: r.opsRestriction,
        notesZh: r.notes || '跨区延伸航段',
      });
    }

    const pickedOnward = pickBalancedCandidates(
      onwardCandidates,
      Math.max(0, count - 1),
      usedDests,
      options.seedOffset
    );
    for (const c of pickedOnward) {
      picked.push(c);
      usedDests.add(c.destIcao);
    }
  } else {
    // =========================================================================
    // HOME BASE MODE
    // =========================================================================
    const candidates: RawCandidate[] = [];

    // Priority 0: Stranded outstation aircraft recovery (only if aircraft matches qualification)
    for (const ac of ftl.strandedAircraft) {
      if (!qualifiedFleet.some((q) => q.registration === ac.registration)) continue;
      const outstation = ac.currentLocation.toUpperCase();
      const meta = resolveAirportMeta(outstation, customAirports);
      const catalogMatch = catalogByDest.get(outstation);
      const gcNm =
        catalogMatch?.distanceNm ||
        calculateGreatCircleNm(homeBase, outstation, customAirports) ||
        2800;
      const eteMin = catalogMatch?.estMinutes || estimateFlightMinutesFromNm(gcNm);
      const occReg = catalogMatch
        ? mapCatalogRegionToOccRegion(catalogMatch.region, outstation)
        : '欧洲';
      const destTier = getDestinationTier(outstation, catalogMatch?.destinationTier);
      if (matchesBucket(eteMin) && matchesRegion(occReg) && matchesDestinationTier(destTier)) {
        candidates.push({
          key: `stranded-${ac.registration}-${outstation}`,
          source: 'STRANDED',
          destIcao: outstation,
          cityZh: catalogMatch?.city || meta.city,
          cityEn: meta.city,
          occRegion: occReg,
          catalogRegion: catalogMatch?.region || '自定义',
          destinationTier: destTier,
          destTimezone: meta.timezone || 'UTC',
          distanceNm: gcNm,
          eteMinutes: eteMin,
          demandTag: '外站滞留接机',
          isCargo: isFreighterType(ac.type),
          opsRestriction: catalogMatch?.opsRestriction,
          notes: `${ac.registration} (${ac.type}) 当前滞留外站 ${outstation}，建议置位接机飞返 ${homeBase}`,
          existingRoute: catalogMatch,
          strandedAircraft: ac,
        });
      }
    }

    // Layer 1: Existing User Route Catalog
    if (options.source === 'ALL' || options.source === 'CATALOG') {
      for (const r of routes) {
        if (r.hubIcao.toUpperCase() !== homeBase) continue;
        const destUpper = r.destIcao.toUpperCase();
        const occReg = mapCatalogRegionToOccRegion(r.region, destUpper);
        const destTier = getDestinationTier(destUpper, r.destinationTier);
        if (
          !matchesBucket(r.estMinutes) ||
          !matchesRegion(occReg) ||
          !matchesDestinationTier(destTier)
        ) {
          continue;
        }
        const destMeta = resolveAirportMeta(destUpper, customAirports);
        const isCargoMode = division === 'CARGO';
        const demandTag: DemandTag = isCargoMode
          ? '货运刚需'
          : r.estMinutes >= 660
          ? '日常客运刚需'
          : r.region === '日韩' || r.region === '东南亚'
          ? '旅游旺季加班'
          : '商旅会议加密';
        candidates.push({
          key: `cat-${r.id}`,
          source: 'CATALOG',
          destIcao: destUpper,
          cityZh: r.city,
          cityEn: destMeta.city || r.city,
          occRegion: occReg,
          catalogRegion: r.region,
          destinationTier: destTier,
          destTimezone: r.destTimezone || destMeta.timezone || 'UTC',
          distanceNm: r.distanceNm,
          eteMinutes: r.estMinutes,
          demandTag,
          isCargo: isCargoMode,
          opsRestriction: r.opsRestriction,
          notes: isCargoMode ? `全货机洲际/区域货运包机 · ${r.city}` : r.notes || '航线库标准班次',
          existingRoute: isCargoMode ? undefined : r,
        });
      }
    }

    // Layer 2: Dynamic A/B Expansion Pool (including 14 Hidden Gems & Featured Destinations)
    if (options.source === 'ALL' || options.source === 'TYPE_A' || options.source === 'TYPE_B') {
      for (const exp of OCC_EXPANSION_POOL) {
        if (options.source !== 'ALL' && exp.source !== options.source) continue;
        if (exp.icao === homeBase) continue;
        if (division === 'PAX' && (exp.isCargo || exp.demandTag === '货运刚需')) continue;

        const catalogDup = catalogByDest.get(exp.icao);
        if (catalogDup && options.source === 'ALL' && division !== 'CARGO') continue;

        const destTier = getDestinationTier(exp.icao, exp.destinationTier);
        if (!matchesDestinationTier(destTier)) continue;

        const destMeta = resolveAirportMeta(exp.icao, customAirports);
        const gcNm = calculateGreatCircleNm(homeBase, exp.icao, customAirports) || 3200;
        const eteMin =
          homeBase === 'VHHH' && exp.vhhhEteMin
            ? exp.vhhhEteMin
            : estimateFlightMinutesFromNm(gcNm);

        if (!matchesBucket(eteMin) || !matchesRegion(exp.occRegion)) continue;

        const forceCargo = division === 'CARGO';
        candidates.push({
          key: `exp-${exp.source}-${exp.icao}`,
          source: exp.source,
          destIcao: exp.icao,
          cityZh: exp.cityZh,
          cityEn: exp.cityEn,
          occRegion: exp.occRegion,
          catalogRegion: exp.catalogRegion,
          destinationTier: destTier,
          destTimezone: destMeta.timezone || 'UTC',
          distanceNm: gcNm,
          eteMinutes: eteMin,
          demandTag: forceCargo ? '货运刚需' : exp.demandTag,
          isCargo: forceCargo || Boolean(exp.isCargo),
          opsRestriction: exp.opsRestriction,
          fifthFreedomStop: exp.fifthFreedomStop,
          notes: forceCargo && !exp.isCargo ? `航空货运干线/旺季包机 · ${exp.cityZh}` : exp.notesZh,
          existingRoute: forceCargo ? undefined : catalogDup,
        });
      }
    }

    const strandedCandidates = candidates.filter((c) => c.source === 'STRANDED');
    const regularPool = candidates.filter((c) => c.source !== 'STRANDED');

    // Empty-Routes & Freelance Mode Global Fallback (P17):
    // When routes = [] or pilot departs from an arbitrary freelance hub (e.g. KJFK / EDDF),
    // dynamically supplement from the 5,203 global airports database if pool has < count matches.
    if (regularPool.length < count) {
      const seenExp = new Set<string>([homeBase, ...regularPool.map((c) => c.destIcao)]);
      const allGlobal = getAllGlobalAirportsList();
      const origMetaHome = resolveAirportMeta(homeBase, customAirports);
      const oLat = origMetaHome.lat ?? 22.3089;
      const oLon = origMetaHome.lon ?? 113.9146;
      const rad = Math.PI / 180;

      const inferOccRegFast = (ap: AirportMeta): OccRegion => {
        const c = (ap.country || '').toUpperCase();
        const tz = (ap.timezone || '').toLowerCase();
        if (c === 'CN' || /^Z[A-Z]/.test(ap.icao)) return '中国大陆';
        if (['JP', 'KR', 'TW', 'HK', 'MO'].includes(c)) return '日韩港台';
        if (['SG', 'MY', 'TH', 'VN', 'PH', 'ID', 'MV'].includes(c)) return '东南亚';
        if (tz.startsWith('australia/') || tz.startsWith('pacific/auckland') || /^(Y|NZ|NT)/.test(ap.icao)) {
          return '大洋洲';
        }
        if (tz.startsWith('europe/') || /^[ELU]/.test(ap.icao) || c === 'TR') return '欧洲';
        if (['BR', 'AR', 'CL', 'CO', 'PE', 'MX'].includes(c)) return '拉美/南美';
        if (tz.startsWith('america/') || /^[KCP]/.test(ap.icao)) return '北美';
        return '中东/非洲';
      };

      const inferCatRegFast = (occR: OccRegion): Region => {
        switch (occR) {
          case '中国大陆':
            return '大中华';
          case '日韩港台':
            return '日韩';
          case '东南亚':
            return '东南亚';
          case '大洋洲':
            return '大洋洲';
          case '欧洲':
            return '欧洲';
          case '北美':
            return '北美';
          case '拉美/南美':
            return '南美';
          default:
            return '中东';
        }
      };

      for (let i = 0; i < allGlobal.length && regularPool.length < count * 4; i += 1) {
        const ap = allGlobal[i];
        if (seenExp.has(ap.icao) || !ap.iata || ap.iata.length !== 3) continue;
        const destTier = getDestinationTier(ap.icao);
        if (!matchesDestinationTier(destTier)) continue;
        const occReg = inferOccRegFast(ap);
        if (!matchesRegion(occReg)) continue;

        const dLat = ((ap.lat as number) - oLat) * rad;
        const dLon = ((ap.lon as number) - oLon) * rad;
        const h =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(oLat * rad) *
            Math.cos((ap.lat as number) * rad) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
        const gcNm = Math.round(3440.065 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
        if (gcNm < 220 || gcNm > 8200) continue;
        const eteMin = estimateFlightMinutesFromNm(gcNm);
        if (!matchesBucket(eteMin)) continue;

        seenExp.add(ap.icao);
        const forceCargo = division === 'CARGO';
        regularPool.push({
          key: `global-${homeBase}-${ap.icao}`,
          source: 'TYPE_B',
          destIcao: ap.icao,
          cityZh: ap.city || ap.icao,
          cityEn: ap.city || ap.icao,
          occRegion: occReg,
          catalogRegion: inferCatRegFast(occReg),
          destinationTier: destTier,
          destTimezone: ap.timezone || 'UTC',
          distanceNm: gcNm,
          eteMinutes: eteMin,
          demandTag: forceCargo ? '货运刚需' : '新航点/第五航权开拓',
          isCargo: forceCargo,
          notes: `${ap.city || ap.icao} (${ap.iata})`,
        });
      }
    }

    for (const s of strandedCandidates) {
      if (picked.length >= count) break;
      if (!usedDests.has(s.destIcao)) {
        picked.push(s);
        usedDests.add(s.destIcao);
      }
    }

    const balancedRegular = pickBalancedCandidates(
      regularPool,
      Math.max(0, count - picked.length),
      usedDests,
      options.seedOffset
    );
    for (const c of balancedRegular) {
      picked.push(c);
      usedDests.add(c.destIcao);
    }
  }

  // Hard Dispatch Gate: reserve actively airborne / scheduled legs so OCC never collides
  const batchUsedFlightNos = new Set<string>();
  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
    if (
      d.outbound?.flightNo &&
      (d.status === 'OUTBOUND' || (d.status === 'SCHEDULED' && d.tripType !== 'ONE_WAY_IN'))
    ) {
      batchUsedFlightNos.add(normalizeFlightNumber(d.outbound.flightNo));
    }
    if (
      d.inbound?.flightNo &&
      (d.status === 'INBOUND' || (d.status === 'SCHEDULED' && d.tripType === 'ONE_WAY_IN'))
    ) {
      batchUsedFlightNos.add(normalizeFlightNumber(d.inbound.flightNo));
    }
  }
  const batchUsedRegs = new Set<string>();

  const passesHardDispatchGate = (
    outNo: string,
    inNo: string,
    guardDestIcao: string,
    occRegion: OccRegion,
    tier: FlightNumberTier,
    checkTierBand: boolean,
    isReturnHomePrimary = false
  ): boolean => {
    const outNorm = normalizeFlightNumber(outNo);
    const inNorm = normalizeFlightNumber(inNo);
    if (!outNorm || !inNorm || outNorm === inNorm) return false;
    if (batchUsedFlightNos.has(outNorm)) return false;
    // For outstation return primary (one-way back home), inboundFlightNo is just the paired outbound reference (may currently be airborne as CX809)
    if (!isReturnHomePrimary && batchUsedFlightNos.has(inNorm)) return false;

    const outNum = extractFlightNumericPart(outNorm);
    const inNum = extractFlightNumericPart(inNorm);
    if (outNum === null || inNum === null) return false;
    if (isReturnHomePrimary) {
      if (outNum % 2 !== 0 || inNum % 2 !== 1) return false;
    } else {
      if (outNum % 2 !== 1 || inNum % 2 !== 0) return false;
    }

    // Cross-destination real-world blacklist check (same-route seasonal like YBCS CX147/146 is allowed)
    const outConflicts = checkFlightNumberConflicts(outNorm, [], undefined, guardDestIcao);
    const inConflicts = checkFlightNumberConflicts(inNorm, [], undefined, guardDestIcao);
    if (
      outConflicts.some((c) => c.severity === 'conflict') ||
      inConflicts.some((c) => c.severity === 'conflict')
    ) {
      return false;
    }

    if (checkTierBand && outNorm.startsWith('CX')) {
      if (!isFlightNumberInExpectedTierBand(outNorm, occRegion, tier, guardDestIcao)) return false;
      if (!isFlightNumberInExpectedTierBand(inNorm, occRegion, tier, guardDestIcao)) return false;
    }

    return true;
  };

  const proposals: OccMissionProposal[] = [];

  for (let idx = 0; idx < picked.length; idx += 1) {
    const cand = picked[idx];
    const destMeta = resolveAirportMeta(cand.destIcao, customAirports);

    const recommendedAc =
      cand.strandedAircraft ||
      pickRecommendedAircraft(
        fleet,
        dispatches,
        profile,
        cand.eteMinutes,
        cand.demandTag,
        cand.isCargo,
        batchUsedRegs,
        ignoreQual,
        livingFleet,
        effectiveDepartureIcao
      );
    if (!recommendedAc) continue;
    batchUsedRegs.add(recommendedAc.registration.toUpperCase());
    const recLiveSnap = livingFleet?.byRegistration[recommendedAc.registration.toUpperCase()];
    const handoverNote = buildTailHandoverSummary(recLiveSnap, effectiveDepartureIcao, homeBase);

    let dutyMode: OccMissionDutyMode;
    let ftlRecommendedDhReason: string | undefined;

    if (cand.isOutstationReturn) {
      dutyMode = 'ONE_WAY_PIC';
      if (pilotLocation.lastCrewRole === 'DEADHEAD') {
        ftlRecommendedDhReason = `前序为 DEADHEAD 置位赴 ${effectiveDepartureIcao}，已安排外站酒店满休后 PIC 主驾执飞返港`;
      }
    } else if (cand.isFifthFreedomExtension) {
      dutyMode = options.dutyMode === 'SMART' ? 'ONE_WAY_PIC' : options.dutyMode;
    } else if (cand.source === 'STRANDED') {
      dutyMode = options.dutyMode === 'SMART' ? 'DH_PIC' : options.dutyMode;
      ftlRecommendedDhReason = `外站 ${cand.destIcao} 滞留飞机接机：去程置位赴外站，休整后主飞返港`;
    } else if (options.dutyMode === 'SMART') {
      const isLongHaul = cand.eteMinutes >= 480;
      if (isLongHaul && !ftl.inDuty && !ftl.isRestedForLongHaul) {
        dutyMode = 'DH_PIC';
        const restStr = ftl.restMinutes !== null ? formatDurationMinutes(ftl.restMinutes) : '0h';
        ftlRecommendedDhReason = `当前已休 ${restStr}（未满 ${Math.round(
          ftl.longHaulRequiredRestMin / 60
        )}h 长途标准），推荐去程置位 + 外站满休后主飞返港`;
      } else if (cand.eteMinutes >= 780 && idx === picked.length - 1 && picked.length >= 3) {
        dutyMode = 'ONE_WAY_PIC';
      } else {
        dutyMode = 'PIC_PIC';
      }
    } else {
      dutyMode = options.dutyMode;
    }

    const { outboundCrewRole, inboundCrewRole } = resolveDutyRoles(dutyMode);
    const isCargoMission = cand.isCargo || isFreighterType(recommendedAc.type);

    // 1. One-City-One-Number Lock + 4-Tier Classification
    let flightTier: FlightNumberTier;
    let outboundFlightNo: string;
    let inboundFlightNo: string;
    let lockedCatalogPair = false;
    const guardDestIcao = cand.isOutstationReturn ? effectiveDepartureIcao : cand.destIcao;

    if (cand.isOutstationReturn) {
      if (cand.existingRoute && !isCargoMission) {
        // Return mainline: primary leg is the catalog's inboundFlightNo (even, e.g. CX808)
        outboundFlightNo = cand.existingRoute.inboundFlightNo;
        inboundFlightNo = cand.existingRoute.outboundFlightNo;
        flightTier =
          cand.existingRoute.flightTier ||
          inferTierFromFlightNumber(cand.existingRoute.inboundFlightNo);
        lockedCatalogPair = true;
      } else {
        flightTier = classifyFlightNumberTier({
          destIcao: effectiveDepartureIcao,
          region: cand.occRegion,
          distanceNm: cand.distanceNm,
          eteMinutes: cand.eteMinutes,
          source: 'TYPE_B',
          demandTag: cand.demandTag,
          isCargo: isCargoMission,
          aircraftType: recommendedAc.type,
        });
        const safePair = suggestSafeFlightPair(airlinePrefix, cand.occRegion, routes, {
          tier: flightTier,
          isCargo: isCargoMission,
          seedKey: `ret-${effectiveDepartureIcao}-${options.seedOffset}`,
          destIcao: effectiveDepartureIcao,
          excludeNumbers: batchUsedFlightNos,
        });
        // Swap so return-to-home primary leg is EVEN
        outboundFlightNo = safePair.inboundFlightNo;
        inboundFlightNo = safePair.outboundFlightNo;
      }
    } else if (cand.existingRoute && !isCargoMission) {
      // Dynamic Custom OCC: never hijack a fixed mainline flight number (e.g. CX185) at a sliding ad-hoc time;
      // allocate a clean TIER2_EXTRA (CX2xxx) extra-section flight pair when Living Fleet timetable hosting is active!
      if (livingFleet) {
        flightTier = 'TIER2_EXTRA';
        const extraPair = suggestSafeFlightPair(airlinePrefix, cand.occRegion, routes, {
          tier: 'TIER2_EXTRA',
          isCargo: false,
          seedKey: `extra-${effectiveDepartureIcao}-${cand.destIcao}-${options.seedOffset}`,
          destIcao: cand.destIcao,
          excludeNumbers: batchUsedFlightNos,
        });
        outboundFlightNo = extraPair.outboundFlightNo;
        inboundFlightNo = extraPair.inboundFlightNo;
        lockedCatalogPair = false;
      } else {
        outboundFlightNo = cand.existingRoute.outboundFlightNo;
        inboundFlightNo = cand.existingRoute.inboundFlightNo;
        flightTier =
          cand.existingRoute.flightTier ||
          inferTierFromFlightNumber(cand.existingRoute.outboundFlightNo);
        lockedCatalogPair = true;
      }
    } else {
      flightTier = classifyFlightNumberTier({
        destIcao: cand.destIcao,
        region: cand.occRegion,
        distanceNm: cand.distanceNm,
        eteMinutes: cand.eteMinutes,
        source:
          cand.isFifthFreedomExtension ||
          cand.source === 'FIFTH_FREEDOM' ||
          cand.source === 'OUTSTATION_RETURN'
            ? 'TYPE_B'
            : cand.source,
        demandTag: cand.demandTag,
        isCargo: isCargoMission,
        aircraftType: recommendedAc.type,
        fifthFreedomStop: cand.fifthFreedomStop,
      });
      const safePair = suggestSafeFlightPair(airlinePrefix, cand.occRegion, routes, {
        tier: flightTier,
        isCargo: isCargoMission,
        seedKey: `${effectiveDepartureIcao}-${cand.destIcao}-${cand.source}-${options.seedOffset}`,
        destIcao: cand.destIcao,
        excludeNumbers: batchUsedFlightNos,
      });
      outboundFlightNo = safePair.outboundFlightNo;
      inboundFlightNo = safePair.inboundFlightNo;
    }

    // 2. Mandatory Pre-Dispatch Hard Gate (re-draws automatically if any rule is violated)
    if (
      !passesHardDispatchGate(
        outboundFlightNo,
        inboundFlightNo,
        guardDestIcao,
        cand.occRegion,
        flightTier,
        !lockedCatalogPair,
        Boolean(cand.isOutstationReturn)
      )
    ) {
      if (lockedCatalogPair && !isCargoMission) {
        flightTier = 'TIER2_EXTRA';
      }
      for (let attempt = 1; attempt <= 6; attempt += 1) {
        const retryPair = suggestSafeFlightPair(airlinePrefix, cand.occRegion, routes, {
          tier: flightTier,
          isCargo: isCargoMission,
          seedKey: `${effectiveDepartureIcao}-${cand.destIcao}-gate-${options.seedOffset}-${attempt}`,
          destIcao: guardDestIcao,
          excludeNumbers: batchUsedFlightNos,
        });
        if (cand.isOutstationReturn) {
          outboundFlightNo = retryPair.inboundFlightNo;
          inboundFlightNo = retryPair.outboundFlightNo;
        } else {
          outboundFlightNo = retryPair.outboundFlightNo;
          inboundFlightNo = retryPair.inboundFlightNo;
        }
        if (
          passesHardDispatchGate(
            outboundFlightNo,
            inboundFlightNo,
            guardDestIcao,
            cand.occRegion,
            flightTier,
            true,
            Boolean(cand.isOutstationReturn)
          )
        ) {
          break;
        }
      }
    }

    batchUsedFlightNos.add(normalizeFlightNumber(outboundFlightNo));
    if (!cand.isOutstationReturn) {
      batchUsedFlightNos.add(normalizeFlightNumber(inboundFlightNo));
    }

    const tierMeta = getTierEconomicMeta(flightTier);

    // For outstation departures after arrival/deadhead, add realistic hotel rest buffer before ETD
    const outstationRestBufferMin = isOutstationMode
      ? pilotLocation.status === 'IN_FLIGHT_TO_OUTSTATION' || pilotLocation.lastCrewRole === 'DEADHEAD'
        ? cand.eteMinutes >= 360
          ? 14 * 60
          : 120
        : 0
      : 0;
    const effectiveScheduleBaseIso =
      outstationRestBufferMin > 0
        ? addMinutesUtc(scheduleBaseIso, outstationRestBufferMin)
        : scheduleBaseIso;

    const sched = computeScheduleWithCurfewCheck(
      effectiveScheduleBaseIso,
      cand.destIcao,
      cand.eteMinutes,
      dutyMode,
      cand.opsRestriction,
      customAirports,
      idx * 45
    );

    const corridor = generateCorridorGuidance(
      effectiveDepartureIcao,
      cand.destIcao,
      cand.occRegion,
      customAirports
    );
    const loadsheet = computeLoadsheetForMission(
      recommendedAc.type,
      cand.eteMinutes,
      cand.demandTag,
      `${effectiveDepartureIcao}-${cand.destIcao}-${outboundFlightNo}-${options.seedOffset}`
    );
    const previousLoggedRoute = findLatestLoggedRoute(logs, effectiveDepartureIcao, cand.destIcao);

    proposals.push({
      id: `occ-${cand.key}-${options.seedOffset}-${idx}`,
      source: cand.source,
      originIcao: effectiveDepartureIcao,
      originIata: originMeta.iata,
      destIcao: cand.destIcao,
      destIata: destMeta.iata || cand.destIcao.slice(1),
      cityZh: cand.cityZh,
      cityEn: cand.cityEn,
      occRegion: cand.occRegion,
      catalogRegion: cand.catalogRegion,
      destinationTier: cand.destinationTier,
      destTimezone: cand.destTimezone,
      distanceNm: cand.distanceNm,
      eteMinutes: cand.eteMinutes,
      blockMinutes: cand.eteMinutes + 30,
      outboundFlightNo,
      inboundFlightNo,
      flightTier,
      tierEconLabelZh: tierMeta.econZh,
      tierEconLabelEn: tierMeta.econEn,
      demandTag: cand.demandTag,
      isCargo: isCargoMission,
      isOutstationReturn: cand.isOutstationReturn,
      isFifthFreedomExtension: cand.isFifthFreedomExtension,
      dutyMode,
      outboundCrewRole,
      inboundCrewRole,
      ftlRecommendedDhReason,
      recommendedAircraftReg: recommendedAc.registration,
      recommendedAircraftType: recommendedAc.type,
      recommendedAircraftLiveState: recLiveSnap?.liveState,
      recommendedAircraftTakeover: handoverNote?.isTakeover,
      handoverSummaryZh: handoverNote?.zh,
      handoverSummaryEn: handoverNote?.en,
      reportUtc: sched.reportUtc,
      outboundEtdUtc: sched.outboundEtdUtc,
      outboundEtaUtc: sched.outboundEtaUtc,
      turnaroundMinutes: sched.turnaroundMinutes,
      inboundEtdUtc: sched.inboundEtdUtc,
      inboundEtaUtc: sched.inboundEtaUtc,
      fdpMinutes: sched.fdpMinutes,
      curfewAdjusted: sched.curfewAdjusted,
      opsRestriction: cand.opsRestriction,
      fifthFreedomStop: cand.fifthFreedomStop,
      corridorGuidanceZh: corridor.zh,
      corridorGuidanceEn: corridor.en,
      loadsheet,
      previousLoggedRoute,
      notes: cand.notes,
      existingRouteId: cand.existingRoute?.id,
      isNewRoute: !cand.existingRoute && !cand.isOutstationReturn,
    });
  }

  return {
    ftl,
    pilotLocation,
    effectiveDepartureIcao,
    isOutstationMode,
    proposals,
    livingFleet,
  };
}

/**
 * Converts an OCC Mission Proposal into a standard RoutePair (preserving airport coordinates!)
 * and a standard DispatchTask with embedded loadsheet, fuel policy & corridor guidance.
 */
export function buildDispatchFromOccProposal(
  proposal: OccMissionProposal,
  overrides: {
    dutyMode: OccMissionDutyMode;
    aircraftReg: string;
    fleet: Aircraft[];
    airlineIcao?: string;
    units?: SimbriefUnits;
    customAirports?: Record<string, AirportMeta>;
    loadsheet?: OccLoadsheet;
    selectedReturnOption?: OvernightReturnOption;
  }
): { task: DispatchTask; newRoute?: RoutePair; destAirportMeta?: AirportMeta } {
  const { outboundCrewRole, inboundCrewRole, tripType } = resolveDutyRoles(overrides.dutyMode);
  const ac = overrides.fleet.find(
    (a) => a.registration.toUpperCase() === overrides.aircraftReg.toUpperCase()
  );
  const reg = ac?.registration || overrides.aircraftReg || proposal.recommendedAircraftReg;
  const acType = ac?.type || proposal.recommendedAircraftType;
  const nowIso = new Date().toISOString();
  const units: SimbriefUnits = overrides.units === 'LBS' ? 'LBS' : 'KGS';
  const loadsheet = overrides.loadsheet || proposal.loadsheet;

  const routeId =
    proposal.existingRouteId ||
    `occ-route-${proposal.destIcao.toLowerCase()}-${Date.now()}`;

  const hLow = Math.max(1, Math.floor((proposal.eteMinutes - 15) / 60));
  const mLow = Math.max(0, Math.floor(((proposal.eteMinutes - 15) % 60) / 5) * 5);
  const hHigh = Math.floor((proposal.eteMinutes + 15) / 60);
  const mHigh = Math.floor(((proposal.eteMinutes + 15) % 60) / 5) * 5;
  const estFlightTimeDisplay = `${String(hLow).padStart(2, '0')}h${String(mLow).padStart(2, '0')}–${String(hHigh).padStart(2, '0')}h${String(mHigh).padStart(2, '0')}`;

  const resolvedDest = resolveAirportMeta(proposal.destIcao, overrides.customAirports);

  const newRoute: RoutePair | undefined = proposal.isNewRoute
    ? {
        id: routeId,
        airlineIcao: (overrides.airlineIcao || 'CPA').toUpperCase(),
        region: proposal.catalogRegion,
        city: proposal.cityZh,
        hubIcao: proposal.originIcao,
        hubIata: proposal.originIata,
        destIcao: proposal.destIcao,
        destIata: proposal.destIata,
        destTimezone: proposal.destTimezone,
        outboundFlightNo: proposal.outboundFlightNo,
        inboundFlightNo: proposal.inboundFlightNo,
        distanceNm: proposal.distanceNm,
        distanceDisplay: `~${proposal.distanceNm} NM`,
        estFlightTimeDisplay,
        estMinutes: proposal.eteMinutes,
        notes: proposal.notes,
        opsRestriction: proposal.opsRestriction,
        flightTier: proposal.flightTier,
        destinationTier: proposal.destinationTier,
        isCustom: true,
      }
    : undefined;

  const destAirportMeta: AirportMeta | undefined = proposal.isNewRoute
    ? {
        icao: proposal.destIcao,
        iata: proposal.destIata,
        name: resolvedDest.name,
        city: proposal.cityZh,
        country: resolvedDest.country,
        lat: resolvedDest.lat,
        lon: resolvedDest.lon,
        timezone: proposal.destTimezone,
      }
    : undefined;

  const loadSummary = formatLoadsheetSummary(loadsheet, units, true);
  const remarkLine = [
    `[OCC ${proposal.demandTag}]`,
    loadSummary,
    proposal.corridorGuidanceZh,
    proposal.fifthFreedomStop ? `第五航权经停 ${proposal.fifthFreedomStop}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const outboundPlan = {
    flightNo: proposal.outboundFlightNo,
    depIcao: proposal.originIcao,
    arrIcao: proposal.destIcao,
    aircraftReg: reg,
    aircraftType: acType,
    crewRole: outboundCrewRole,
    airacCycle: DEFAULT_AIRAC_CYCLE,
    routeString: '',
    routeTag: '标准航路' as const,
    etdUtc: proposal.outboundEtdUtc,
    etaUtc: proposal.outboundEtaUtc,
    remarks: remarkLine,
  };

  const chosenRet = overrides.selectedReturnOption;
  const effectiveTurnaroundMin =
    chosenRet?.turnaroundMinutes ?? proposal.turnaroundMinutes;
  const effectiveInboundEtdUtc =
    chosenRet?.inboundEtdUtc ?? proposal.inboundEtdUtc;
  const effectiveInboundEtaUtc =
    chosenRet?.inboundEtaUtc ?? proposal.inboundEtaUtc;
  const effectiveInboundFlightNo =
    chosenRet?.flightNumber || proposal.inboundFlightNo;
  const effectiveInboundSlotId = chosenRet
    ? chosenRet.slotId
    : proposal.scheduledInboundSlotId;

  const isOvernightReturn = tripType === 'ROUND_TRIP' && effectiveTurnaroundMin >= 12 * 60;
  const inboundReg =
    isOvernightReturn && (chosenRet?.recommendedAircraftReg || proposal.recommendedInboundAircraftReg)
      ? chosenRet?.recommendedAircraftReg || proposal.recommendedInboundAircraftReg!
      : reg;
  const inboundAc = overrides.fleet.find(
    (a) => a.registration.toUpperCase() === inboundReg.toUpperCase()
  );
  const inboundAcType =
    inboundAc?.type ||
    chosenRet?.recommendedAircraftType ||
    proposal.recommendedInboundAircraftType ||
    acType;

  const inboundLoadsheet =
    tripType === 'ROUND_TRIP'
      ? {
          ...computeLoadsheetForMission(
            inboundAcType,
            proposal.eteMinutes,
            proposal.demandTag,
            `in-${proposal.destIcao}-${effectiveInboundFlightNo}-${inboundAcType}`
          ),
          corridorHint: proposal.corridorGuidanceZh,
        }
      : undefined;

  const outboundStoredLoadsheet = {
    ...loadsheet,
    corridorHint: proposal.corridorGuidanceZh,
  };

  const inboundPlan =
    tripType === 'ROUND_TRIP'
      ? {
          flightNo: effectiveInboundFlightNo,
          depIcao: proposal.destIcao,
          arrIcao: proposal.originIcao,
          aircraftReg: inboundReg,
          aircraftType: inboundAcType,
          crewRole: inboundCrewRole,
          airacCycle: DEFAULT_AIRAC_CYCLE,
          routeString: '',
          routeTag: '标准航路' as const,
          etdUtc: effectiveInboundEtdUtc,
          etaUtc: effectiveInboundEtaUtc,
          remarks: inboundLoadsheet
            ? `[OCC ${proposal.demandTag}] · ${formatLoadsheetSummary(
                inboundLoadsheet,
                units,
                true
              )} · ${proposal.corridorGuidanceZh}`
            : remarkLine,
        }
      : undefined;

  const task: DispatchTask = {
    id: `dsp-occ-${Date.now()}`,
    routeId,
    city: proposal.cityZh,
    region: proposal.catalogRegion,
    tripType,
    aircraftReg: reg,
    aircraftType: acType,
    outboundCrewRole,
    inboundCrewRole: tripType === 'ROUND_TRIP' ? inboundCrewRole : undefined,
    status: 'SCHEDULED',
    turnaroundMinutes: effectiveTurnaroundMin,
    outbound: outboundPlan,
    inbound: inboundPlan,
    outboundLoadsheet: outboundStoredLoadsheet,
    inboundLoadsheet,
    scheduledSlotId: proposal.scheduledSlotId,
    scheduledInboundSlotId:
      tripType === 'ROUND_TRIP' ? effectiveInboundSlotId : undefined,
    plannedHandoverNote: proposal.prevLegSummary
      ? `接自 ${proposal.prevLegSummary}`
      : proposal.handoverSummaryZh,
    createdAtUtc: nowIso,
    updatedAtUtc: nowIso,
  };

  return { task, newRoute, destAirportMeta };
}

/**
 * Zero-cost AI Bridge: exports structured OCC state, pilot qualifications & filters for pasting into any external AI chat.
 */
export function buildOccContextForAi(
  profile: PilotProfile,
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  ftl: FtlSummary,
  filters: OccFilterOptions,
  pilotLocation?: PilotLocationState,
  livingFleet?: LivingFleetOverview
): string {
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const effectiveDep =
    pilotLocation && pilotLocation.isAtOutstation && !filters.forceHomeBase
      ? pilotLocation.currentOrProjectedIcao
      : homeBase;
  const busyRegs = new Set(
    dispatches
      .filter((d) => d.status !== 'COMPLETED')
      .flatMap((d) => [d.aircraftReg, d.outbound?.aircraftReg, d.inbound?.aircraftReg])
      .filter(Boolean)
      .map((r) => (r as string).toUpperCase())
  );

  const idleCounts: Record<string, number> = {};
  for (const a of fleet) {
    if (
      a.currentLocation.toUpperCase() === homeBase &&
      !busyRegs.has(a.registration.toUpperCase())
    ) {
      idleCounts[a.type] = (idleCounts[a.type] || 0) + 1;
    }
  }

  const dutyLine = ftl.activeDuty
    ? `ACTIVE DUTY: ${ftl.activeDuty.status} ${ftl.activeDuty.flightNo} (${ftl.activeDuty.crewRole}) ${ftl.activeDuty.depIcao}->${ftl.activeDuty.arrIcao} ${
        ftl.activeDuty.progressPct !== undefined ? `${ftl.activeDuty.progressPct}%` : ''
      } | Next available after ${ftl.activeDuty.finalEtaUtc}`
    : `Rest Since Last PIC: ${
        ftl.restMinutes !== null ? formatDurationMinutes(ftl.restMinutes) : 'Full Rest'
      }`;

  const qualLine = `Pilot Qualification: Division=${profile.pilotDivision || 'ALL'}, TypeRatings=${
    profile.typeRatings && profile.typeRatings.length > 0 ? profile.typeRatings.join('/') : 'ALL'
  }, Units=${profile.simbriefUnits || 'KGS'}`;

  const baseForExample = ftl.activeDuty ? ftl.activeDuty.finalEtaUtc : ftl.nowIso;

  const locationLine = pilotLocation
    ? `Pilot Location: ${pilotLocation.currentOrProjectedIcao} (${pilotLocation.status}${
        pilotLocation.availableAfterUtc ? `, available after ${pilotLocation.availableAfterUtc}` : ''
      }) | Dispatch Origin=${effectiveDep}${filters.forceHomeBase ? ' (Forced Home Base)' : ''}`
    : `Pilot Location: ${homeBase} (AT_HOME)`;

  const lines = [
    `[MyEFB OCC Dispatch Context]`,
    `SimNow (UTC): ${ftl.nowIso}`,
    `Airline / Hub: ${profile.airlineName} (${profile.airlineIcao} / ${profile.callsignPrefix}) @ ${homeBase}`,
    locationLine,
    qualLine,
    dutyLine,
    `Last PIC Flight: ${
      ftl.lastPicLog
        ? `${ftl.lastPicLog.flightNo} ${ftl.lastPicLog.depIcao}->${ftl.lastPicLog.arrIcao} (${ftl.lastPicLog.aircraftReg}, ATA ${ftl.lastPicLog.ataUtc})`
        : 'None'
    } | FTL Standard: ${ftl.standard}`,
    `Rolling PIC Hours: 7d ${formatDurationMinutes(ftl.rolling7dMinutes)} | 28d ${formatDurationMinutes(
      ftl.rolling28dMinutes
    )} / 100h (${ftl.monthlyQuotaPct}%)`,
    `Idle Fleet at ${homeBase}: ${
      Object.entries(idleCounts)
        .map(([t, c]) => `${t}×${c}`)
        .join(', ') || 'None'
    }`,
    ...(livingFleet
      ? [
          `Company Fleet Live Readiness: Ready=${livingFleet.counts.IDLE_READY}, AI_Airborne=${livingFleet.counts.AI_IN_FLIGHT}, AI_Turnaround=${livingFleet.counts.AI_TURNAROUND}, UserActive=${livingFleet.counts.USER_ACTIVE}`,
        ]
      : []),
    `Stranded Outstation Aircraft: ${
      ftl.strandedAircraft.length > 0
        ? ftl.strandedAircraft.map((a) => `${a.registration}(${a.type})@${a.currentLocation}`).join(', ')
        : 'None'
    }`,
    `Requested Filters: Duration=${
      filters.durationBucket === 'ALL' ? 'ALL' : `${filters.durationBucket}h`
    } (${filters.timeMetric}), Regions=${
      filters.regions.length > 0 ? filters.regions.join('/') : 'ALL'
    }, DestTier=${filters.destinationTier || 'ALL'}, Source=${filters.source}, DutyMode=${
      filters.dutyMode
    }, IgnoreQualification=${Boolean(filters.ignoreQualification)}`,
    `Rule: Flight numbers MUST follow odd-outbound/even-inbound regional rules and MUST NOT conflict with real-world ${profile.callsignPrefix} mainline flight numbers.`,
    `Reply with JSON for MyEFB import: {"destIcao":"PHNL","city":"檀香山","outboundFlightNo":"CX809","inboundFlightNo":"CX808","aircraftReg":"B-LXS","dutyMode":"PIC_PIC","etdUtc":"${roundUpToNext15MinUtc(
      baseForExample,
      90
    )}","turnaroundMinutes":1440,"demandTag":"旅游旺季加班","notes":"太平洋休闲线"}`,
  ];

  return lines.join('\n');
}

export interface ParsedAiMissionResult {
  proposal?: OccMissionProposal;
  warnings: FlightNumberGuardResult[];
  error?: string;
}

export function parseAiMissionJson(
  rawText: string,
  profile: PilotProfile,
  routes: RoutePair[],
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  logs: FlightLogEntry[],
  customAirports: Record<string, AirportMeta>
): ParsedAiMissionResult {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  if (!cleaned) {
    return { warnings: [], error: '请先粘贴 JSON 任务单内容。' };
  }

  let parsed: Record<string, unknown>;
  try {
    const startIdx = cleaned.indexOf('{');
    const endIdx = cleaned.lastIndexOf('}');
    const jsonSlice = startIdx >= 0 && endIdx > startIdx ? cleaned.slice(startIdx, endIdx + 1) : cleaned;
    parsed = JSON.parse(jsonSlice) as Record<string, unknown>;
  } catch {
    return { warnings: [], error: 'JSON 解析失败，请确认格式为标准对象（含 destIcao、outboundFlightNo 等字段）。' };
  }

  const destIcao = String(parsed.destIcao || parsed.dest || '').trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(destIcao)) {
    return { warnings: [], error: '缺少合法的 4 位目的机场代码 destIcao（如 PHNL、LTFM）。' };
  }

  const homeBase = String(parsed.originIcao || profile.homeBase || 'VHHH').trim().toUpperCase();
  const originMeta = resolveAirportMeta(homeBase, customAirports);
  const destMeta = resolveAirportMeta(destIcao, customAirports);
  const existingRoute = routes.find(
    (r) => r.hubIcao.toUpperCase() === homeBase && r.destIcao.toUpperCase() === destIcao
  );

  const rawDuty = String(parsed.dutyMode || 'PIC_PIC').trim().toUpperCase();
  const dutyMode: OccMissionDutyMode =
    rawDuty === 'DH_PIC' || rawDuty === 'PIC_DH' || rawDuty === 'ONE_WAY_PIC'
      ? (rawDuty as OccMissionDutyMode)
      : 'PIC_PIC';
  const { outboundCrewRole, inboundCrewRole } = resolveDutyRoles(dutyMode);

  const gcNm =
    existingRoute?.distanceNm || calculateGreatCircleNm(homeBase, destIcao, customAirports) || 2500;
  const eteMinutes =
    Number(parsed.eteMinutes) > 30
      ? Math.round(Number(parsed.eteMinutes))
      : existingRoute?.estMinutes || estimateFlightMinutesFromNm(gcNm);

  const fallbackTier = classifyFlightNumberTier({
    destIcao,
    region: existingRoute?.region || '欧洲',
    distanceNm: gcNm,
    eteMinutes,
    source: existingRoute ? 'CATALOG' : 'TYPE_B',
  });

  const fallbackPair = suggestSafeFlightPair(
    profile.callsignPrefix || 'CX',
    existingRoute?.region || '欧洲',
    routes,
    { tier: fallbackTier, seedKey: destIcao, destIcao }
  );

  const outboundFlightNo = String(
    parsed.outboundFlightNo || existingRoute?.outboundFlightNo || fallbackPair.outboundFlightNo
  )
    .trim()
    .toUpperCase();
  const inboundFlightNo = String(
    parsed.inboundFlightNo || existingRoute?.inboundFlightNo || fallbackPair.inboundFlightNo
  )
    .trim()
    .toUpperCase();

  const outWarnings = checkFlightNumberConflicts(outboundFlightNo, routes, existingRoute?.id, destIcao);
  const inWarnings = checkFlightNumberConflicts(inboundFlightNo, routes, existingRoute?.id, destIcao);
  const warnings = [...outWarnings];
  for (const w of inWarnings) {
    if (!warnings.some((x) => x.flightNo === w.flightNo && x.kind === w.kind)) {
      warnings.push(w);
    }
  }

  const requestedReg = String(parsed.aircraftReg || '').trim().toUpperCase();
  const matchedAc =
    fleet.find((a) => a.registration.toUpperCase() === requestedReg) ||
    pickRecommendedAircraft(fleet, dispatches, profile, eteMinutes, '日常客运刚需', false, new Set(), true);

  const nowIso = getActiveClockIso(profile);
  const etdRaw =
    typeof parsed.etdUtc === 'string' && !Number.isNaN(new Date(parsed.etdUtc).getTime())
      ? new Date(parsed.etdUtc).toISOString()
      : roundUpToNext15MinUtc(nowIso, 90);
  const outboundEtaUtc = addMinutesUtc(etdRaw, eteMinutes);
  const turnaroundMinutes =
    Number(parsed.turnaroundMinutes) >= 45
      ? Math.round(Number(parsed.turnaroundMinutes))
      : eteMinutes >= 360
      ? 1440
      : 105;
  const inboundEtdUtc = addMinutesUtc(outboundEtaUtc, turnaroundMinutes);
  const inboundEtaUtc = addMinutesUtc(inboundEtdUtc, eteMinutes);

  const cityZh = String(parsed.city || existingRoute?.city || destMeta.city || destIcao).trim();
  const catalogRegion: Region = existingRoute?.region || '自定义';
  const occRegion = mapCatalogRegionToOccRegion(catalogRegion, destIcao);
  const demandTag = (String(parsed.demandTag || '商旅会议加密') as DemandTag);
  const acType = matchedAc?.type || String(parsed.aircraftType || 'A35K');
  const corridor = generateCorridorGuidance(homeBase, destIcao, occRegion, customAirports);
  const loadsheet = computeLoadsheetForMission(acType, eteMinutes, demandTag, `ai-${destIcao}-${outboundFlightNo}`);
  const previousLoggedRoute = findLatestLoggedRoute(logs, homeBase, destIcao);

  const aiFlightTier =
    existingRoute?.flightTier ||
    (isFreighterType(acType) ? 'TIER4_CARGO' : inferTierFromFlightNumber(outboundFlightNo));
  const aiTierMeta = getTierEconomicMeta(aiFlightTier);

  const proposal: OccMissionProposal = {
    id: `occ-ai-${destIcao}-${Date.now()}`,
    source: existingRoute ? 'CATALOG' : 'TYPE_B',
    originIcao: homeBase,
    originIata: originMeta.iata,
    destIcao,
    destIata: destMeta.iata || destIcao.slice(1),
    cityZh,
    cityEn: destMeta.city || cityZh,
    occRegion,
    catalogRegion,
    destinationTier: getDestinationTier(destIcao, existingRoute?.destinationTier),
    destTimezone: destMeta.timezone || 'UTC',
    distanceNm: gcNm,
    eteMinutes,
    blockMinutes: eteMinutes + 30,
    outboundFlightNo,
    inboundFlightNo,
    flightTier: aiFlightTier,
    tierEconLabelZh: aiTierMeta.econZh,
    tierEconLabelEn: aiTierMeta.econEn,
    demandTag,
    isCargo: isFreighterType(acType),
    dutyMode,
    outboundCrewRole,
    inboundCrewRole,
    recommendedAircraftReg: matchedAc?.registration || requestedReg || 'B-LXS',
    recommendedAircraftType: acType,
    reportUtc: addMinutesUtc(etdRaw, -75),
    outboundEtdUtc: etdRaw,
    outboundEtaUtc,
    turnaroundMinutes,
    inboundEtdUtc,
    inboundEtaUtc,
    fdpMinutes: eteMinutes >= 360 ? 75 + eteMinutes + 30 : 75 + (eteMinutes + 30) * 2 + turnaroundMinutes,
    curfewAdjusted: false,
    opsRestriction: typeof parsed.opsRestriction === 'string' ? parsed.opsRestriction : existingRoute?.opsRestriction,
    corridorGuidanceZh: corridor.zh,
    corridorGuidanceEn: corridor.en,
    loadsheet,
    previousLoggedRoute,
    notes: String(parsed.notes || 'AI 协同排班导入任务').trim(),
    existingRouteId: existingRoute?.id,
    isNewRoute: !existingRoute,
  };

  return { proposal, warnings };
}

// ============================================================================
// P18.2 Timetable Bidding Engine (OCC 班表接班) & Unified Slot Claim Builder
// ============================================================================

export function generateTimetableBiddingMissions(
  profile: PilotProfile,
  routes: RoutePair[],
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  logs: FlightLogEntry[],
  customAirports: Record<string, AirportMeta>,
  options: OccFilterOptions,
  count = 6
): {
  ftl: FtlSummary;
  pilotLocation: PilotLocationState;
  effectiveDepartureIcao: string;
  isOutstationMode: boolean;
  proposals: OccMissionProposal[];
  livingFleet: LivingFleetOverview;
  totalMatchingSlots: number;
} {
  const ftl = computeFtlSummary(logs, fleet, dispatches, profile, options.standard, routes);
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const simNowMs = getActiveClockDate(profile).getTime();
  const livingFleet = computeLivingFleetSnapshot(
    fleet,
    dispatches,
    logs,
    routes,
    profile,
    simNowMs,
    customAirports
  );
  const timetable = livingFleet.timetable;
  const pilotLocation = getPilotLocationState(dispatches, logs, homeBase, simNowMs);
  const isOutstationMode = pilotLocation.isAtOutstation && !options.forceHomeBase;
  const effectiveDepartureIcao = isOutstationMode
    ? pilotLocation.currentOrProjectedIcao
    : homeBase;

  const ignoreQual = Boolean(options.ignoreQualification);
  const division: PilotDivision = ignoreQual ? 'ALL' : profile.pilotDivision || 'ALL';
  const ratings = ignoreQual
    ? []
    : (profile.typeRatings || []).map((r) => r.trim().toUpperCase()).filter(Boolean);
  const categoryFilter: OccBiddingCategoryFilter = options.category || 'ALL';
  const bucketDef =
    OCC_DURATION_BUCKETS.find((b) => b.id === options.durationBucket) || OCC_DURATION_BUCKETS[0];

  // Strict Fixed Timetable Cutoff: once ETD - 45m < simNow, AI flies that departure on time (never re-pushed to pilot!)
  const earliestWindowMs = simNowMs + 45 * 60_000;
  const latestWindowMs = simNowMs + 36 * 3600_000;

  // P19 Multi-Leg / Fifth-Freedom Dedicated Bidding Pool
  if (options.multiLegOnly) {
    const chainWindowEndMs = simNowMs + 72 * 3600_000;
    const eligibleChains = timetable.chains.filter((ch) => {
      if (ch.status !== 'AI_SCHEDULED') return false;
      if (ch.homeBaseIcao.toUpperCase() !== effectiveDepartureIcao) return false;
      if (ch.firstEtdMs < earliestWindowMs || ch.firstEtdMs > chainWindowEndMs) return false;
      if (division === 'PAX' && ch.isCargo) return false;
      if (division === 'CARGO' && !ch.isCargo) return false;
      if (categoryFilter === 'PAX' && ch.isCargo) return false;
      if (categoryFilter === 'CARGO' && !ch.isCargo) return false;
      if (ratings.length > 0 && !ratings.includes(ch.aircraftType.toUpperCase())) return false;
      const occReg = mapCatalogRegionToOccRegion(ch.region, ch.farIcao);
      if (options.regions.length > 0 && !options.regions.includes(occReg)) return false;
      return true;
    });

    const focusUpper = options.focusDestIcao?.trim().toUpperCase();
    const sortedChains = focusUpper
      ? [...eligibleChains].sort((a, b) => {
          const aMatch =
            a.farIcao.toUpperCase() === focusUpper || a.viaIcao.toUpperCase() === focusUpper
              ? 0
              : 1;
          const bMatch =
            b.farIcao.toUpperCase() === focusUpper || b.viaIcao.toUpperCase() === focusUpper
              ? 0
              : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
          return a.firstEtdMs - b.firstEtdMs;
        })
      : eligibleChains;

    const startOffset =
      !focusUpper && sortedChains.length > 0 ? (options.seedOffset * 2) % sortedChains.length : 0;
    const pickedChains: ScheduledChainInstance[] = [];
    const seenKeys = new Set<string>();
    for (let i = 0; i < sortedChains.length && pickedChains.length < count; i += 1) {
      const ch = sortedChains[(startOffset + i) % sortedChains.length];
      if (seenKeys.has(ch.chainKey)) continue;
      seenKeys.add(ch.chainKey);
      pickedChains.push(ch);
    }
    for (let i = 0; i < sortedChains.length && pickedChains.length < count; i += 1) {
      const ch = sortedChains[(startOffset + i) % sortedChains.length];
      if (pickedChains.some((x) => x.chainId === ch.chainId)) continue;
      pickedChains.push(ch);
    }

    const mlProposals: OccMissionProposal[] = [];
    for (const ch of pickedChains) {
      const s0 = timetable.slotsById[ch.legSlotIds[0]];
      const s1 = timetable.slotsById[ch.legSlotIds[1]];
      const s2 = timetable.slotsById[ch.legSlotIds[2]];
      const s3 = timetable.slotsById[ch.legSlotIds[3]];
      if (!s0 || !s1) continue;

      const demandTag: DemandTag = ch.isCargo ? '货运刚需' : '新航点/第五航权开拓';
      const flightTier: FlightNumberTier = ch.isCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP';
      const tierMeta = getTierEconomicMeta(flightTier);
      const originMeta = resolveAirportMeta(ch.homeBaseIcao, customAirports);
      const farMeta = resolveAirportMeta(ch.farIcao, customAirports);

      // Far-end overnight crew rest (>= 22h for > 6h long-haul) + fresh compatible return tail swap
      const farOvernight = resolveOvernightReturnAlignment({
        timetable,
        outstationIcao: ch.farIcao,
        homeBaseIcao: ch.viaIcao,
        outboundEtaUtc: s1.etaUtc,
        outboundAircraftReg: s0.aircraftReg,
        outboundAircraftType: s0.aircraftType,
        eteMinutes: Math.max(s0.durationMin, s1.durationMin),
        fleet,
      });

      const retTailReg = farOvernight.recommendedAircraftReg;
      const retTailType = farOvernight.recommendedAircraftType;
      const leg2EtdUtc = farOvernight.inboundEtdUtc;
      const leg2Dur = s2?.durationMin || s1.durationMin;
      const leg2EtaUtc = addMinutesUtc(leg2EtdUtc, leg2Dur);
      const leg3EtdUtc = addMinutesUtc(leg2EtaUtc, ch.midTurnMin);
      const leg3Dur = s3?.durationMin || s0.durationMin;
      const leg3EtaUtc = addMinutesUtc(leg3EtdUtc, leg3Dur);

      const load0 = computeLoadsheetForMission(
        s0.aircraftType,
        s0.durationMin,
        demandTag,
        `ml-0-${s0.slotId}`
      );
      const load1 = computeLoadsheetForMission(
        s1.aircraftType,
        s1.durationMin,
        demandTag,
        `ml-1-${s1.slotId}`
      );
      const load2 = computeLoadsheetForMission(
        retTailType,
        leg2Dur,
        demandTag,
        `ml-2-${ch.chainId}`
      );
      const load3 = computeLoadsheetForMission(
        retTailType,
        leg3Dur,
        demandTag,
        `ml-3-${ch.chainId}`
      );

      const chainLegs: OccChainLegPreview[] = [
        {
          legIndex: 0,
          flightNumber: s0.flightNumber,
          originIcao: s0.originIcao,
          originCity: s0.originCity,
          destIcao: s0.destIcao,
          destCity: s0.destCity,
          aircraftReg: s0.aircraftReg,
          aircraftType: s0.aircraftType,
          scheduledEtdUtc: s0.etdUtc,
          scheduledEtaUtc: s0.etaUtc,
          durationMin: s0.durationMin,
          turnaroundMinAfter: ch.midTurnMin,
          isOvernightSwap: false,
          scheduledSlotId: s0.slotId,
          isFifthFreedom: ch.isFifthFreedom,
          corridorLabelZh: s0.corridorLabelZh,
          corridorLabelEn: s0.corridorLabelEn,
          loadsheet: load0,
        },
        {
          legIndex: 1,
          flightNumber: s1.flightNumber,
          originIcao: s1.originIcao,
          originCity: s1.originCity,
          destIcao: s1.destIcao,
          destCity: s1.destCity,
          aircraftReg: s0.aircraftReg,
          aircraftType: s0.aircraftType,
          scheduledEtdUtc: s1.etdUtc,
          scheduledEtaUtc: s1.etaUtc,
          durationMin: s1.durationMin,
          turnaroundMinAfter: farOvernight.turnaroundMinutes,
          isOvernightSwap: true,
          scheduledSlotId: s1.slotId,
          isFifthFreedom: ch.isFifthFreedom,
          corridorLabelZh: s1.corridorLabelZh,
          corridorLabelEn: s1.corridorLabelEn,
          loadsheet: load1,
        },
        {
          legIndex: 2,
          flightNumber: s2?.flightNumber || ch.inboundFlightNos[0],
          originIcao: ch.farIcao,
          originCity: ch.farCity,
          destIcao: ch.viaIcao,
          destCity: ch.viaCity,
          aircraftReg: retTailReg,
          aircraftType: retTailType,
          scheduledEtdUtc: leg2EtdUtc,
          scheduledEtaUtc: leg2EtaUtc,
          durationMin: leg2Dur,
          turnaroundMinAfter: ch.midTurnMin,
          isOvernightSwap: false,
          scheduledSlotId: farOvernight.inboundSlot?.slotId || s2?.slotId || ch.legSlotIds[2],
          isFifthFreedom: ch.isFifthFreedom,
          corridorLabelZh: s2?.corridorLabelZh || s1.corridorLabelZh,
          corridorLabelEn: s2?.corridorLabelEn || s1.corridorLabelEn,
          loadsheet: load2,
        },
        {
          legIndex: 3,
          flightNumber: s3?.flightNumber || ch.inboundFlightNos[1],
          originIcao: ch.viaIcao,
          originCity: ch.viaCity,
          destIcao: ch.homeBaseIcao,
          destCity: originMeta.city || ch.homeBaseIcao,
          aircraftReg: retTailReg,
          aircraftType: retTailType,
          scheduledEtdUtc: leg3EtdUtc,
          scheduledEtaUtc: leg3EtaUtc,
          durationMin: leg3Dur,
          isOvernightSwap: false,
          scheduledSlotId: s3?.slotId || ch.legSlotIds[3],
          isFifthFreedom: ch.isFifthFreedom,
          corridorLabelZh: s3?.corridorLabelZh || s0.corridorLabelZh,
          corridorLabelEn: s3?.corridorLabelEn || s0.corridorLabelEn,
          loadsheet: load3,
        },
      ];

      const hoursUntilEtd = Math.max(
        0,
        Math.round(((s0.etdMs - simNowMs) / 3600_000) * 10) / 10
      );
      const hrsInt = Math.max(1, Math.round(hoursUntilEtd));
      const snap = livingFleet.byRegistration[s0.aircraftReg.toUpperCase()];
      const readinessKind: TimetableReadinessKind =
        snap?.liveState === 'IDLE_READY' && hoursUntilEtd <= 6
          ? 'READY_NOW'
          : hoursUntilEtd <= 18
          ? 'AI_INBOUND_HANDOVER'
          : 'FUTURE_SCHEDULED';

      mlProposals.push({
        id: `ml-${ch.chainId}`,
        source: 'FIFTH_FREEDOM',
        originIcao: ch.homeBaseIcao,
        originIata: originMeta.iata || ch.homeBaseIcao.slice(1),
        destIcao: ch.farIcao,
        destIata: farMeta.iata || ch.farIcao.slice(1),
        cityZh: ch.farCity,
        cityEn: farMeta.city || ch.farCity,
        occRegion: mapCatalogRegionToOccRegion(ch.region, ch.farIcao),
        catalogRegion: ch.region,
        destinationTier: getDestinationTier(ch.farIcao),
        destTimezone: farMeta.timezone || 'UTC',
        distanceNm: s0.distanceNm + s1.distanceNm,
        eteMinutes: s0.durationMin + s1.durationMin,
        blockMinutes: s0.durationMin + s1.durationMin + ch.midTurnMin,
        outboundFlightNo: s0.flightNumber,
        inboundFlightNo: chainLegs[3].flightNumber,
        flightTier,
        tierEconLabelZh: tierMeta.econZh,
        tierEconLabelEn: tierMeta.econEn,
        demandTag,
        isCargo: ch.isCargo,
        isFifthFreedomExtension: true,
        dutyMode: 'PIC_PIC',
        outboundCrewRole: 'PIC',
        inboundCrewRole: 'PIC',
        recommendedAircraftReg: s0.aircraftReg,
        recommendedAircraftType: s0.aircraftType,
        recommendedInboundAircraftReg: retTailReg,
        recommendedInboundAircraftType: retTailType,
        recommendedAircraftLiveState: snap?.liveState,
        scheduledSlotId: s0.slotId,
        scheduledInboundSlotId: chainLegs[2].scheduledSlotId,
        readinessKind,
        readinessLabelZh:
          readinessKind === 'READY_NOW'
            ? '即时可飞'
            : readinessKind === 'AI_INBOUND_HANDOVER'
            ? 'AI 抵港接班'
            : `${hrsInt}h 后起飞`,
        readinessLabelEn:
          readinessKind === 'READY_NOW'
            ? 'Ready Now'
            : readinessKind === 'AI_INBOUND_HANDOVER'
            ? 'AI Inbound Handover'
            : `ETD +${hrsInt}h`,
        prevLegSummary: s0.prevLegSummary,
        hoursUntilEtd,
        reportUtc: addMinutesUtc(s0.etdUtc, -75),
        outboundEtdUtc: s0.etdUtc,
        outboundEtaUtc: s1.etaUtc,
        turnaroundMinutes: farOvernight.turnaroundMinutes,
        inboundEtdUtc: leg2EtdUtc,
        inboundEtaUtc: leg3EtaUtc,
        fdpMinutes: 75 + s0.durationMin + ch.midTurnMin + s1.durationMin,
        curfewAdjusted: false,
        fifthFreedomStop: ch.viaIcao,
        corridorGuidanceZh: ch.corridorLabelZh || `经停 ${ch.viaIcao} 联程`,
        corridorGuidanceEn: ch.corridorLabelEn || `Via ${ch.viaIcao} Multi-Leg`,
        loadsheet: load0,
        notes: `4段联程经停 ${ch.viaIcao} (${ch.viaCity})`,
        isNewRoute: false,
        isMultiLeg: true,
        chainId: ch.chainId,
        viaIcao: ch.viaIcao,
        viaCity: ch.viaCity,
        corridorLabelZh: ch.corridorLabelZh,
        corridorLabelEn: ch.corridorLabelEn,
        chainLegs,
      });
    }

    return {
      ftl,
      pilotLocation,
      effectiveDepartureIcao,
      isOutstationMode,
      proposals: mlProposals,
      livingFleet,
      totalMatchingSlots: eligibleChains.length,
    };
  }

  // Candidate unclaimed timetable slots departing effectiveDepartureIcao within next 36h
  const matchingSlots = timetable.slots.filter((slot) => {
    if (slot.status !== 'AI_SCHEDULED') return false;
    // Exclude multi-leg continuation legs from default single-leg bidding (unless outstation return)
    if (slot.chainId && slot.chainLegIndex && slot.chainLegIndex > 0 && !isOutstationMode) {
      return false;
    }
    if (slot.originIcao.toUpperCase() !== effectiveDepartureIcao) return false;
    if (slot.etdMs < earliestWindowMs || slot.etdMs > latestWindowMs) return false;

    // Pilot Division & Category Filters
    if (division === 'PAX' && slot.isCargo) return false;
    if (division === 'CARGO' && !slot.isCargo) return false;
    if (categoryFilter === 'PAX' && slot.isCargo) return false;
    if (categoryFilter === 'CARGO' && !slot.isCargo) return false;

    // Type Rating Filter
    if (ratings.length > 0 && !ratings.includes(slot.aircraftType.toUpperCase())) return false;

    // Duration Bucket Filter
    if (options.durationBucket !== 'ALL') {
      const metricVal = options.timeMetric === 'BLOCK' ? slot.durationMin + 30 : slot.durationMin;
      if (metricVal < bucketDef.minMinutes || metricVal > bucketDef.maxMinutes) return false;
    }

    // Region Filter
    const occReg = mapCatalogRegionToOccRegion(slot.region, slot.destIcao);
    if (options.regions.length > 0 && !options.regions.includes(occReg)) return false;

    return true;
  });

  // Classify each slot by true operational handover readiness
  interface ClassifiedSlot {
    slot: ScheduledFlightSlot;
    readinessKind: TimetableReadinessKind;
    readinessLabelZh: string;
    readinessLabelEn: string;
    hoursUntilEtd: number;
  }

  const classified: ClassifiedSlot[] = matchingSlots.map((slot) => {
    const snap = livingFleet.byRegistration[slot.aircraftReg.toUpperCase()];
    const hoursUntilEtd = Math.max(0, Math.round(((slot.etdMs - simNowMs) / 3600_000) * 10) / 10);
    const hrsInt = Math.max(1, Math.round(hoursUntilEtd));
    const isTailReadyAtOrigin =
      snap?.liveState === 'IDLE_READY' &&
      snap.currentAirportIcao.toUpperCase() === effectiveDepartureIcao;
    const isTailInboundToOrigin =
      Boolean(slot.prevLegSummary) ||
      (snap?.liveState === 'AI_IN_FLIGHT' &&
        snap.activeAiFlight?.destIcao.toUpperCase() === effectiveDepartureIcao) ||
      (snap?.liveState === 'AI_TURNAROUND' &&
        snap.currentAirportIcao.toUpperCase() === effectiveDepartureIcao);

    let readinessKind: TimetableReadinessKind;
    let readinessLabelZh: string;
    let readinessLabelEn: string;

    if (isTailReadyAtOrigin && hoursUntilEtd <= 6) {
      readinessKind = 'READY_NOW';
      readinessLabelZh = '即时可飞';
      readinessLabelEn = 'Ready Now';
    } else if (isTailInboundToOrigin && hoursUntilEtd <= 18) {
      readinessKind = 'AI_INBOUND_HANDOVER';
      readinessLabelZh = 'AI 抵港接班';
      readinessLabelEn = 'AI Inbound Handover';
    } else {
      readinessKind = 'FUTURE_SCHEDULED';
      readinessLabelZh = `${hrsInt}h 后起飞`;
      readinessLabelEn = `ETD +${hrsInt}h`;
    }

    return { slot, readinessKind, readinessLabelZh, readinessLabelEn, hoursUntilEtd };
  });

  // Balance across the 3 readiness buckets & support smooth reroll pagination via seedOffset
  const readyBucket = classified.filter((c) => c.readinessKind === 'READY_NOW');
  const handoverBucket = classified.filter((c) => c.readinessKind === 'AI_INBOUND_HANDOVER');
  const futureBucket = classified.filter((c) => c.readinessKind === 'FUTURE_SCHEDULED');

  const selected: ClassifiedSlot[] = [];
  const usedIds = new Set<string>();
  const usedDestsInBatch = new Set<string>();

  const pullFrom = (list: ClassifiedSlot[], maxTake: number, rotateOffset: number) => {
    if (list.length === 0 || maxTake <= 0) return;
    let taken = 0;
    const start = (rotateOffset * 2) % list.length;
    // Pass 1: prefer distinct destinations in the same batch
    for (let i = 0; i < list.length && taken < maxTake && selected.length < count; i += 1) {
      const item = list[(start + i) % list.length];
      if (usedIds.has(item.slot.slotId) || usedDestsInBatch.has(item.slot.destIcao)) continue;
      selected.push(item);
      usedIds.add(item.slot.slotId);
      usedDestsInBatch.add(item.slot.destIcao);
      taken += 1;
    }
    // Pass 2: allow same destination at different wave if needed
    for (let i = 0; i < list.length && taken < maxTake && selected.length < count; i += 1) {
      const item = list[(start + i) % list.length];
      if (usedIds.has(item.slot.slotId)) continue;
      selected.push(item);
      usedIds.add(item.slot.slotId);
      taken += 1;
    }
  };

  // Aim for balanced mix: up to 2 READY_NOW + 2 AI_INBOUND_HANDOVER + 2 FUTURE_SCHEDULED, then fill remaining
  pullFrom(readyBucket, 2, options.seedOffset);
  pullFrom(handoverBucket, 2, options.seedOffset);
  pullFrom(futureBucket, 2, options.seedOffset);
  if (selected.length < count) {
    pullFrom(classified, count - selected.length, options.seedOffset);
  }

  selected.sort((a, b) => a.slot.etdMs - b.slot.etdMs);

  const proposals: OccMissionProposal[] = selected.map((item) => {
    const { slot, readinessKind, readinessLabelZh, readinessLabelEn, hoursUntilEtd } = item;
    const originMeta = resolveAirportMeta(slot.originIcao, customAirports);
    const destMeta = resolveAirportMeta(slot.destIcao, customAirports);
    const pairedSlot = slot.pairedSlotId ? timetable.slotsById[slot.pairedSlotId] : undefined;
    const isOutstationReturnLeg = isOutstationMode && slot.destIcao.toUpperCase() === homeBase;
    const hasPairedReturn = Boolean(pairedSlot && slot.legDirection === 'OUTBOUND');

    const defaultDutyMode: OccMissionDutyMode =
      options.dutyMode !== 'SMART'
        ? options.dutyMode
        : isOutstationReturnLeg || !hasPairedReturn
        ? 'ONE_WAY_PIC'
        : 'PIC_PIC';
    const { outboundCrewRole, inboundCrewRole } = resolveDutyRoles(defaultDutyMode);

    const occRegion = mapCatalogRegionToOccRegion(slot.region, slot.destIcao);
    const demandTag: DemandTag = slot.isCargo ? '货运刚需' : '日常客运刚需';
    const flightTier = slot.flightTier || (slot.isCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP');
    const tierMeta = getTierEconomicMeta(flightTier);
    const loadsheet = computeLoadsheetForMission(
      slot.aircraftType,
      slot.durationMin,
      demandTag,
      `tt-${slot.slotId}`
    );
    const corridor = generateCorridorGuidance(slot.originIcao, slot.destIcao, occRegion, customAirports);
    const previousLoggedRoute = findLatestLoggedRoute(logs, slot.originIcao, slot.destIcao);

    const isLongHaulOvernight = hasPairedReturn && slot.durationMin > 270;
    const overnightAlignment = isLongHaulOvernight
      ? resolveOvernightReturnAlignment({
          timetable,
          outstationIcao: slot.destIcao,
          homeBaseIcao: slot.originIcao,
          outboundEtaUtc: slot.etaUtc,
          outboundAircraftReg: slot.aircraftReg,
          outboundAircraftType: slot.aircraftType,
          eteMinutes: slot.durationMin,
          fleet,
        })
      : null;

    const turnaroundMinutes = overnightAlignment
      ? overnightAlignment.turnaroundMinutes
      : pairedSlot && pairedSlot.etdMs > slot.etaMs
      ? Math.max(60, Math.round((pairedSlot.etdMs - slot.etaMs) / 60_000))
      : slot.turnaroundMinAfter || (slot.durationMin <= 270 ? 105 : 180);
    const inboundEtdUtc = overnightAlignment
      ? overnightAlignment.inboundEtdUtc
      : pairedSlot?.etdUtc || addMinutesUtc(slot.etaUtc, turnaroundMinutes);
    const inboundEtaUtc = overnightAlignment
      ? overnightAlignment.inboundEtaUtc
      : pairedSlot?.etaUtc || addMinutesUtc(inboundEtdUtc, slot.durationMin);
    const scheduledInboundSlotId = overnightAlignment
      ? overnightAlignment.inboundSlot?.slotId
      : hasPairedReturn
      ? pairedSlot?.slotId
      : undefined;
    const recommendedInboundAircraftReg = overnightAlignment
      ? overnightAlignment.recommendedAircraftReg
      : slot.aircraftReg;
    const recommendedInboundAircraftType = overnightAlignment
      ? overnightAlignment.recommendedAircraftType
      : slot.aircraftType;
    const reportUtc = addMinutesUtc(slot.etdUtc, -75);
    const blockMinutes = slot.durationMin + 30;
    const fdpMinutes =
      slot.durationMin > 270 || !hasPairedReturn
        ? 75 + blockMinutes
        : 75 + blockMinutes * 2 + turnaroundMinutes;

    const snap = livingFleet.byRegistration[slot.aircraftReg.toUpperCase()];
    const handoverSummaryZh = slot.prevLegSummary
      ? `前序 ${slot.prevLegSummary} → 交接 ${slot.aircraftReg}`
      : readinessKind === 'READY_NOW'
      ? `驻场 ${slot.originIcao} 待命 · 即时交机`
      : `计划班次 · ${Math.max(1, Math.round(hoursUntilEtd))}h 后起飞`;
    const handoverSummaryEn = slot.prevLegSummary
      ? `Prev ${slot.prevLegSummary} → Handover ${slot.aircraftReg}`
      : readinessKind === 'READY_NOW'
      ? `Ready at ${slot.originIcao} · Immediate dispatch`
      : `Scheduled slot · ETD in ${Math.max(1, Math.round(hoursUntilEtd))}h`;

    return {
      id: `tt-bid-${slot.slotId}`,
      source: isOutstationReturnLeg ? 'OUTSTATION_RETURN' : 'CATALOG',
      originIcao: slot.originIcao,
      originIata: originMeta.iata || slot.originIcao.slice(1),
      destIcao: slot.destIcao,
      destIata: destMeta.iata || slot.destIcao.slice(1),
      cityZh: slot.destCity || destMeta.city || slot.destIcao,
      cityEn: destMeta.city || slot.destCity || slot.destIcao,
      occRegion,
      catalogRegion: slot.region,
      destinationTier: getDestinationTier(slot.destIcao),
      destTimezone: destMeta.timezone || 'UTC',
      distanceNm: slot.distanceNm,
      eteMinutes: slot.durationMin,
      blockMinutes,
      outboundFlightNo: slot.flightNumber,
      inboundFlightNo: pairedSlot?.flightNumber || slot.pairedFlightNumber,
      flightTier,
      tierEconLabelZh: tierMeta.econZh,
      tierEconLabelEn: tierMeta.econEn,
      demandTag,
      isCargo: slot.isCargo,
      isOutstationReturn: isOutstationReturnLeg,
      dutyMode: defaultDutyMode,
      outboundCrewRole,
      inboundCrewRole,
      recommendedAircraftReg: slot.aircraftReg,
      recommendedAircraftType: slot.aircraftType,
      recommendedInboundAircraftReg,
      recommendedInboundAircraftType,
      overnightReturnOptions: overnightAlignment?.alternativeReturns,
      recommendedAircraftLiveState: snap?.liveState,
      recommendedAircraftTakeover: false,
      handoverSummaryZh,
      handoverSummaryEn,
      scheduledSlotId: slot.slotId,
      scheduledInboundSlotId,
      readinessKind,
      readinessLabelZh,
      readinessLabelEn,
      prevLegSummary: slot.prevLegSummary,
      hoursUntilEtd,
      reportUtc,
      outboundEtdUtc: slot.etdUtc,
      outboundEtaUtc: slot.etaUtc,
      turnaroundMinutes,
      inboundEtdUtc,
      inboundEtaUtc,
      fdpMinutes,
      curfewAdjusted: false,
      opsRestriction: slot.opsRestriction,
      corridorGuidanceZh: corridor.zh,
      corridorGuidanceEn: corridor.en,
      loadsheet,
      previousLoggedRoute,
      notes: slot.prevLegSummary ? `接班 ${slot.prevLegSummary}` : '公司托管班表接班',
      existingRouteId: slot.routeId,
      isNewRoute: !slot.inRouteBook && !slot.isCargo,
    };
  });

  return {
    ftl,
    pilotLocation,
    effectiveDepartureIcao,
    isOutstationMode,
    proposals,
    livingFleet,
    totalMatchingSlots: matchingSlots.length,
  };
}

/**
 * Single-Source-of-Truth slot claim builder used by FIDS Board & Aircraft Detail Dossier.
 * Creates a clean SCHEDULED DispatchTask locked via scheduledSlotId without overwriting any active task.
 */
export function buildDispatchFromScheduledSlot(
  slot: ScheduledFlightSlot,
  timetable: AirlineTimetableSnapshot,
  options: {
    profile: PilotProfile;
    fleet: Aircraft[];
    customAirports: Record<string, AirportMeta>;
    roundTripIfAvailable?: boolean;
    saveRoute?: boolean;
  }
): {
  task: DispatchTask;
  newRoute?: RoutePair;
  destAirportMeta?: AirportMeta;
} {
  const pairedSlot = slot.pairedSlotId ? timetable.slotsById[slot.pairedSlotId] : undefined;
  const useRoundTrip = Boolean(
    options.roundTripIfAvailable &&
      slot.legDirection === 'OUTBOUND' &&
      pairedSlot &&
      pairedSlot.status === 'AI_SCHEDULED'
  );
  const units: SimbriefUnits = options.profile.simbriefUnits === 'LBS' ? 'LBS' : 'KGS';
  const demandTag: DemandTag = slot.isCargo ? '货运刚需' : '日常客运刚需';
  const loadsheet = computeLoadsheetForMission(
    slot.aircraftType,
    slot.durationMin,
    demandTag,
    `tt-claim-${slot.slotId}`
  );
  const occRegion = mapCatalogRegionToOccRegion(slot.region, slot.destIcao);
  const corridor = generateCorridorGuidance(
    slot.originIcao,
    slot.destIcao,
    occRegion,
    options.customAirports
  );
  const originMeta = resolveAirportMeta(slot.originIcao, options.customAirports);
  const destMeta = resolveAirportMeta(slot.destIcao, options.customAirports);
  const isLongHaulOvernight = useRoundTrip && slot.durationMin > 270;
  const overnightAlignment = isLongHaulOvernight
    ? resolveOvernightReturnAlignment({
        timetable,
        outstationIcao: slot.destIcao,
        homeBaseIcao: slot.originIcao,
        outboundEtaUtc: slot.etaUtc,
        outboundAircraftReg: slot.aircraftReg,
        outboundAircraftType: slot.aircraftType,
        eteMinutes: slot.durationMin,
        fleet: options.fleet,
      })
    : null;
  const turnaroundMinutes = overnightAlignment
    ? overnightAlignment.turnaroundMinutes
    : pairedSlot && pairedSlot.etdMs > slot.etaMs
    ? Math.max(60, Math.round((pairedSlot.etdMs - slot.etaMs) / 60_000))
    : slot.turnaroundMinAfter || (slot.durationMin <= 270 ? 105 : 180);
  const inboundEtdUtc = overnightAlignment
    ? overnightAlignment.inboundEtdUtc
    : pairedSlot?.etdUtc || addMinutesUtc(slot.etaUtc, turnaroundMinutes);
  const inboundEtaUtc = overnightAlignment
    ? overnightAlignment.inboundEtaUtc
    : pairedSlot?.etaUtc || addMinutesUtc(inboundEtdUtc, slot.durationMin);
  const flightTier = slot.flightTier || (slot.isCargo ? 'TIER4_CARGO' : 'TIER1_FLAGSHIP');
  const tierMeta = getTierEconomicMeta(flightTier);

  const syntheticProposal: OccMissionProposal = {
    id: `claim-${slot.slotId}`,
    source: 'CATALOG',
    originIcao: slot.originIcao,
    originIata: originMeta.iata || slot.originIcao.slice(1),
    destIcao: slot.destIcao,
    destIata: destMeta.iata || slot.destIcao.slice(1),
    cityZh: slot.destCity || destMeta.city || slot.destIcao,
    cityEn: destMeta.city || slot.destCity || slot.destIcao,
    occRegion,
    catalogRegion: slot.region,
    destinationTier: getDestinationTier(slot.destIcao),
    destTimezone: destMeta.timezone || 'UTC',
    distanceNm: slot.distanceNm,
    eteMinutes: slot.durationMin,
    blockMinutes: slot.durationMin + 30,
    outboundFlightNo: slot.flightNumber,
    inboundFlightNo: pairedSlot?.flightNumber || slot.pairedFlightNumber,
    flightTier,
    tierEconLabelZh: tierMeta.econZh,
    tierEconLabelEn: tierMeta.econEn,
    demandTag,
    isCargo: slot.isCargo,
    dutyMode: useRoundTrip ? 'PIC_PIC' : 'ONE_WAY_PIC',
    outboundCrewRole: 'PIC',
    inboundCrewRole: 'PIC',
    recommendedAircraftReg: slot.aircraftReg,
    recommendedAircraftType: slot.aircraftType,
    recommendedInboundAircraftReg: overnightAlignment?.recommendedAircraftReg || slot.aircraftReg,
    recommendedInboundAircraftType: overnightAlignment?.recommendedAircraftType || slot.aircraftType,
    overnightReturnOptions: overnightAlignment?.alternativeReturns,
    scheduledSlotId: slot.slotId,
    scheduledInboundSlotId: useRoundTrip
      ? overnightAlignment?.inboundSlot?.slotId || pairedSlot?.slotId
      : undefined,
    prevLegSummary: slot.prevLegSummary,
    reportUtc: addMinutesUtc(slot.etdUtc, -75),
    outboundEtdUtc: slot.etdUtc,
    outboundEtaUtc: slot.etaUtc,
    turnaroundMinutes,
    inboundEtdUtc,
    inboundEtaUtc,
    fdpMinutes: 75 + slot.durationMin + 30,
    curfewAdjusted: false,
    opsRestriction: slot.opsRestriction,
    corridorGuidanceZh: corridor.zh,
    corridorGuidanceEn: corridor.en,
    loadsheet,
    notes: slot.prevLegSummary ? `接班 ${slot.prevLegSummary}` : '预约托管班次',
    existingRouteId: slot.routeId,
    isNewRoute: Boolean(options.saveRoute && !slot.inRouteBook && !slot.isCargo),
  };

  return buildDispatchFromOccProposal(syntheticProposal, {
    dutyMode: useRoundTrip ? 'PIC_PIC' : 'ONE_WAY_PIC',
    aircraftReg: slot.aircraftReg,
    fleet: options.fleet,
    airlineIcao: options.profile.airlineIcao,
    units,
    customAirports: options.customAirports,
    loadsheet,
  });
}

/**
 * P19 Multi-Leg Fifth-Freedom & Technical-Stop Mission Chain Builder.
 * Supports full 4-leg round-trip OR outbound 2-leg chain, locking all claimed leg slots
 * and keeping legacy outbound/inbound mirror fields valid for full backward compatibility.
 */
export function buildDispatchFromMultiLegProposal(
  proposal: OccMissionProposal,
  options: {
    scope: 'FULL_4' | 'OUTBOUND_2';
    legRoles?: CrewRole[];
    profile: PilotProfile;
    fleet: Aircraft[];
    customAirports?: Record<string, AirportMeta>;
  }
): { task: DispatchTask } {
  const sourceLegs = proposal.chainLegs || [];
  const chosenPreviews =
    options.scope === 'OUTBOUND_2' ? sourceLegs.slice(0, 2) : sourceLegs;
  const nowIso = new Date().toISOString();

  const legs: TaskLeg[] = chosenPreviews.map((p, idx) => {
    const nextPrev = chosenPreviews[idx + 1];
    const role: CrewRole = options.legRoles?.[idx] || 'PIC';
    return {
      legIndex: idx,
      role,
      flightNumber: p.flightNumber,
      originIcao: p.originIcao,
      destIcao: p.destIcao,
      aircraftReg: p.aircraftReg,
      aircraftType: p.aircraftType,
      scheduledEtdUtc: p.scheduledEtdUtc,
      scheduledEtaUtc: p.scheduledEtaUtc,
      plannedBlockMin: p.durationMin,
      status: 'SCHEDULED',
      turnaroundMinAfter: nextPrev ? p.turnaroundMinAfter : undefined,
      plannedEtdNextLegUtc: nextPrev?.scheduledEtdUtc,
      loadsheet: {
        ...p.loadsheet,
        corridorHint: p.corridorLabelZh || proposal.corridorLabelZh,
      },
      routeString: '',
      routeTag: '标准航路',
      notes: p.corridorLabelZh || (p.isFifthFreedom ? '第五航权联程' : ''),
      scheduledSlotId: p.scheduledSlotId,
      isFifthFreedom: p.isFifthFreedom,
      corridorLabel: p.corridorLabelZh,
    };
  });

  const first = legs[0];
  const last = legs[legs.length - 1];
  const taskId = `dispatch-ml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const task: DispatchTask = {
    id: taskId,
    city: `${proposal.viaCity || proposal.viaIcao} · ${proposal.cityZh}`,
    region: proposal.catalogRegion,
    tripType: options.scope === 'FULL_4' ? 'ROUND_TRIP' : 'ONE_WAY_OUT',
    aircraftReg: first?.aircraftReg || proposal.recommendedAircraftReg,
    aircraftType: first?.aircraftType || proposal.recommendedAircraftType,
    outboundCrewRole: first?.role || 'PIC',
    inboundCrewRole: last?.role || 'PIC',
    status: 'SCHEDULED',
    turnaroundMinutes: first?.turnaroundMinAfter || 165,
    currentParkedIcao: first?.originIcao || proposal.originIcao,
    // Mirror first leg onto outbound for seamless legacy summary/hero/map fallbacks
    outbound: first
      ? {
          flightNo: first.flightNumber,
          depIcao: first.originIcao,
          arrIcao: first.destIcao,
          aircraftReg: first.aircraftReg,
          aircraftType: first.aircraftType,
          crewRole: first.role,
          routeString: '',
          routeTag: '标准航路',
          etdUtc: first.scheduledEtdUtc,
          etaUtc: first.scheduledEtaUtc,
          remarks: first.notes,
        }
      : undefined,
    outboundLoadsheet: first?.loadsheet,
    scheduledSlotId: first?.scheduledSlotId,
    scheduledInboundSlotId: legs[2]?.scheduledSlotId,
    plannedHandoverNote: proposal.prevLegSummary
      ? `前序 ${proposal.prevLegSummary}`
      : proposal.viaIcao
      ? `经停 ${proposal.viaIcao} (${legs.length} 段)`
      : undefined,
    missionPattern: 'MULTI_LEG',
    legs,
    currentLegIndex: 0,
    chainId: proposal.chainId,
    createdAtUtc: nowIso,
    updatedAtUtc: nowIso,
  };

  return { task };
}
