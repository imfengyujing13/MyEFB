import { AIRLINE_PRESETS } from '../data/airlinePresets';
import type { Aircraft, DispatchTask, FlightLogEntry } from '../types/efb';

export type AircraftOpStatus = 'AIRBORNE' | 'TURNAROUND' | 'SCHEDULED' | 'IDLE_BASE';

const PREFIX_TO_AIRLINE_ICAO: Record<string, string> = {
  CX: 'CPA',
  CPA: 'CPA',
  NH: 'ANA',
  ANA: 'ANA',
  LH: 'DLH',
  DLH: 'DLH',
  EK: 'UAE',
  UAE: 'UAE',
  CZ: 'CSN',
  CSN: 'CSN',
  CA: 'CCA',
  CCA: 'CCA',
  MU: 'CES',
  CES: 'CES',
  BR: 'EVA',
  EVA: 'EVA',
  JX: 'SJX',
  SJX: 'SJX',
  SQ: 'SIA',
  SIA: 'SIA',
  PR: 'PAL',
  PAL: 'PAL',
  BA: 'BAW',
  BAW: 'BAW',
  QR: 'QTR',
  QTR: 'QTR',
  QF: 'QFA',
  QFA: 'QFA',
};

/**
 * Infers an airline ICAO code (e.g. 'CPA', 'ANA') from explicit field, matching fleet registration, or flightNo prefix.
 */
export function inferAirlineIcao(
  flightNo?: string,
  fleet?: Aircraft[],
  aircraftReg?: string,
  explicitAirlineIcao?: string
): string {
  if (explicitAirlineIcao && explicitAirlineIcao.trim()) {
    return explicitAirlineIcao.trim().toUpperCase();
  }
  if (aircraftReg && fleet) {
    const found = fleet.find((a) => a.registration === aircraftReg);
    if (found?.airlineIcao) return found.airlineIcao.toUpperCase();
  }
  const clean = (flightNo || '').trim().toUpperCase();
  const match = clean.match(/^([A-Z]{2,3})\d*/);
  if (match) {
    const prefix = match[1];
    return PREFIX_TO_AIRLINE_ICAO[prefix] || prefix;
  }
  return 'CUSTOM';
}

/**
 * Returns the active registration assigned to a non-completed dispatch task.
 */
export function getActiveTaskRegistration(task: DispatchTask): string {
  if (task.status === 'INBOUND' || task.status === 'TURNAROUND' || task.tripType === 'ONE_WAY_IN') {
    return task.inbound?.aircraftReg || task.aircraftReg;
  }
  return task.outbound?.aircraftReg || task.aircraftReg;
}

/**
 * Strictly mutually-exclusive operational status for an aircraft so the sum across all 4 buckets
 * always equals `fleet.length`:
 *  1. AIRBORNE    — currently flying an OUTBOUND or INBOUND leg
 *  2. TURNAROUND  — parked in an active TURNAROUND task OR parked away from homeBase
 *  3. SCHEDULED   — assigned to a SCHEDULED dispatch task
 *  4. IDLE_BASE   — parked at homeBase with no active or scheduled task
 */
export function getAircraftOperationalStatus(
  ac: Pick<Aircraft, 'registration' | 'currentLocation'>,
  homeBase: string,
  tasks: DispatchTask[]
): AircraftOpStatus {
  const activeTasks = tasks.filter((t) => t.status !== 'COMPLETED');

  // 1. Airborne check (highest priority)
  const isAirborne = activeTasks.some((t) => {
    if (t.status === 'OUTBOUND') {
      return (t.outbound?.aircraftReg || t.aircraftReg) === ac.registration;
    }
    if (t.status === 'INBOUND') {
      return (t.inbound?.aircraftReg || t.aircraftReg) === ac.registration;
    }
    return false;
  });
  if (isAirborne) return 'AIRBORNE';

  // 2. Outstation Turnaround check (active TURNAROUND task OR parked away from homeBase)
  const isTurnaroundTask = activeTasks.some(
    (t) =>
      t.status === 'TURNAROUND' &&
      (t.inbound?.aircraftReg || t.outbound?.aircraftReg || t.aircraftReg) === ac.registration
  );
  if (isTurnaroundTask || (ac.currentLocation && ac.currentLocation !== homeBase)) {
    return 'TURNAROUND';
  }

  // 3. Scheduled check
  const isScheduled = activeTasks.some(
    (t) => t.status === 'SCHEDULED' && getActiveTaskRegistration(t) === ac.registration
  );
  if (isScheduled) return 'SCHEDULED';

  // 4. Idle at Home Base
  return 'IDLE_BASE';
}

/**
 * Returns sortable epoch ms for a log's real-world archival time (falling back cleanly for legacy entries).
 */
