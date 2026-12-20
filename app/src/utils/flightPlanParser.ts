import type { OfpBriefing, RoutePair, TripType } from '../types/efb';

export interface ParsedFlightPlan {
  format: 'fpl' | 'pln' | 'simbrief';
  fileName?: string;
  rawFlightId?: string; // e.g. 'CPA147'
  flightNo?: string; // e.g. 'CX147'
  depIcao: string;
  arrIcao: string;
  altnIcao?: string;
  airacCycle?: string;
  cruiseAltFt?: number;
  cruiseFl?: string; // e.g. 'FL350'
  depRunway?: string; // e.g. '07R'
  sid?: string;
  arrRunway?: string;
  star?: string;
  eteMinutes?: number;
  schedOutUtc?: string;
  routeString: string;
  remarksSummary: string;
  waypointCount: number;
  trackPoints?: [number, number][]; // Lightweight decimated [lon, lat] sequence (< 1.5 KB)
  ofpBriefing?: OfpBriefing; // Optional SimBrief OFP briefing snapshot
  simbriefAirframeId?: string; // Auto-detected custom SimBrief Saved Airframe Internal ID
  aircraftIcaoType?: string; // e.g. 'A359', 'A35K'
  aircraftReg?: string; // e.g. 'B-LXS'
}

export interface RouteMatchResult {
  route: RoutePair;
  tripType: TripType;
  matchedFlightNo: string;
}

interface RawSegmentPoint {
  ident: string;
  via: string; // 'ADEP' | 'ADES' | 'DRCT' | 'DCT' | airway code
}

/**
 * Compresses sequential waypoints sharing the same airway into standard ICAO Route String:
 * e.g. DALOL (DRCT), XEMEK (V642), SKATE (V642), NOMAN (V642), MUMOT (A461), AVMUP (A461)
 *   => "DALOL V642 NOMAN A461 AVMUP"
 */
function buildCompressedRouteString(
  depIcao: string,
  arrIcao: string,
  points: RawSegmentPoint[],
  sid?: string,
  star?: string
): string {
  const tokens: string[] = [depIcao];
  if (sid) tokens.push(sid);

  const enroute = points.filter(
    (p) => p.ident && p.ident !== depIcao && p.ident !== arrIcao && p.via !== 'ADEP' && p.via !== 'ADES'
  );

  let i = 0;
  while (i < enroute.length) {
    const curr = enroute[i];
    const via = curr.via.toUpperCase();

    if (!via || via === 'DRCT' || via === 'DCT') {
      // Direct waypoint
      if (tokens[tokens.length - 1] !== curr.ident) {
        if (i > 0 && tokens[tokens.length - 1] !== sid) {
          // Insert DCT only between enroute fixes when direct
          const prevVia = enroute[i - 1]?.via?.toUpperCase();
          if (prevVia && prevVia !== 'DRCT' && prevVia !== 'DCT') {
            tokens.push('DCT');
          }
        }
        tokens.push(curr.ident);
      }
      i += 1;
    } else {
      // Consume all consecutive points on the same airway
      let j = i;
      while (j + 1 < enroute.length && enroute[j + 1].via.toUpperCase() === via) {
        j += 1;
      }
      const exitFix = enroute[j].ident;
      tokens.push(via);
      tokens.push(exitFix);
      i = j + 1;
    }
  }

  if (star) tokens.push(star);
  tokens.push(arrIcao);

  return tokens.filter(Boolean).join(' ');
}

function normalizeCpaFlightNo(airline?: string, fltId?: string): { raw?: string; normalized?: string } {
  const cleanAirline = (airline || '').trim().toUpperCase();
  const cleanId = (fltId || '').trim().toUpperCase();
  if (!cleanId) return {};

  // Already has CX or CPA prefix
  if (cleanId.startsWith('CPA')) {
    return { raw: cleanId, normalized: `CX${cleanId.slice(3)}` };
  }
  if (cleanId.startsWith('CX')) {
    return { raw: cleanId, normalized: cleanId };
  }

  if (cleanAirline === 'CPA' || cleanAirline === 'CX') {
    return {
      raw: `${cleanAirline}${cleanId}`,
      normalized: `CX${cleanId}`,
    };
  }

  if (cleanAirline) {
    return {
      raw: `${cleanAirline}${cleanId}`,
      normalized: `${cleanAirline}${cleanId}`,
    };
  }

  return { raw: cleanId, normalized: cleanId };
}

