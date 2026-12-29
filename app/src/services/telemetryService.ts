import {
  FlightTelemetryEventLog,
  LiveSimTelemetryPhase,
  LiveSimTelemetrySnapshot,
  LiveSimTelemetryWarning,
  StepClimbEvent,
  TelemetrySourceMode,
} from '../types/efb';
import { isSupabaseConfigured, supabase } from './supabaseClient';

export const TELEMETRY_STALE_THRESHOLD_MS = 180_000; // 180s active flight heartbeat timeout

const ACTIVE_FLIGHT_PHASES: ReadonlySet<LiveSimTelemetryPhase> = new Set([
  'TAXI_OUT',
  'CLIMB',
  'CRUISE',
  'DESCENT',
  'TAXI_IN',
]);

export interface TelemetryPollResult {
  snapshot: LiveSimTelemetrySnapshot | null;
  tableMissing?: boolean;
  error?: string;
}

export interface TelemetryReplayBundle {
  schema?: string;
  scenario?: string;
  callsign?: string;
  latest: LiveSimTelemetrySnapshot;
  snapshots: LiveSimTelemetrySnapshot[];
}

function isValidPhase(p: unknown): p is LiveSimTelemetryPhase {
  return (
    p === 'PREFLIGHT' ||
    p === 'TAXI_OUT' ||
    p === 'CLIMB' ||
    p === 'CRUISE' ||
    p === 'DESCENT' ||
    p === 'TAXI_IN' ||
    p === 'SHUTDOWN'
  );
}

