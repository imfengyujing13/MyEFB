import type { LocaleCode } from '../i18n/types';
import type { OfpBriefing, SimbriefUnits } from '../types/efb';
import { decimateTrackPoints, type ParsedFlightPlan } from '../utils/flightPlanParser';

function strVal(v: unknown): string {
  return typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
}

function formatWeightDisplay(rawVal: unknown, unit: string): string | undefined {
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  if (unit === 'LBS' || unit === 'LB') {
    return `${(num / 1000).toFixed(1)}K LBS`;
  }
  return `${(num / 1000).toFixed(1)}T`;
}

function formatWindComp(rawVal: unknown): string | undefined {
  const s = strVal(rawVal);
  if (!s) return undefined;
  const num = Number(s);
  if (Number.isFinite(num)) {
    if (num > 0) return `+${num} kt (TW)`;
    if (num < 0) return `${num} kt (HW)`;
    return '0 kt';
  }
  return s;
}

/**
 * Pure parser for SimBrief JSON OFP payloads (extracts route, fuel, timing & navlog trackPoints).
 */
export function parseSimbriefOfpJson(
  data: Record<string, any>,
  cleanIdentifier: string,
  locale: LocaleCode
): ParsedFlightPlan {
  const isZh = locale === 'zh-CN';
  const fetchStatus = strVal(data?.fetch?.status);
  if (fetchStatus && fetchStatus.toLowerCase() !== 'success') {
    throw new Error(
      isZh
        ? `SimBrief 未找到该账号的有效飞行计划：${fetchStatus}`
        : `SimBrief did not return a valid OFP: ${fetchStatus}`
    );
  }

  const depIcao = strVal(data?.origin?.icao_code).toUpperCase();
  const arrIcao = strVal(data?.destination?.icao_code).toUpperCase();
  if (!depIcao || !arrIcao) {
    throw new Error(
      isZh
        ? 'SimBrief 返回数据中缺少起降机场代码（ADEP/ADES）。'
        : 'SimBrief response is missing origin/destination ICAO codes.'
    );
  }

  const altObj = Array.isArray(data?.alternate) ? data.alternate[0] : data?.alternate;
  const altnIcao = strVal(altObj?.icao_code).toUpperCase() || undefined;
  const airacCycle = strVal(data?.params?.airac).toUpperCase() || undefined;

  const airlineIcao = strVal(data?.general?.icao_airline).toUpperCase();
  const fltNum = strVal(data?.general?.flight_number).toUpperCase();
  let rawFlightId: string | undefined;
  let flightNo: string | undefined;
  if (fltNum) {
    if (airlineIcao === 'CPA') {
      rawFlightId = `CPA${fltNum}`;
      flightNo = `CX${fltNum}`;
    } else if (airlineIcao) {
      rawFlightId = `${airlineIcao}${fltNum}`;
      flightNo = `${airlineIcao}${fltNum}`;
    } else {
      rawFlightId = fltNum;
      flightNo = fltNum;
    }
  }

  const rawRoute = strVal(data?.general?.route).toUpperCase();
  const routeString = rawRoute
    ? `${depIcao} ${rawRoute} ${arrIcao}`.replace(/\s+/g, ' ').trim()
    : `${depIcao} ${arrIcao}`;

  const cruiseAltFt = Number(data?.general?.initial_altitude) || undefined;
  const cruiseFl = cruiseAltFt ? `FL${Math.round(cruiseAltFt / 100)}` : undefined;

  const eteSec = Number(data?.times?.est_time_enroute);
  const eteMinutes =
    Number.isFinite(eteSec) && eteSec > 0 ? Math.round(eteSec / 60) : undefined;

  const schedOutSec = Number(data?.times?.sched_out);
  const schedOutUtc =
    Number.isFinite(schedOutSec) && schedOutSec > 0
      ? new Date(schedOutSec * 1000).toISOString()
      : undefined;

  const remarkParts: string[] = [];
  if (cruiseFl) remarkParts.push(cruiseFl);
  const blockKg = Number(data?.fuel?.plan_ramp);
  if (Number.isFinite(blockKg) && blockKg > 0) {
    remarkParts.push(`BLOCK ${(blockKg / 1000).toFixed(1)}T`);
  }
  const tripKg = Number(data?.fuel?.enroute_burn);
  if (Number.isFinite(tripKg) && tripKg > 0) {
    remarkParts.push(`TRIP ${(tripKg / 1000).toFixed(1)}T`);
  }
  const zfwKg = Number(data?.weights?.est_zfw);
  if (Number.isFinite(zfwKg) && zfwKg > 0) {
    remarkParts.push(`ZFW ${(zfwKg / 1000).toFixed(1)}T`);
  }
  const pax = strVal(data?.weights?.pax_count);
  if (pax) remarkParts.push(`PAX ${pax}`);
  const wDir = strVal(data?.general?.avg_wind_dir);
  const wSpd = strVal(data?.general?.avg_wind_spd);
  if (wDir && wSpd) remarkParts.push(`WIND ${wDir}/${wSpd}`);

  const navlogFixes = Array.isArray(data?.navlog?.fix) ? data.navlog.fix : [];
  const rawTrack: [number, number][] = [];

  const origLon = Number(data?.origin?.pos_long);
  const origLat = Number(data?.origin?.pos_lat);
  if (Number.isFinite(origLon) && Number.isFinite(origLat)) {
    rawTrack.push([origLon, origLat]);
  }

  for (const fix of navlogFixes) {
    const lon = Number(fix?.pos_long);
    const lat = Number(fix?.pos_lat);
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      rawTrack.push([lon, lat]);
    }
  }

  const destLon = Number(data?.destination?.pos_long);
  const destLat = Number(data?.destination?.pos_lat);
  if (Number.isFinite(destLon) && Number.isFinite(destLat)) {
    rawTrack.push([destLon, destLat]);
  }

  // Extract optional OFP Briefing snapshot from the same single JSON response (zero extra requests)
  const weightUnit = strVal(data?.params?.units).toUpperCase() || 'KGS';
  const airDistRaw = Number(data?.general?.air_distance);
  const airDistNm = Number.isFinite(airDistRaw) && airDistRaw > 0 ? Math.round(airDistRaw) : undefined;
  const rawAltnMetar = Array.isArray(data?.weather?.altn_metar)
    ? strVal(data.weather.altn_metar[0])
    : strVal(data?.weather?.altn_metar);

  const briefingCandidate: OfpBriefing = {
    originRwy: strVal(data?.origin?.plan_rwy).toUpperCase() || undefined,
    destRwy: strVal(data?.destination?.plan_rwy).toUpperCase() || undefined,
    cruiseFl,
    stepClimbs: strVal(data?.general?.stepclimb_string) || undefined,
    costIndex: strVal(data?.general?.costindex) || undefined,
    avgWindComp: formatWindComp(data?.general?.avg_wind_comp),
    airDistNm,
    blockFuel: formatWeightDisplay(data?.fuel?.plan_ramp, weightUnit),
    zfw: formatWeightDisplay(data?.weights?.est_zfw, weightUnit),
    tow: formatWeightDisplay(data?.weights?.est_tow, weightUnit),
    weightUnit,
    originMetar: strVal(data?.weather?.orig_metar) || undefined,
    destMetar: strVal(data?.weather?.dest_metar) || undefined,
    altnMetar: rawAltnMetar || undefined,
  };

  const hasBriefingData = Object.entries(briefingCandidate).some(
    ([k, v]) => k !== 'weightUnit' && v !== undefined && v !== ''
  );

  // Detect custom Saved Airframe Internal ID (e.g. '349674_1661382482154') for automatic learning
  const aircraftIcaoType = strVal(data?.aircraft?.icaocode).toUpperCase() || undefined;
  const aircraftReg = strVal(data?.aircraft?.reg).toUpperCase() || undefined;
  const rawInternalId =
    strVal(data?.aircraft?.internal_id) ||
    strVal(data?.params?.airframe) ||
    strVal(data?.aircraft?.airframe_id);
  const simbriefAirframeId =
    rawInternalId &&
    rawInternalId.toUpperCase() !== (aircraftIcaoType || '') &&
    rawInternalId.length >= 5
      ? rawInternalId
      : undefined;

  return {
    format: 'simbrief',
    fileName: `SimBrief (${cleanIdentifier})`,
    rawFlightId,
    flightNo,
    depIcao,
    arrIcao,
    altnIcao,
    airacCycle,
    cruiseAltFt,
    cruiseFl,
    depRunway: briefingCandidate.originRwy,
    arrRunway: briefingCandidate.destRwy,
    eteMinutes,
    schedOutUtc,
    routeString,
    remarksSummary: remarkParts.join(' · '),
    waypointCount: navlogFixes.length,
    trackPoints: decimateTrackPoints(rawTrack, 48),
    ofpBriefing: hasBriefingData ? briefingCandidate : undefined,
    simbriefAirframeId,
    aircraftIcaoType,
    aircraftReg,
  };
}

