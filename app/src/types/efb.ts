export type Region =
  | '北美'
  | '欧洲'
  | '非洲'
  | '大洋洲'
  | '日韩'
  | '东南亚'
  | '中东'
  | '大中华'
  | '南美'
  | '自定义';

export type NavTab = 'dispatch' | 'routes' | 'fleet' | 'logbook';

export interface AirportMeta {
  icao: string;
  iata: string;
  name?: string;
  city: string;
  country?: string;
  lat?: number;
  lon?: number;
  timezone: string; // IANA timezone string, e.g., 'Asia/Hong_Kong'
}

export type ClockMode = 'SIM' | 'REAL';
export type CrewRole = 'PIC' | 'DEADHEAD';
export type PilotDivision = 'PAX' | 'CARGO' | 'ALL';
export type PilotMode = 'CAREER' | 'FREELANCE';
export type RouteSource = 'SEED' | 'USER' | 'OCC' | 'EXPLORE';
export type SimbriefUnits = 'KGS' | 'LBS';
export type FlightNumberTier =
  | 'TIER1_FLAGSHIP'
  | 'TIER2_EXTRA'
  | 'TIER3_REGIONAL'
  | 'TIER4_CARGO';

export type DestinationTier =
  | 'MEGA_HUB'
  | 'METRO'
  | 'REGIONAL_CITY'
  | 'HIDDEN_GEM';

// ============================================================================
// P20 MSFS SimConnect Light Bridge Telemetry Types (Purely Optional / Zero-Breaking)
// ============================================================================

export type TelemetrySourceMode = 'OFF' | 'LOCAL_POLL' | 'SUPABASE' | 'REPLAY';

export type LiveSimTelemetryPhase =
  | 'PREFLIGHT'
  | 'TAXI_OUT'
  | 'CLIMB'
  | 'CRUISE'
  | 'DESCENT'
  | 'TAXI_IN'
  | 'SHUTDOWN';

export type LiveSimTelemetryWarning =
  | 'PAUSED'
  | 'CRASHED'
  | 'DISCONNECTED'
  | 'STALE_HEARTBEAT';

export interface StepClimbEvent {
  fromFl: number;
  toFl: number;
  startUtc: string;
  reachedUtc: string;
}

export interface FlightTelemetryEventLog {
  outUtc?: string;
  offUtc?: string;
  tocUtc?: string;
  tocFl?: number;
  stepClimbs?: StepClimbEvent[];
  todUtc?: string;
  todFl?: number;
  onUtc?: string;
  inUtc?: string;
  blockTimeMin?: number;
  flightTimeMin?: number;
  touchdownFpm?: number;
}

export interface LiveSimTelemetrySnapshot {
  source: 'SIMCONNECT' | 'MOCK_REPLAY';
  sessionId: string;
  updatedAtRealMs: number;
  simTimeUtc: string;
  altitudeFt: number;
  groundSpeedKt: number;
  verticalSpeedFpm: number;
  headingDeg: number;
  fuelRemKg: number;
  onGround: boolean;
  enginesRunning: boolean;
  parkingBrakeSet: boolean;
  phase: LiveSimTelemetryPhase;
  warnings: LiveSimTelemetryWarning[];
  events: FlightTelemetryEventLog;
  callsign?: string;
  lat?: number;
  lon?: number;
}

export interface PilotProfile {
  homeBase: string;        // e.g., 'VHHH'
  clockAirportIcao: string; // Top-right local clock airport ICAO (defaults to homeBase)
  activeAirlineId: string; // e.g., 'cpa', 'ana', 'custom'
  airlineIcao: string;     // e.g., 'CPA'
  airlineName: string;     // e.g., 'Cathay Pacific'
  callsignPrefix: string;  // e.g., 'CX'
  themeAccent: string;     // e.g., '#006564'
  // Sim Clock Engine (P07)
  clockMode: ClockMode;
  simAnchorUtc: string;
  realAnchorMs: number;
  simRate: number;
  simPaused: boolean;
  // SimBrief Live Fetch & Deep Sync (P07 / P14)
  simbriefUsername?: string;
  simbriefUnits?: SimbriefUnits; // 'KGS' | 'LBS' (default 'KGS')
  simbriefAirframesByType?: Record<string, string>; // ICAO type -> SimBrief Saved Airframe Internal ID
  // Pilot Qualification (P14)
  pilotDivision?: PilotDivision; // 'PAX' | 'CARGO' | 'ALL' (default 'ALL')
  typeRatings?: string[]; // Qualified ICAO types; empty = unrestricted
  // Living Fleet Virtual Airline Ecosystem (P16)
  livingFleetEnabled?: boolean; // Default true; pure deterministic client-side AI fleet ops
  // Onboarding & Career/Freelance Mode (P17)
  pilotMode?: PilotMode; // 'CAREER' | 'FREELANCE' (default 'CAREER')
  onboardingCompleted?: boolean; // Legacy snapshots auto-migrate to true; fresh installs start false
  // Airspace Corridor Policy (P19)
  avoidRussianAirspace?: boolean; // Default true: route Asia<->Europe via Central Asia & Asia<->NA via North Pacific
  // MSFS SimConnect Light Bridge Telemetry (P20 — purely optional, default OFF)
  telemetryEnabled?: boolean; // Default false
  telemetryAutoSyncSimTime?: boolean; // Default false
  telemetryMode?: TelemetrySourceMode; // 'OFF' | 'LOCAL_POLL' | 'SUPABASE' | 'REPLAY'
  telemetryLocalPort?: number; // Default 18765
}