function normalizeStepClimbs(raw: unknown): StepClimbEvent[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const cleaned: StepClimbEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const fromFl = Number(obj.fromFl);
    const toFl = Number(obj.toFl);
    const startUtc = typeof obj.startUtc === 'string' ? obj.startUtc : '';
    const reachedUtc = typeof obj.reachedUtc === 'string' ? obj.reachedUtc : '';
    if (Number.isFinite(fromFl) && Number.isFinite(toFl) && startUtc && reachedUtc) {
      cleaned.push({ fromFl, toFl, startUtc, reachedUtc });
    }
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

export function normalizeTelemetryEventLog(raw: unknown): FlightTelemetryEventLog {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: FlightTelemetryEventLog = {};
  if (typeof obj.outUtc === 'string' && obj.outUtc) out.outUtc = obj.outUtc;
  if (typeof obj.offUtc === 'string' && obj.offUtc) out.offUtc = obj.offUtc;
  if (typeof obj.tocUtc === 'string' && obj.tocUtc) out.tocUtc = obj.tocUtc;
  if (typeof obj.tocFl === 'number' && Number.isFinite(obj.tocFl)) out.tocFl = obj.tocFl;
  const stepClimbs = normalizeStepClimbs(obj.stepClimbs);
  if (stepClimbs) out.stepClimbs = stepClimbs;
  if (typeof obj.todUtc === 'string' && obj.todUtc) out.todUtc = obj.todUtc;
  if (typeof obj.todFl === 'number' && Number.isFinite(obj.todFl)) out.todFl = obj.todFl;
  if (typeof obj.onUtc === 'string' && obj.onUtc) out.onUtc = obj.onUtc;
  if (typeof obj.inUtc === 'string' && obj.inUtc) out.inUtc = obj.inUtc;
  if (typeof obj.blockTimeMin === 'number' && Number.isFinite(obj.blockTimeMin)) {
    out.blockTimeMin = Math.max(0, Math.round(obj.blockTimeMin));
  }
  if (typeof obj.flightTimeMin === 'number' && Number.isFinite(obj.flightTimeMin)) {
    out.flightTimeMin = Math.max(0, Math.round(obj.flightTimeMin));
  }
  if (typeof obj.touchdownFpm === 'number' && Number.isFinite(obj.touchdownFpm)) {
    out.touchdownFpm = Math.round(obj.touchdownFpm);
  }
  return out;
}

export function normalizeLiveTelemetrySnapshot(
  raw: unknown
): LiveSimTelemetrySnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  // Handle wrapper { snapshot: ... } from localhost endpoint
  if ('snapshot' in obj) {
    if (!obj.snapshot) return null;
    return normalizeLiveTelemetrySnapshot(obj.snapshot);
  }
  if (typeof obj.simTimeUtc !== 'string' || !obj.simTimeUtc) return null;

  const warnings: LiveSimTelemetryWarning[] = [];
  if (Array.isArray(obj.warnings)) {
    for (const w of obj.warnings) {
      if (
        w === 'PAUSED' ||
        w === 'CRASHED' ||
        w === 'DISCONNECTED' ||
        w === 'STALE_HEARTBEAT'
      ) {
        if (!warnings.includes(w)) warnings.push(w);
      }
    }
  }

  return {
    source: obj.source === 'MOCK_REPLAY' ? 'MOCK_REPLAY' : 'SIMCONNECT',
    sessionId: typeof obj.sessionId === 'string' && obj.sessionId ? obj.sessionId : 'session-unknown',
    updatedAtRealMs:
      typeof obj.updatedAtRealMs === 'number' && Number.isFinite(obj.updatedAtRealMs)
        ? obj.updatedAtRealMs
        : Date.now(),
    simTimeUtc: obj.simTimeUtc,
    altitudeFt: Number.isFinite(Number(obj.altitudeFt)) ? Math.round(Number(obj.altitudeFt)) : 0,
    groundSpeedKt: Number.isFinite(Number(obj.groundSpeedKt)) ? Math.round(Number(obj.groundSpeedKt)) : 0,
    verticalSpeedFpm: Number.isFinite(Number(obj.verticalSpeedFpm))
      ? Math.round(Number(obj.verticalSpeedFpm))
      : 0,
    headingDeg: Number.isFinite(Number(obj.headingDeg))
      ? ((Math.round(Number(obj.headingDeg)) % 360) + 360) % 360
      : 0,
    fuelRemKg: Number.isFinite(Number(obj.fuelRemKg)) ? Math.max(0, Math.round(Number(obj.fuelRemKg))) : 0,
    onGround: Boolean(obj.onGround),
    enginesRunning: Boolean(obj.enginesRunning),
    parkingBrakeSet: Boolean(obj.parkingBrakeSet),
    phase: isValidPhase(obj.phase) ? obj.phase : 'PREFLIGHT',
    warnings,
    events: normalizeTelemetryEventLog(obj.events),
    callsign: typeof obj.callsign === 'string' && obj.callsign.trim() ? obj.callsign.trim() : undefined,
    lat: typeof obj.lat === 'number' && Number.isFinite(obj.lat) ? obj.lat : undefined,
    lon: typeof obj.lon === 'number' && Number.isFinite(obj.lon) ? obj.lon : undefined,
  };
}

/**
 * Appends `STALE_HEARTBEAT` when an active flight phase has not received a fresh frame
 * for more than `thresholdMs` (default 180s). Pure function for easy testing & UI derivation.
 */
export function applyStaleHeartbeatCheck(
  snapshot: LiveSimTelemetrySnapshot | null,
  nowRealMs = Date.now(),
  thresholdMs = TELEMETRY_STALE_THRESHOLD_MS
): LiveSimTelemetrySnapshot | null {
  if (!snapshot) return null;
  // Replay frames in offline preview mode do not go stale unless explicitly flagged
  if (snapshot.source === 'MOCK_REPLAY') return snapshot;
  const ageMs = nowRealMs - snapshot.updatedAtRealMs;
  const isStale =
    ACTIVE_FLIGHT_PHASES.has(snapshot.phase) &&
    Number.isFinite(ageMs) &&
    ageMs > thresholdMs;

  if (!isStale) return snapshot;
  if (snapshot.warnings.includes('STALE_HEARTBEAT')) return snapshot;
  return {
    ...snapshot,
    warnings: [...snapshot.warnings, 'STALE_HEARTBEAT'],
  };
}