export interface SimbriefDispatchUrlParams {
  airlineIcao: string;
  flightNo: string;
  origIcao: string;
  destIcao: string;
  aircraftType: string;
  aircraftReg: string;
  aircraftAirframeId?: string;
  airframesByType?: Record<string, string>;
  units?: SimbriefUnits;
  pax?: number;
  cargoKg?: number;
  costIndex?: number;
  extraFuelMin?: number;
  extraFuelLabel?: string;
  etdUtc?: string;
  /** Omitted by default so SimBrief computes current-AIRAC wind-optimal route; passed only when user opts in */
  routeString?: string;
}

export interface SimbriefDispatchUrlResult {
  url: string;
  resolvedType: string;
  usedCustomAirframe: boolean;
  airframeSource: 'TAIL' | 'TYPE' | 'GENERIC';
  dateParam?: string;
  units: SimbriefUnits;
  cargoValueParam?: string;
}

const SIMBRIEF_MONTHS_UTC = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
] as const;

/**
 * Formats a UTC Date into SimBrief's official Dispatch URL `date` parameter (`DDMMMYY`, e.g. `22DEC26`).
 * Verified against Navigraph / SimBrief official custom dispatch URL specification.
 */
export function formatSimbriefUtcDate(dt: Date): string {
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  const mmm = SIMBRIEF_MONTHS_UTC[dt.getUTCMonth()];
  const yy = String(dt.getUTCFullYear()).slice(-2);
  return `${dd}${mmm}${yy}`;
}

