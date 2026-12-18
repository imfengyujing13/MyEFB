import type { LocaleCode } from '../i18n/types';
import { decimateTrackPoints, type ParsedFlightPlan } from '../utils/flightPlanParser';

function strVal(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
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
    eteMinutes,
    schedOutUtc,
    routeString,
    remarksSummary: remarkParts.join(' · '),
    waypointCount: navlogFixes.length,
    trackPoints: decimateTrackPoints(rawTrack, 48),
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