/**
 * Parses either a full replay bundle JSON (`bridge/msfs_bridge/mock_replay.py --export`)
 * OR a single `LiveSimTelemetrySnapshot` JSON file.
 */
export function parseTelemetryReplayJson(rawText: string): TelemetryReplayBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('JSON 格式无效，无法解析遥测回放文件');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('遥测文件结构无效');
  }
  const obj = parsed as Record<string, unknown>;

  if (Array.isArray(obj.snapshots) && obj.snapshots.length > 0) {
    const snapshots = obj.snapshots
      .map((s) => normalizeLiveTelemetrySnapshot(s))
      .filter((s): s is LiveSimTelemetrySnapshot => Boolean(s))
      .map((s) => ({ ...s, source: 'MOCK_REPLAY' as const, updatedAtRealMs: Date.now() }));
    if (snapshots.length === 0) {
      throw new Error('回放包中没有有效的遥测帧');
    }
    const latest =
      (obj.latest ? normalizeLiveTelemetrySnapshot(obj.latest) : null) ||
      snapshots[snapshots.length - 1];
    return {
      schema: typeof obj.schema === 'string' ? obj.schema : 'myefb-telemetry-replay-v1',
      scenario: typeof obj.scenario === 'string' ? obj.scenario : 'REPLAY',
      callsign: typeof obj.callsign === 'string' ? obj.callsign : latest.callsign,
      latest: { ...latest, source: 'MOCK_REPLAY', updatedAtRealMs: Date.now() },
      snapshots,
    };
  }

  const single = normalizeLiveTelemetrySnapshot(obj);
  if (!single) {
    throw new Error('未识别到有效的 MyEFB 遥测快照字段 (simTimeUtc / phase / events)');
  }
  const normalized: LiveSimTelemetrySnapshot = {
    ...single,
    source: 'MOCK_REPLAY',
    updatedAtRealMs: Date.now(),
  };
  return {
    schema: 'single-snapshot',
    scenario: 'SNAPSHOT',
    callsign: normalized.callsign,
    latest: normalized,
    snapshots: [normalized],
  };
}

/**
 * Safe non-destructive merge of telemetry OOOI events onto an existing FlightTelemetryEventLog:
 * fills missing fields from incoming live telemetry without clobbering manually edited timestamps.
 */
export function mergeOoooIEvents(
  existing: FlightTelemetryEventLog | undefined,
  incoming: FlightTelemetryEventLog | undefined,
  preferIncoming = false
): FlightTelemetryEventLog {
  const base: FlightTelemetryEventLog = existing ? { ...existing } : {};
  if (!incoming) return base;

  const pick = <K extends keyof FlightTelemetryEventLog>(key: K) => {
    const incVal = incoming[key];
    if (incVal === undefined) return;
    if (preferIncoming || base[key] === undefined) {
      base[key] = incVal;
    }
  };

  pick('outUtc');
  pick('offUtc');
  pick('tocUtc');
  pick('tocFl');
  pick('todUtc');
  pick('todFl');
  pick('onUtc');
  pick('inUtc');
  pick('blockTimeMin');
  pick('flightTimeMin');
  pick('touchdownFpm');

  if (incoming.stepClimbs && incoming.stepClimbs.length > 0) {
    if (
      preferIncoming ||
      !base.stepClimbs ||
      incoming.stepClimbs.length > base.stepClimbs.length
    ) {
      base.stepClimbs = [...incoming.stepClimbs];
    }
  }
  return base;
}

export function hasAnyOoooIData(oooi?: FlightTelemetryEventLog): boolean {
  if (!oooi) return false;
  return Boolean(
    oooi.outUtc ||
      oooi.offUtc ||
      oooi.tocUtc ||
      oooi.todUtc ||
      oooi.onUtc ||
      oooi.inUtc ||
      (oooi.stepClimbs && oooi.stepClimbs.length > 0) ||
      oooi.blockTimeMin !== undefined ||
      oooi.flightTimeMin !== undefined ||
      oooi.touchdownFpm !== undefined
  );
}

