import { BUILTIN_AIRPORTS } from '../data/seedData';
import { AirportMeta } from '../types/efb';

export function resolveAirportMeta(
  icao: string,
  customAirports?: Record<string, AirportMeta>
): AirportMeta {
  const key = icao.trim().toUpperCase();
  return (
    customAirports?.[key] ||
    BUILTIN_AIRPORTS[key] || {
      icao: key,
      iata: key.slice(1),
      city: key,
      timezone: 'UTC',
    }
  );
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
    hour12: false,
    timeZoneName: 'shortOffset',
  });

  const parts = formatter.formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const month = get('month');
  const day = get('day');
  const hour = get('hour') === '24' ? '00' : get('hour');
  const minute = get('minute');
  const offsetRaw = get('timeZoneName').replace('GMT', 'UTC');

  return `${month}-${day} ${hour}:${minute} LT (${offsetRaw || 'UTC'})`;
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
  const normalized = inputVal.endsWith('Z') ? inputVal : `${inputVal}:00.000Z`;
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