export interface ParsedBulkAirframeEntry {
  registration: string;
  airframeId: string;
  inFleet: boolean;
}

/**
 * Parses multi-line user-pasted `REG=AIRFRAME_ID` or `REG AIRFRAME_ID` bindings for child-tail SimBrief Airframe setup.
 */
export function parseBulkAirframeBindings(
  rawText: string,
  knownRegs?: Set<string>
): { entries: ParsedBulkAirframeEntry[]; invalidLines: string[] } {
  const entries: ParsedBulkAirframeEntry[] = [];
  const invalidLines: string[] = [];
  const seen = new Map<string, ParsedBulkAirframeEntry>();

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const match = line.match(/^([A-Za-z0-9-]{3,10})\s*(?:=|:|,|\s+)\s*([A-Za-z0-9_-]{4,64})$/);
    if (!match) {
      invalidLines.push(line);
      continue;
    }
    const registration = match[1].toUpperCase();
    const airframeId = match[2].trim();
    const entry: ParsedBulkAirframeEntry = {
      registration,
      airframeId,
      inFleet: knownRegs ? knownRegs.has(registration) : true,
    };
    seen.set(registration, entry);
  }

  for (const val of seen.values()) {
    entries.push(val);
  }
  return { entries, invalidLines };
}

/**
 * Constructs a verified free public SimBrief custom dispatch URL.
 * Parameter verification notes (Navigraph / SimBrief official spec):
 * - `type`: accepts Saved Airframe Internal ID (strict priority: child reg ID -> parent type ID -> generic ICAO type)
 * - `date`: `DDMMMYY` in UTC (e.g. `22DEC26`) paired with `deph` (00-23) & `depm` (00-59)
 * - `units`: uppercase 'KGS' | 'LBS'
 * - `cargo`: metric TONNES when KGS (e.g. 12.4 for 12,400 kg), or THOUSANDS OF POUNDS when LBS
 * - `cruise=CI` + `civalue`: activates Cost Index profile
 * - `addedfuel` + `addedfuel_units=min` + optional `addedfuel_label`
 * - `route`: strictly omitted by default unless user explicitly opts to include a historical route
 */