export interface Aircraft {
  registration: string; // e.g., 'B-LXS'
  type: string; // 'A35K' | 'A359' | 'B77W' | 'B789' | 'B748' | 'A388' etc.
  typeName: string; // e.g., 'Airbus A350-1000'
  airlineIcao?: string; // e.g., 'CPA', 'ANA'
  airlineName?: string; // e.g., 'Cathay Pacific'
  currentLocation: string; // ICAO code, initially homeBase
  totalMinutes: number; // Accumulated airborne/block minutes (SSOT derived from Logbook)
  totalCycles: number; // Completed flight legs (SSOT derived from Logbook)
  lastFlightNumber?: string; // Most recent logged flight number (SSOT derived from Logbook)
  lastFlownAt?: string; // ISO UTC timestamp of most recent logged flight
  simbriefAirframeId?: string; // Optional per-tail SimBrief Saved Airframe override (highest priority)
  isCustom?: boolean;
  notes?: string;
}

export interface RoutePair {
  id: string;
  region: Region;
  city: string;
  hubIcao: string;
  hubIata: string;
  destIcao: string;
  destIata: string;
  destTimezone: string;
  outboundFlightNo: string;
  inboundFlightNo: string;
  distanceNm: number;
  distanceDisplay: string;
  estFlightTimeDisplay: string;
  estMinutes: number; // Typical single-leg duration in minutes
  notes: string;
  opsRestriction?: string; // Optional concise curfew / noise / operational restriction tag
  flightTier?: FlightNumberTier; // 4-Tier CX Flight Numbering Charter (DEC-011)
  destinationTier?: DestinationTier; // 4-Level Destination Diversity Tier (DEC-012)
  airlineIcao?: string;
  source?: RouteSource; // 'SEED' | 'USER' | 'OCC' | 'EXPLORE' (P17 Route Book tiers)
  isFavorite?: boolean; // P17 Route Book star favorite
  isCustom?: boolean;
}

export type DispatchStatus =
  | 'SCHEDULED'   // 待执飞
  | 'OUTBOUND'    // 去程执飞中
  | 'TURNAROUND'  // 外站过站中
  | 'INBOUND'     // 回程执飞中
  | 'COMPLETED';  // 已完成

export type TripType = 'ROUND_TRIP' | 'ONE_WAY_OUT' | 'ONE_WAY_IN';

export type MissionPattern = 'ROUND_TRIP' | 'ONE_WAY' | 'MULTI_LEG';

export type TaskLegStatus = 'SCHEDULED' | 'IN_FLIGHT' | 'COMPLETED';

export interface TaskLeg {
  legIndex: number;
  role: CrewRole;
  flightNumber: string;
  originIcao: string;
  destIcao: string;
  altnIcao?: string;
  aircraftReg: string;
  aircraftType: string;
  scheduledEtdUtc: string;
  scheduledEtaUtc: string;
  plannedBlockMin: number;
  status: TaskLegStatus;
  turnaroundMinAfter?: number;
  plannedEtdNextLegUtc?: string;
  loadsheet?: StoredLoadsheet;
  routeString?: string;
  routeTag?: RouteTag;
  trackPoints?: [number, number][];
  ofpBriefing?: OfpBriefing;
  notes?: string;
  atdUtc?: string;
  ataUtc?: string;
  durationMin?: number;
  scheduledSlotId?: string;
  isFifthFreedom?: boolean;
  corridorLabel?: string;
  loggedId?: string;
  oooi?: FlightTelemetryEventLog;
}

export type RouteTag = '标准航路' | '延长绕飞' | '备降/改航' | '测试';

export interface OfpBriefing {
  originRwy?: string;
  destRwy?: string;
  cruiseFl?: string;
  stepClimbs?: string;
  costIndex?: string;
  avgWindComp?: string;
  airDistNm?: number;
  blockFuel?: string;
  zfw?: string;
  tow?: string;
  weightUnit?: string;
  originMetar?: string;
  destMetar?: string;
  altnMetar?: string;
}