function formatRunway(numStr?: string, designator?: string): string | undefined {
  if (!numStr) return undefined;
  const num = numStr.trim().padStart(2, '0');
  const des = (designator || '').trim().toUpperCase();
  const suffix =
    des === 'RIGHT' || des === 'R'
      ? 'R'
      : des === 'LEFT' || des === 'L'
      ? 'L'
      : des === 'CENTER' || des === 'CENTRE' || des === 'C'
      ? 'C'
      : '';
  return `${num}${suffix}`;
}

function extractXmlTag(block: string, tag: string): string | undefined {
  const regex = new RegExp(`<${tag}>\\s*([^<]+?)\\s*</${tag}>`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : undefined;
}

/**
 * Validates, deduplicates, rounds (to 3 decimals), and decimates a [lon, lat] sequence
 * to at most `maxPoints` (default 48) so serialized size stays well under 1.5 KB,
 * always preserving the first (origin) and last (destination) coordinates.
 */
export function decimateTrackPoints(
  rawPoints: [number, number][],
  maxPoints = 48
): [number, number][] | undefined {
  const cleaned: [number, number][] = [];
  for (const pt of rawPoints) {
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (
      !Number.isFinite(lon) ||
      !Number.isFinite(lat) ||
      lon < -180 ||
      lon > 180 ||
      lat < -90 ||
      lat > 90
    ) {
      continue;
    }
    const rLon = Math.round(lon * 1000) / 1000;
    const rLat = Math.round(lat * 1000) / 1000;
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.abs(prev[0] - rLon) < 0.002 && Math.abs(prev[1] - rLat) < 0.002) {
      continue;
    }
    cleaned.push([rLon, rLat]);
  }

  if (cleaned.length < 2) return undefined;
  if (cleaned.length <= maxPoints) return cleaned;

  const result: [number, number][] = [cleaned[0]];
  const innerTarget = maxPoints - 2;
  const lastIdx = cleaned.length - 1;
  for (let i = 1; i <= innerTarget; i += 1) {
    const idx = Math.round((i * lastIdx) / (maxPoints - 1));
    const pt = cleaned[Math.min(lastIdx - 1, Math.max(1, idx))];
    const prev = result[result.length - 1];
    if (prev[0] !== pt[0] || prev[1] !== pt[1]) {
      result.push(pt);
    }
  }
  const lastPt = cleaned[lastIdx];
  const prev = result[result.length - 1];
  if (prev[0] !== lastPt[0] || prev[1] !== lastPt[1]) {
    result.push(lastPt);
  }
  return result.length >= 2 ? result : undefined;
}

/**
 * Parses MSFS `.pln` DMS WorldPosition / DepartureLLA / DestinationLLA strings:
 * e.g. `N22° 18' 32.00",E113° 54' 53.00",+000028.00` -> `[113.915, 22.309]`
 */
function parsePlnWorldPosition(posStr?: string): [number, number] | null {
  if (!posStr) return null;
  const dmsRegex =
    /([NS])\s*(\d+(?:\.\d+)?)°\s*(\d+(?:\.\d+)?)'\s*(\d+(?:\.\d+)?)"?\s*,\s*([EW])\s*(\d+(?:\.\d+)?)°\s*(\d+(?:\.\d+)?)'\s*(\d+(?:\.\d+)?)"?/i;
  const m = posStr.match(dmsRegex);
  if (!m) return null;
  const latDeg = Number(m[2]) + Number(m[3]) / 60 + Number(m[4]) / 3600;
  const lat = m[1].toUpperCase() === 'S' ? -latDeg : latDeg;
  const lonDeg = Number(m[6]) + Number(m[7]) / 60 + Number(m[8]) / 3600;
  const lon = m[5].toUpperCase() === 'W' ? -lonDeg : lonDeg;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return [lon, lat];
}

/**
 * Parses SimBrief / iniBuilds `.fpl` text format
 */
