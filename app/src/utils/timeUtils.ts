import { lookupGlobalAirport } from '../data/airportDb';
import { AirportMeta, PilotProfile } from '../types/efb';

/**
 * Sim Clock Engine:
 * - Unpaused: SimNow = simAnchorUtc + (realNowMs - realAnchorMs) * simRate
 * - Paused: SimNow = simAnchorUtc
 */
export function computeSimClockDate(
  profile: Pick<PilotProfile, 'simAnchorUtc' | 'realAnchorMs' | 'simRate' | 'simPaused'>,
  realNowMs = Date.now()
): Date {
  const anchorMs = new Date(profile.simAnchorUtc).getTime();
  if (Number.isNaN(anchorMs)) return new Date(realNowMs);
  if (profile.simPaused) return new Date(anchorMs);
  const elapsedRealMs = Math.max(0, realNowMs - (profile.realAnchorMs || realNowMs));
  const rate = Number.isFinite(profile.simRate) && profile.simRate > 0 ? profile.simRate : 1;
  return new Date(anchorMs + elapsedRealMs * rate);
}

export function getActiveClockDate(
  profile: Pick<PilotProfile, 'clockMode' | 'simAnchorUtc' | 'realAnchorMs' | 'simRate' | 'simPaused'>,
  realNowMs = Date.now()
): Date {
  if (profile.clockMode === 'REAL') return new Date(realNowMs);
  return computeSimClockDate(profile, realNowMs);
}

export function getActiveClockIso(
  profile: Pick<PilotProfile, 'clockMode' | 'simAnchorUtc' | 'realAnchorMs' | 'simRate' | 'simPaused'>,
  realNowMs = Date.now()
): string {
  return getActiveClockDate(profile, realNowMs).toISOString();
}

export function resolveAirportMeta(
  icao: string,
  customAirports?: Record<string, AirportMeta>
): AirportMeta {
  return lookupGlobalAirport(icao, customAirports);
}

/**
 * Haversine great-circle distance in Nautical Miles (NM)
 */
export function calculateGreatCircleNm(
  icaoA: string,
  icaoB: string,
  customAirports?: Record<string, AirportMeta>
): number | null {
  const a = resolveAirportMeta(icaoA, customAirports);
  const b = resolveAirportMeta(icaoB, customAirports);
  if (
    a.lat === undefined ||
    a.lon === undefined ||
    b.lat === undefined ||
    b.lon === undefined ||
    (a.lat === 0 && a.lon === 0) ||
    (b.lat === 0 && b.lon === 0)
  ) {
    return null;
  }

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R_NM = 3440.065; // Earth mean radius in Nautical Miles
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R_NM * c);
}

/**
 * Formats an ISO UTC string as aviation Zulu format: e.g., "17 DEC 05:30Z"
 */
export function formatUtcZulu(isoUtc?: string): string {
  if (!isoUtc) return '--:--Z';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '--:--Z';
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = months[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day} ${mon} ${hh}:${mm}Z`;
}

/**
 * Returns local time parts (HH:mm:ss, MM-DD, UTC offset label) for any global ICAO airport
 */
export function getAirportLocalParts(
  date: Date,
  icao: string,
  customAirports?: Record<string, AirportMeta>
): { time24: string; timeShort: string; dateStr: string; offsetLabel: string } {
  const meta = resolveAirportMeta(icao, customAirports);
  let tz = meta.timezone || 'UTC';
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: tz });
  } catch {
    tz = 'UTC';
  }

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'shortOffset',
  });

  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const month = get('month');
  const day = get('day');
  const hour = get('hour') === '24' ? '00' : get('hour');
  const minute = get('minute');
  const second = get('second');
  const offsetRaw = get('timeZoneName').trim().replace(/^GMT/i, 'UTC');
  const offsetLabel =
    !offsetRaw || offsetRaw.toUpperCase() === 'UTC' ? 'UTC+0' : offsetRaw;

  return {
    time24: `${hour}:${minute}:${second}`,
    timeShort: `${hour}:${minute}`,
    dateStr: `${month}-${day}`,
    offsetLabel,
  };
}

/**
 * Formats an ISO UTC string into the airport's local time with UTC offset label
 * e.g., "12-17 15:30 LT (UTC+10)"
 */
export function formatAirportLocal(
  isoUtc: string | undefined,
  icao: string,
  customAirports?: Record<string, AirportMeta>
): string {
  if (!isoUtc) return '--:-- LT';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '--:-- LT';

  const { dateStr, timeShort, offsetLabel } = getAirportLocalParts(d, icao, customAirports);
  return `${dateStr} ${timeShort} LT (${offsetLabel})`;
}

/**
 * Formats minutes into "14h 25m" or "06h 30m"
 */
export function formatDurationMinutes(totalMinutes?: number): string {
  if (totalMinutes === undefined || totalMinutes === null || Number.isNaN(totalMinutes)) {
    return '00h 00m';
  }
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
}

/**
 * Converts ISO UTC string to `<input type="datetime-local">` value in UTC ("YYYY-MM-DDTHH:mm")
 */
export function isoToUtcInput(isoUtc?: string): string {
  const d = isoUtc ? new Date(isoUtc) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

/**
 * Parses a `<input type="datetime-local">` value strictly as UTC and returns an ISO UTC string
 */
export function utcInputToIso(inputVal: string): string {
  if (!inputVal) return new Date().toISOString();
  const trimmed = inputVal.trim();
  const normalized = trimmed.endsWith('Z')
    ? trimmed
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}.000Z`
    : `${trimmed}:00.000Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return new Date().toISOString();
  return d.toISOString();
}

export function addMinutesUtc(isoUtc: string, minutes: number): string {
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return new Date().toISOString();
  return new Date(d.getTime() + minutes * 60_000).toISOString();
}

export function diffMinutesUtc(startIso?: string, endIso?: string): number {
  if (!startIso || !endIso) return 0;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.max(0, Math.round((e - s) / 60_000));
}

export function isEndBeforeStartUtc(startIso?: string, endIso?: string): boolean {
  if (!startIso || !endIso) return false;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (Number.isNaN(s) || Number.isNaN(e)) return false;
  return e < s;
}

export function nowRoundedUtcIso(roundMinutes = 5): string {
  const ms = roundMinutes * 60_000;
  return new Date(Math.ceil(Date.now() / ms) * ms).toISOString();
}