export interface StoredLoadsheet {
  paxCount: number;
  maxPax: number;
  cargoKg: number;
  costIndex: number;
  extraFuelMin: number;
  extraFuelReason?: string;
  extraFuelSimbriefLabel?: string;
  corridorHint?: string;
}

export interface DispatchLegPlan {
  flightNo: string;
  depIcao: string;
  arrIcao: string;
  altnIcao?: string;
  aircraftReg?: string; // Optional per-leg override (e.g. different tail for return leg)
  aircraftType?: string;
  crewRole?: CrewRole; // 'PIC' (counts toward captain hours) | 'DEADHEAD'
  airacCycle?: string; // Legacy optional field (not rendered in UI)
  routeString: string;
  routeTag?: RouteTag;
  etdUtc: string; // ISO UTC string
  etaUtc: string; // ISO UTC string
  atdUtc?: string; // ISO UTC string
  ataUtc?: string; // ISO UTC string
  flightMinutes?: number;
  remarks?: string;
  trackPoints?: [number, number][]; // Lightweight decimated [lon, lat] sequence from SimBrief/.fpl/.pln
  ofpBriefing?: OfpBriefing; // Optional SimBrief OFP briefing snapshot
  loggedId?: string;
  oooi?: FlightTelemetryEventLog;
}

export interface DispatchTask {
  id: string;
  routeId?: string;
  city: string;
  region: Region;
  tripType: TripType;
  aircraftReg: string;
  aircraftType: string;
  outboundCrewRole?: CrewRole; // Independent outbound crew role ('PIC' | 'DEADHEAD'), mirrored with outbound.crewRole
  inboundCrewRole?: CrewRole; // Independent inbound crew role ('PIC' | 'DEADHEAD'), mirrored with inbound.crewRole
  status: DispatchStatus;
  turnaroundMinutes: number;
  currentParkedIcao?: string;
  outbound?: DispatchLegPlan;
  inbound?: DispatchLegPlan;
  // P18.3 Structured Loadsheet Persistence (purely optional, backward compatible)
  outboundLoadsheet?: StoredLoadsheet;
  inboundLoadsheet?: StoredLoadsheet;
  // P18.2 Timetable Bidding & Slot Claim Lock (purely optional, lossless backward compatible)
  scheduledSlotId?: string;
  scheduledInboundSlotId?: string;
  plannedHandoverNote?: string;
  // P19 Multi-Leg Fifth-Freedom & Technical-Stop Mission Chains (purely optional, backward compatible)
  missionPattern?: MissionPattern;
  legs?: TaskLeg[];
  currentLegIndex?: number;
  chainId?: string;
  // P20 Optional OOOI / TOC / S/C / TOD telemetry event log (mirrored with active leg)
  oooi?: FlightTelemetryEventLog;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface FlightLogEntry {
  id: string;
  dispatchId?: string;
  flightNo: string;
  airlineIcao?: string; // Optional airline ICAO code (inferred from flightNo/fleet when absent)
  aircraftReg: string;
  aircraftType: string;
  crewRole?: CrewRole; // Defaults to 'PIC' for legacy logs
  depIcao: string;
  arrIcao: string;
  altnIcao?: string;
  city: string;
  airacCycle?: string; // Legacy optional field (not rendered in UI)
  routeString: string;
  routeTag?: RouteTag;
  atdUtc: string;
  ataUtc: string;
  durationMinutes: number;
  remarks: string;
  trackPoints?: [number, number][]; // Optional real waypoint coordinates [lon, lat]
  archivedAt?: string; // Real-world UTC ISO timestamp when logged/archived (legacy falls back to createdAtUtc/ataUtc)
  // P19 Multi-Leg Chain Audit Fields (purely optional, flat 1-log-per-sector SSOT)
  chainMissionId?: string;
  legSequenceLabel?: string; // e.g. '2/4'
  isFifthFreedom?: boolean;
  // P20 Optional OOOI / TOC / S/C / TOD flight event log (purely optional, preserves durationMinutes SSOT)
  oooi?: FlightTelemetryEventLog;
  createdAtUtc: string;
}

export interface LogbookFilterPreset {
  mode: 'route' | 'departure' | 'arrival' | 'aircraft';
  depIcao?: string;
  arrIcao?: string;
  aircraftReg?: string;
}

export interface EfbSnapshot {
  schemaVersion: number;
  syncedSeedCatalogVersion?: number; // Idempotent seed route catalog migration marker
  purgedSeedRoutes?: boolean; // Prevents purged unflown seed routes from re-appearing on reload (P17)
  exportedAtUtc: string;
  source: 'local' | 'supabase';
  profile: PilotProfile;
  fleet: Aircraft[];
  routes: RoutePair[];
  dispatches: DispatchTask[];
  logs: FlightLogEntry[];
  customAirports: Record<string, AirportMeta>;
}