/**
 * Computes blockTimeMin (OUT->IN) and flightTimeMin (OFF->ON) cleanly when timestamps exist.
 */
export function recomputeOoooIDurations(
  oooi: FlightTelemetryEventLog
): FlightTelemetryEventLog {
  const next: FlightTelemetryEventLog = { ...oooi };
  if (next.outUtc && next.inUtc) {
    const delta = Math.round(
      (new Date(next.inUtc).getTime() - new Date(next.outUtc).getTime()) / 60_000
    );
    if (Number.isFinite(delta) && delta >= 0) next.blockTimeMin = delta;
  }
  if (next.offUtc && next.onUtc) {
    const delta = Math.round(
      (new Date(next.onUtc).getTime() - new Date(next.offUtc).getTime()) / 60_000
    );
    if (Number.isFinite(delta) && delta >= 0) next.flightTimeMin = delta;
  }
  return next;
}

/**
 * Poll localhost bridge CORS endpoint (`http://127.0.0.1:<port>/telemetry`).
 */
export async function pollLocalTelemetry(
  port = 18765,
  fetchImpl: typeof fetch = fetch
): Promise<TelemetryPollResult> {
  const safePort =
    Number.isFinite(port) && port >= 1024 && port <= 65535 ? Math.round(port) : 18765;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
  try {
    const resp = await fetchImpl(`http://127.0.0.1:${safePort}/telemetry`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!resp.ok) {
      return { snapshot: null, error: `HTTP ${resp.status}` };
    }
    const json = await resp.json();
    const snap = applyStaleHeartbeatCheck(normalizeLiveTelemetrySnapshot(json));
    return { snapshot: snap };
  } catch (err) {
    return {
      snapshot: null,
      error: err instanceof Error ? err.message : 'Local bridge unreachable',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Poll optional Supabase `public.sim_telemetry` row for the currently signed-in user (RLS).
 * Gracefully degrades with `tableMissing: true` if the optional SQL table has not been created!
 */
export async function pollSupabaseTelemetry(): Promise<TelemetryPollResult> {
  if (!isSupabaseConfigured || !supabase) {
    return { snapshot: null, error: 'Supabase not configured' };
  }
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return { snapshot: null, error: 'Not signed in' };
    }

    const { data, error, status } = await supabase
      .from('sim_telemetry')
      .select('payload, updated_at')
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      const code = (error.code || '').toUpperCase();
      const msg = (error.message || '').toLowerCase();
      // Gracefully detect missing optional table (404 / 42P01 / PGRST205 / schema cache)
      if (
        status === 404 ||
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table')
      ) {
        return { snapshot: null, tableMissing: true };
      }
      return { snapshot: null, error: error.message };
    }

    if (!data || !data.payload) {
      return { snapshot: null };
    }
    const normalized = normalizeLiveTelemetrySnapshot(data.payload);
    if (!normalized) return { snapshot: null };
    // Use server updated_at as fallback real timestamp if payload lacks one
    if (!normalized.updatedAtRealMs && data.updated_at) {
      const srvMs = Date.parse(data.updated_at);
      if (Number.isFinite(srvMs)) normalized.updatedAtRealMs = srvMs;
    }
    return { snapshot: applyStaleHeartbeatCheck(normalized) };
  } catch (err) {
    return {
      snapshot: null,
      error: err instanceof Error ? err.message : 'Supabase telemetry fetch failed',
    };
  }
}

/**
 * Unified poll dispatcher for OFF / LOCAL_POLL / SUPABASE modes.
 */
export async function pollTelemetrySnapshot(
  mode: TelemetrySourceMode,
  options: { localPort?: number; fetchImpl?: typeof fetch } = {}
): Promise<TelemetryPollResult> {
  if (mode === 'OFF' || mode === 'REPLAY') {
    return { snapshot: null };
  }
  if (mode === 'LOCAL_POLL') {
    return pollLocalTelemetry(options.localPort ?? 18765, options.fetchImpl);
  }
  return pollSupabaseTelemetry();
}