export function buildSimbriefDispatchUrl(
  params: SimbriefDispatchUrlParams
): SimbriefDispatchUrlResult {
  const cleanType = (params.aircraftType || 'A359').trim().toUpperCase();
  const tailOverride = params.aircraftAirframeId?.trim();
  const typeBinding = params.airframesByType?.[cleanType]?.trim();
  const resolvedType = tailOverride || typeBinding || cleanType;
  const airframeSource: 'TAIL' | 'TYPE' | 'GENERIC' = tailOverride
    ? 'TAIL'
    : typeBinding
    ? 'TYPE'
    : 'GENERIC';
  const usedCustomAirframe = airframeSource !== 'GENERIC';

  const units: SimbriefUnits = params.units === 'LBS' ? 'LBS' : 'KGS';
  const fltDigits = params.flightNo.replace(/^[A-Z]+/i, '').trim() || '101';

  const qs = new URLSearchParams();
  qs.set('airline', (params.airlineIcao || 'CPA').trim().toUpperCase());
  qs.set('fltnum', fltDigits);
  qs.set('orig', params.origIcao.trim().toUpperCase());
  qs.set('dest', params.destIcao.trim().toUpperCase());
  qs.set('type', resolvedType);
  qs.set('reg', params.aircraftReg.trim().toUpperCase());
  qs.set('units', units);

  if (typeof params.pax === 'number' && Number.isFinite(params.pax) && params.pax >= 0) {
    qs.set('pax', String(Math.round(params.pax)));
  }

  let cargoValueParam: string | undefined;
  if (typeof params.cargoKg === 'number' && Number.isFinite(params.cargoKg) && params.cargoKg >= 0) {
    // SimBrief `cargo` expects metric tonnes (KGS) or thousands of pounds (LBS)
    const converted =
      units === 'LBS'
        ? (params.cargoKg * 2.20462262) / 1000
        : params.cargoKg / 1000;
    cargoValueParam = converted.toFixed(1);
    qs.set('cargo', cargoValueParam);
  }

  if (typeof params.costIndex === 'number' && Number.isFinite(params.costIndex) && params.costIndex > 0) {
    qs.set('cruise', 'CI');
    qs.set('civalue', String(Math.round(params.costIndex)));
  }

  if (
    typeof params.extraFuelMin === 'number' &&
    Number.isFinite(params.extraFuelMin) &&
    params.extraFuelMin > 0
  ) {
    qs.set('addedfuel', String(Math.round(params.extraFuelMin)));
    qs.set('addedfuel_units', 'min');
    const cleanLabel = (params.extraFuelLabel || '').trim().toUpperCase().replace(/[^A-Z0-9/_-]/g, '');
    if (cleanLabel) {
      qs.set('addedfuel_label', cleanLabel.slice(0, 12));
    }
  }

  let dateParam: string | undefined;
  if (params.etdUtc) {
    const dt = new Date(params.etdUtc);
    if (!Number.isNaN(dt.getTime())) {
      dateParam = formatSimbriefUtcDate(dt);
      qs.set('date', dateParam);
      qs.set('deph', String(dt.getUTCHours()).padStart(2, '0'));
      qs.set('depm', String(dt.getUTCMinutes()).padStart(2, '0'));
    }
  }

  if (params.routeString && params.routeString.trim()) {
    qs.set('route', params.routeString.trim());
  }

  return {
    url: `https://dispatch.simbrief.com/options/custom?${qs.toString()}`,
    resolvedType,
    usedCustomAirframe,
    airframeSource,
    dateParam,
    units,
    cargoValueParam,
  };
}

/**
 * Fetches the latest SimBrief OFP via SimBrief's free, keyless public JSON endpoint:
 * https://www.simbrief.com/api/xml.fetcher.php
 */
export async function fetchSimbriefLatestOfp(
  usernameOrId: string,
  locale: LocaleCode
): Promise<ParsedFlightPlan> {
  const clean = usernameOrId.trim();
  const isZh = locale === 'zh-CN';

  if (!clean) {
    throw new Error(
      isZh
        ? '请先输入您的 SimBrief Pilot ID 或用户名。'
        : 'Please enter your SimBrief Pilot ID or username first.'
    );
  }

  const param = /^\d+$/.test(clean)
    ? `userid=${encodeURIComponent(clean)}`
    : `username=${encodeURIComponent(clean)}`;
  const url = `https://www.simbrief.com/api/xml.fetcher.php?${param}&json=1`;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 12000);

  let data: Record<string, any>;
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    data = (await res.json()) as Record<string, any>;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('abort')) {
      throw new Error(
        isZh
          ? '连接 SimBrief 超时，请检查网络或改用本地拖入 .fpl/.pln 文件。'
          : 'SimBrief request timed out. Please check your network or drop a .fpl/.pln file.'
      );
    }
    throw new Error(
      isZh
        ? `无法在线拉取 SimBrief（可能受网络或跨域限制），建议改用本地拖入 .fpl/.pln 文件。(${msg})`
        : `Unable to fetch SimBrief online (network or CORS issue). You can still drop a local .fpl/.pln file. (${msg})`
    );
  } finally {
    window.clearTimeout(timeoutId);
  }

  return parseSimbriefOfpJson(data, clean, locale);
}