export function parseFplContent(content: string, fileName?: string): ParsedFlightPlan {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const meta: Record<string, string> = {};
  const points: RawSegmentPoint[] = [];
  const rawCoords: [number, number][] = [];

  for (const line of lines) {
    // Waypoint lines start with a numeric type code (1, 3, 11, etc.), optionally followed by lat & lon
    const wpMatch = line.match(
      /^\d+\s+([A-Z0-9]{2,8})\s+([A-Z0-9]{2,10})\s+[-0-9.]+(?:\s+([-0-9.]+)\s+([-0-9.]+))?/i
    );
    if (wpMatch) {
      points.push({
        ident: wpMatch[1].toUpperCase(),
        via: wpMatch[2].toUpperCase(),
      });
      if (wpMatch[3] !== undefined && wpMatch[4] !== undefined) {
        const lat = Number(wpMatch[3]);
        const lon = Number(wpMatch[4]);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          rawCoords.push([lon, lat]);
        }
      }
      continue;
    }

    // Header key-value line: KEY VALUE
    const kvMatch = line.match(/^([A-Z0-9_]+)\s+(.+)$/i);
    if (kvMatch) {
      meta[kvMatch[1].toUpperCase()] = kvMatch[2].trim();
    }
  }

  const depIcao = (meta.ADEP || points.find((p) => p.via === 'ADEP')?.ident || '').toUpperCase();
  const arrIcao = (meta.ADES || points.find((p) => p.via === 'ADES')?.ident || '').toUpperCase();
  if (!depIcao || !arrIcao) {
    throw new Error('无法从 .fpl 文件中识别起飞机场 (ADEP) 或到达机场 (ADES)。');
  }

  const altnIcao = meta.ALTN ? meta.ALTN.toUpperCase() : undefined;
  const airacCycle = meta.CYCLE ? meta.CYCLE.toUpperCase() : undefined;
  const cruiseAltFt = meta.CRUISE ? Number(meta.CRUISE) : undefined;
  const cruiseFl =
    cruiseAltFt && !Number.isNaN(cruiseAltFt)
      ? `FL${Math.round(cruiseAltFt / 100)}`
      : undefined;

  const { raw: rawFlightId, normalized: flightNo } = normalizeCpaFlightNo(
    meta.AIRLINE,
    meta.FLTID
  );

  const routeString = buildCompressedRouteString(depIcao, arrIcao, points);

  // Build readable fuel / payload / wind summary for remarks
  const remarkParts: string[] = [];
  if (cruiseFl) remarkParts.push(cruiseFl);
  if (meta.BLOCK) {
    const blockTons = (Number(meta.BLOCK) / 1000).toFixed(1);
    remarkParts.push(`BLOCK ${blockTons}T`);
  }
  if (meta.TRIP) {
    const tripTons = (Number(meta.TRIP) / 1000).toFixed(1);
    remarkParts.push(`TRIP ${tripTons}T`);
  }
  if (meta.ZFW) {
    const zfwTons = (Number(meta.ZFW) / 1000).toFixed(1);
    remarkParts.push(`ZFW ${zfwTons}T`);
  }
  if (meta.PAXNBR) remarkParts.push(`PAX ${meta.PAXNBR}`);
  if (meta.CRUISEWIND) remarkParts.push(`WIND ${meta.CRUISEWIND}`);

  return {
    format: 'fpl',
    fileName,
    rawFlightId,
    flightNo,
    depIcao,
    arrIcao,
    altnIcao,
    airacCycle,
    cruiseAltFt,
    cruiseFl,
    routeString,
    remarksSummary: remarkParts.join(' · '),
    waypointCount: points.length,
    trackPoints: decimateTrackPoints(rawCoords, 48),
  };
}

/**
 * Parses MSFS 2020 / MSFS 2024 XML `.pln` format
 */
