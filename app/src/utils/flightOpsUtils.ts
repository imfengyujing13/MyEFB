import type { Aircraft, FlightLogEntry } from '../types/efb';
import { inferAirlineIcao } from './fleetReconcile';

type Vec3 = [number, number, number];

function lonLatToVec([lon, lat]: [number, number]): Vec3 {
  const lam = (lon * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const c = Math.cos(phi);
  return [c * Math.cos(lam), c * Math.sin(lam), Math.sin(phi)];
}

function maxAbsLatAlongSegment(a: [number, number], b: [number, number], samples = 24): number {
  const u = lonLatToVec(a);
  const v = lonLatToVec(b);
  const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  const omega = Math.acos(dot);
  let maxLat = Math.max(Math.abs(a[1]), Math.abs(b[1]));
  if (omega < 1e-5) return maxLat;
  const sinO = Math.sin(omega);
  for (let i = 1; i < samples; i += 1) {
    const t = i / samples;
    const w1 = Math.sin((1 - t) * omega) / sinO;
    const w2 = Math.sin(t * omega) / sinO;
    const z = u[2] * w1 + v[2] * w2;
    const len = Math.hypot(
      u[0] * w1 + v[0] * w2,
      u[1] * w1 + v[1] * w2,
      z
    ) || 1;
    const latDeg = (Math.asin(Math.max(-1, Math.min(1, z / len))) * 180) / Math.PI;
    const absLat = Math.abs(latDeg);
    if (absLat > maxLat) maxLat = absLat;
  }
  return maxLat;
}

/**
 * Pure geometric polar-route detector (zero hardcoded airport lists):
 * Checks trackPoints (plus intermediate spherical arcs) if present, otherwise samples
 * the great-circle arc between departure & arrival coordinates.
 * Returns true if peak absolute latitude >= latThresholdDeg (default 73°).
 */
export function isPolarRoute(
  depCoord: [number, number] | null,
  arrCoord: [number, number] | null,
  trackPoints?: [number, number][],
  latThresholdDeg = 73
): boolean {
  if (trackPoints && trackPoints.length >= 2) {
    const pts = [...trackPoints];
    if (depCoord && Math.hypot(pts[0][0] - depCoord[0], pts[0][1] - depCoord[1]) > 0.35) {
      pts.unshift(depCoord);
    }
    if (
      arrCoord &&
      Math.hypot(
        pts[pts.length - 1][0] - arrCoord[0],
        pts[pts.length - 1][1] - arrCoord[1]
      ) > 0.35
    ) {
      pts.push(arrCoord);
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      if (maxAbsLatAlongSegment(pts[i], pts[i + 1], 12) >= latThresholdDeg) {
        return true;
      }
    }
    return false;
  }

  if (depCoord && arrCoord) {
    return maxAbsLatAlongSegment(depCoord, arrCoord, 36) >= latThresholdDeg;
  }

  return false;
}

/**
 * Computes approximate Top-of-Descent (T/D) UTC ISO timestamp (default ETA - 32 minutes).
 */
export function computeTopOfDescentUtc(
  etaIso?: string,
  leadMinutes = 32
): string | undefined {
  if (!etaIso) return undefined;
  const ms = new Date(etaIso).getTime();
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms - leadMinutes * 60_000).toISOString();
}

/**
 * Formats an ISO UTC timestamp as strict 24h "HH:MMZ" (00:00Z–23:59Z).
 */
export function formatUtcHhMmZ(isoUtc?: string): string {
  if (!isoUtc) return '--:--Z';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '--:--Z';
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}Z`;
}

/**
 * RFC 4180 CSV cell escaping (handles commas, quotes, CR/LF safely).
 */
export function escapeCsvCell(value: unknown): string {
  const str = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports FlightLogEntry[] to RFC 4180 CSV with UTF-8 BOM (\uFEFF) so Windows Excel
 * and macOS Numbers open Chinese/UTF-8 characters cleanly without garbled text.
 */
export function exportFlightLogsToCsv(
  logs: FlightLogEntry[],
  fleet: Aircraft[] = []
): string {
  const headers = [
    'FlightNumber',
    'Airline',
    'Registration',
    'AircraftType',
    'CrewRole',
    'Departure',
    'Arrival',
    'Alternate',
    'ATD_UTC',
    'ATA_UTC',
    'DurationMin',
    'DurationText',
    'RouteTag',
    'RouteString',
    'Remarks',
    'ArchivedAt_UTC',
  ];

  const formatDur = (mins: number) => {
    const safe = Math.max(0, Math.round(mins || 0));
    const h = Math.floor(safe / 60);
    const m = safe % 60;
    return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
  };

  const rows = logs.map((log) => {
    const airline = inferAirlineIcao(log.flightNo, fleet, log.aircraftReg, log.airlineIcao);
    return [
      log.flightNo,
      airline,
      log.aircraftReg,
      log.aircraftType,
      log.crewRole || 'PIC',
      log.depIcao,
      log.arrIcao,
      log.altnIcao || '',
      log.atdUtc,
      log.ataUtc,
      log.durationMinutes,
      formatDur(log.durationMinutes),
      log.routeTag || '',
      log.routeString,
      sanitizeLegacyAiracText(log.remarks),
      log.archivedAt || log.createdAtUtc || log.ataUtc || '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return `\uFEFF${headers.join(',')}\r\n${rows.join('\r\n')}`;
}

/**
 * Strips legacy navigation-cycle phrases from older persisted snapshot remarks
 * so no visible legacy cycle text leaks into UI cards or exports.
 */
export function sanitizeLegacyAiracText(text?: string): string {
  if (!text) return '';
  return text
    .replace(/按当前\s*A[I]RAC\s*与/gi, '按实时')
    .replace(/current-A[I]RAC\s*/gi, '')
    .replace(/\bA[I]RAC\s*\d{4}\s*·?\s*/gi, '')
    .replace(/\bA[I]RAC\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
