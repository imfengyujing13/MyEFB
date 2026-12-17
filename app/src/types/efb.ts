export type Region = '北美' | '欧洲' | '非洲' | '大洋洲' | '日韩' | '东南亚';

export type NavTab = 'dispatch' | 'routes' | 'fleet' | 'logbook';

export interface AirportMeta {
  icao: string;
  iata: string;
  city: string;
  timezone: string; // IANA timezone string, e.g., 'Asia/Hong_Kong'
}

export interface Aircraft {
  registration: string; // e.g., 'B-LXS'
  type: string; // 'A35K' | 'A359' | 'B77W' | 'B789' | 'B748' etc.
  typeName: string; // e.g., 'Airbus A350-1000'
  currentLocation: string; // ICAO code, initially 'VHHH'
  totalMinutes: number; // Accumulated airborne/block minutes
  totalCycles: number; // Completed flight legs
  isCustom?: boolean;
  notes?: string;
}

export interface RoutePair {
  id: string;
  region: Region;
  city: string;
  hubIcao: string; // 'VHHH'
  hubIata: string; // 'HKG'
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
  isCustom?: boolean;
}

export type DispatchStatus =
  | 'SCHEDULED'   // 待执飞
  | 'OUTBOUND'    // 去程执飞中
  | 'TURNAROUND'  // 外站过站中（核心痛点：跨日停靠高亮 + 自动推算回程登机与 ETD）
  | 'INBOUND'     // 回程执飞中
  | 'COMPLETED';  // 已完成

export type TripType = 'ROUND_TRIP' | 'ONE_WAY_OUT' | 'ONE_WAY_IN';

export type RouteTag = '标准航路' | '延长绕飞' | '备降/改航' | '测试';

export interface DispatchLegPlan {
  flightNo: string;
  depIcao: string;
  arrIcao: string;
  altnIcao?: string;
  airacCycle: string; // Default '2612'
  routeString: string;
  routeTag?: RouteTag;
  etdUtc: string; // ISO UTC string
  etaUtc: string; // ISO UTC string
  atdUtc?: string; // ISO UTC string
  ataUtc?: string; // ISO UTC string
  flightMinutes?: number;
  remarks?: string;
  loggedId?: string; // Reference to archived FlightLogEntry once landed
}

export interface DispatchTask {
  id: string;
  routeId?: string;
  city: string;
  region: Region;
  tripType: TripType;
  aircraftReg: string;
  aircraftType: string;
  status: DispatchStatus;
  turnaroundMinutes: number; // Configurable ground/rest duration at outstation (e.g., 120m quick turn or 960m overnight)
  currentParkedIcao?: string; // Highlighted when status === 'TURNAROUND'
  outbound?: DispatchLegPlan;
  inbound?: DispatchLegPlan;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface FlightLogEntry {
  id: string;
  dispatchId?: string;
  flightNo: string;
  aircraftReg: string;
  aircraftType: string;
  depIcao: string;
  arrIcao: string;
  altnIcao?: string;
  city: string;
  airacCycle: string; // e.g., '2612'
  routeString: string;
  routeTag?: RouteTag;
  atdUtc: string; // ISO UTC string
  ataUtc: string; // ISO UTC string
  durationMinutes: number;
  remarks: string;
  createdAtUtc: string;
}

export interface EfbSnapshot {
  schemaVersion: number;
  exportedAtUtc: string;
  source: 'local' | 'supabase';
  fleet: Aircraft[];
  routes: RoutePair[];
  dispatches: DispatchTask[];
  logs: FlightLogEntry[];
  customAirports: Record<string, AirportMeta>;
}