export function parsePlnContent(content: string, fileName?: string): ParsedFlightPlan {
  if (!content.includes('<FlightPlan.FlightPlan') && !content.includes('<DepartureID>')) {
    throw new Error('未识别到有效的 MSFS .pln XML 飞行计划结构。');
  }

  const depIcao = (extractXmlTag(content, 'DepartureID') || '').toUpperCase();
  const arrIcao = (extractXmlTag(content, 'DestinationID') || '').toUpperCase();
  if (!depIcao || !arrIcao) {
    throw new Error('无法从 .pln 文件中识别 DepartureID 或 DestinationID。');
  }

  const cruiseRaw = extractXmlTag(content, 'CruisingAlt');
  const cruiseAltFt = cruiseRaw ? Number(cruiseRaw) : undefined;
  const cruiseFl =
    cruiseAltFt && !Number.isNaN(cruiseAltFt)
      ? `FL${Math.round(cruiseAltFt / 100)}`
      : undefined;

  // Departure details
  const depBlock = content.match(/<DepartureDetails>[\s\S]*?<\/DepartureDetails>/i)?.[0] || '';
  const depRunway = formatRunway(
    extractXmlTag(depBlock, 'RunwayNumberFP'),
    extractXmlTag(depBlock, 'RunwayDesignatorFP')
  );
  const sid = extractXmlTag(depBlock, 'DepartureFP')?.toUpperCase();

  // Arrival details
  const arrBlock = content.match(/<ArrivalDetails>[\s\S]*?<\/ArrivalDetails>/i)?.[0] || '';
  const arrRunway = formatRunway(
    extractXmlTag(arrBlock, 'RunwayNumberFP'),
    extractXmlTag(arrBlock, 'RunwayDesignatorFP')
  );
  const star = extractXmlTag(arrBlock, 'ArrivalFP')?.toUpperCase();

  // Waypoints & optional embedded coordinates (MSFS 2020 includes WorldPosition; MSFS 2024 may omit)
  const wpBlocks = content.match(/<ATCWaypoint[\s\S]*?<\/ATCWaypoint>/gi) || [];
  const points: RawSegmentPoint[] = [];
  const rawCoords: [number, number][] = [];

  const depLla = parsePlnWorldPosition(extractXmlTag(content, 'DepartureLLA'));
  if (depLla) rawCoords.push(depLla);

  for (const wp of wpBlocks) {
    const ident = extractXmlTag(wp, 'ICAOIdent')?.toUpperCase();
    const airway = extractXmlTag(wp, 'ATCAirway')?.toUpperCase() || 'DRCT';
    if (ident) {
      points.push({ ident, via: airway });
    }
    const wpPos = parsePlnWorldPosition(extractXmlTag(wp, 'WorldPosition'));
    if (wpPos) {
      rawCoords.push(wpPos);
    }
  }

  const destLla = parsePlnWorldPosition(extractXmlTag(content, 'DestinationLLA'));
  if (destLla) rawCoords.push(destLla);

  const routeString = buildCompressedRouteString(depIcao, arrIcao, points, sid, star);

  const remarkParts: string[] = [];
  if (cruiseFl) remarkParts.push(cruiseFl);
  if (depRunway) remarkParts.push(`DEP RWY ${depRunway}`);
  if (sid) remarkParts.push(`SID ${sid}`);
  if (arrRunway) remarkParts.push(`ARR RWY ${arrRunway}`);
  if (star) remarkParts.push(`STAR ${star}`);

  return {
    format: 'pln',
    fileName,
    depIcao,
    arrIcao,
    cruiseAltFt,
    cruiseFl,
    depRunway,
    sid,
    arrRunway,
    star,
    routeString,
    remarksSummary: remarkParts.join(' · '),
    waypointCount: points.length,
    trackPoints: decimateTrackPoints(rawCoords, 48),
  };
}

/**
 * Auto-detects `.fpl` or `.pln` format and parses into a unified ParsedFlightPlan
 */
export function parseFlightPlanText(content: string, fileName?: string): ParsedFlightPlan {
  const trimmed = content.trim();
  const lowerName = (fileName || '').toLowerCase();

  if (lowerName.endsWith('.pln') || trimmed.startsWith('<?xml') || trimmed.includes('<FlightPlan.FlightPlan')) {
    return parsePlnContent(trimmed, fileName);
  }
  return parseFplContent(trimmed, fileName);
}

/**
 * Matches parsed ADEP/ADES against the 33-pair CX route catalog
 */
export function matchRouteFromCatalog(
  depIcao: string,
  arrIcao: string,
  routes: RoutePair[]
): RouteMatchResult | null {
  const dep = depIcao.trim().toUpperCase();
  const arr = arrIcao.trim().toUpperCase();

  const outbound = routes.find((r) => r.hubIcao === dep && r.destIcao === arr);
  if (outbound) {
    return {
      route: outbound,
      tripType: 'ROUND_TRIP',
      matchedFlightNo: outbound.outboundFlightNo,
    };
  }

  const inbound = routes.find((r) => r.destIcao === dep && r.hubIcao === arr);
  if (inbound) {
    return {
      route: inbound,
      tripType: 'ONE_WAY_IN',
      matchedFlightNo: inbound.inboundFlightNo,
    };
  }

  return null;
}