export function getLogArchivedTimeMs(log: FlightLogEntry): number {
  const iso = log.archivedAt || log.createdAtUtc || log.ataUtc || log.atdUtc;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Returns sortable epoch ms for a log's simulated flight time (ATA/ATD).
 */
export function getLogSimFlightTimeMs(log: FlightLogEntry): number {
  const iso = log.ataUtc || log.atdUtc;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Single Source of Truth (SSOT) Fleet Reconciliation Engine (UX Principle 11):
 * Dynamically derives every aircraft's `totalMinutes`, `totalCycles`, `lastFlightNumber`,
 * and `lastFlownAt` strictly from `logs` (`crewRole !== 'DEADHEAD'`).
 *
 * - Auto-recovers any logged PIC airframe missing from `fleet` (e.g. after a preset reset/switch),
 *   restoring full metadata from built-in airline presets when available.
 * - Never loses historical hours or cycles on preset import/removal/reset.
 */
export function reconcileFleetFromLogs(
  fleet: Aircraft[],
  logs: FlightLogEntry[],
  tasks: DispatchTask[] = [],
  homeBase = 'VHHH',
  recoverMissingFromLogs = true
): Aircraft[] {
  interface RegAgg {
    totalMinutes: number;
    totalCycles: number;
    lastFlightNumber?: string;
    lastFlownAt?: string;
    lastFlownMs: number;
    latestArrIcao?: string;
    sampleType?: string;
    sampleAirlineIcao?: string;
  }

  const aggMap = new Map<string, RegAgg>();

  for (const log of logs) {
    const reg = (log.aircraftReg || '').trim().toUpperCase();
    if (!reg) continue;
    if (log.crewRole === 'DEADHEAD') continue; // DEADHEAD does not count toward airframe/PIC hours

    const existing = aggMap.get(reg) || {
      totalMinutes: 0,
      totalCycles: 0,
      lastFlownMs: -1,
    };

    const mins = Number.isFinite(log.durationMinutes) ? Math.max(0, log.durationMinutes) : 0;
    existing.totalMinutes += mins;
    existing.totalCycles += 1;

    const flownIso = log.ataUtc || log.atdUtc;
    const flownMs = flownIso ? new Date(flownIso).getTime() : 0;
    if (!Number.isNaN(flownMs) && flownMs >= existing.lastFlownMs) {
      existing.lastFlownMs = flownMs;
      existing.lastFlownAt = flownIso;
      existing.lastFlightNumber = log.flightNo;
      existing.latestArrIcao = log.arrIcao;
      existing.sampleType = log.aircraftType;
      existing.sampleAirlineIcao = log.airlineIcao || inferAirlineIcao(log.flightNo);
    }

    aggMap.set(reg, existing);
  }

  // Index preset aircraft metadata for clean recovery of any missing logged airframes
  const presetAcLookup = new Map<string, Aircraft>();
  for (const preset of AIRLINE_PRESETS) {
    for (const ac of preset.fleet) {
      if (!presetAcLookup.has(ac.registration.toUpperCase())) {
        presetAcLookup.set(ac.registration.toUpperCase(), ac);
      }
    }
  }

  // Track active turnaround parked overrides
  const activeTurnaroundPark = new Map<string, string>();
  for (const t of tasks) {
    if (t.status === 'TURNAROUND' && t.currentParkedIcao) {
      const reg = (t.inbound?.aircraftReg || t.outbound?.aircraftReg || t.aircraftReg).toUpperCase();
      activeTurnaroundPark.set(reg, t.currentParkedIcao);
    }
  }

  const seenRegs = new Set<string>();
  const reconciled: Aircraft[] = fleet.map((ac) => {
    const reg = ac.registration.trim().toUpperCase();
    seenRegs.add(reg);
    const agg = aggMap.get(reg);
    const parkedOverride = activeTurnaroundPark.get(reg);

    return {
      ...ac,
      registration: reg,
      currentLocation: parkedOverride || ac.currentLocation || homeBase,
      totalMinutes: agg ? agg.totalMinutes : 0,
      totalCycles: agg ? agg.totalCycles : 0,
      lastFlightNumber: agg?.lastFlightNumber,
      lastFlownAt: agg?.lastFlownAt,
    };
  });

  // Auto-recover any logged PIC registration missing from current fleet list
  if (recoverMissingFromLogs) {
    for (const [reg, agg] of aggMap.entries()) {
      if (seenRegs.has(reg)) continue;
      const presetMeta = presetAcLookup.get(reg);
      const recoveredLocation =
        activeTurnaroundPark.get(reg) || agg.latestArrIcao || presetMeta?.currentLocation || homeBase;

      reconciled.push({
        registration: reg,
        type: presetMeta?.type || agg.sampleType || 'A35K',
        typeName: presetMeta?.typeName || agg.sampleType || 'Widebody Airliner',
        airlineIcao: presetMeta?.airlineIcao || agg.sampleAirlineIcao || 'CUSTOM',
        airlineName: presetMeta?.airlineName || agg.sampleAirlineIcao || 'Recovered Airframe',
        currentLocation: recoveredLocation,
        totalMinutes: agg.totalMinutes,
        totalCycles: agg.totalCycles,
        lastFlightNumber: agg.lastFlightNumber,
        lastFlownAt: agg.lastFlownAt,
      });
    }
  }

  return reconciled;
}
