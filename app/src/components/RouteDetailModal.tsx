import React, { useMemo, useState } from 'react';
import { geoGraticule10 } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import worldAtlas from 'world-atlas/countries-110m.json';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  Clock,
  Compass,
  Copy,
  Globe2,
  MapPin,
  Navigation,
  Send,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  AirportMeta,
  FlightLogEntry,
  PilotProfile,
  RoutePair,
  TripType,
} from '../types/efb';
import { inferTierFromFlightNumber } from '../utils/flightNumberGuard';
import { buildLocalizedRouteMapGeometry } from '../utils/localMapProjection';
import {
  getDestinationTier,
  getDestinationTierMeta,
  getTierEconomicMeta,
} from '../utils/occScheduler';
import {
  calculateGreatCircleNm,
  formatDurationMinutes,
  formatUtcZulu,
  getActiveClockIso,
  getAirportLocalParts,
  resolveAirportMeta,
} from '../utils/timeUtils';
import { RouteTokenDisplay } from './RouteTokenDisplay';

const LAND_GEO = (() => {
  const topo = worldAtlas as unknown as Topology<{ countries: GeometryCollection }>;
  return feature(topo, topo.objects.countries);
})();

const GRATICULE_GEO = geoGraticule10();

const MAP_W = 640;
const MAP_H = 290;

export type RouteDetailModalProps =
  | {
      mode: 'route';
      route: RoutePair;
      initialDirection?: 'outbound' | 'inbound';
      logs: FlightLogEntry[];
      profile: PilotProfile;
      customAirports: Record<string, AirportMeta>;
      onClose: () => void;
      onDispatchRoute: (route: RoutePair, tripType: TripType) => void;
    }
  | {
      mode: 'log';
      log: FlightLogEntry;
      profile: PilotProfile;
      customAirports: Record<string, AirportMeta>;
      onClose: () => void;
    };

export const RouteDetailModal: React.FC<RouteDetailModalProps> = (props) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const [copiedRoute, setCopiedRoute] = useState(false);

  const [routeDirection, setRouteDirection] = useState<'outbound' | 'inbound'>(
    props.mode === 'route' ? props.initialDirection || 'outbound' : 'outbound'
  );

  const nowIso = getActiveClockIso(props.profile);

  // Resolve origin, destination, flightNo, trackPoints, and metadata for both modes
  const resolved = useMemo(() => {
    if (props.mode === 'log') {
      const { log, customAirports } = props;
      const depMeta = resolveAirportMeta(log.depIcao, customAirports);
      const arrMeta = resolveAirportMeta(log.arrIcao, customAirports);
      const gcNm =
        calculateGreatCircleNm(log.depIcao, log.arrIcao, customAirports) || undefined;
      return {
        depIcao: log.depIcao,
        arrIcao: log.arrIcao,
        depMeta,
        arrMeta,
        flightNo: log.flightNo,
        trackPoints: log.trackPoints,
        distanceNm: gcNm,
        historicalLogsForPair: [] as FlightLogEntry[],
      };
    }

    const { route, logs, customAirports } = props;
    const isInbound = routeDirection === 'inbound';
    const depIcao = isInbound ? route.destIcao : route.hubIcao;
    const arrIcao = isInbound ? route.hubIcao : route.destIcao;
    const depMeta = resolveAirportMeta(depIcao, customAirports);
    const arrMeta = resolveAirportMeta(arrIcao, customAirports);
    const flightNo = isInbound ? route.inboundFlightNo : route.outboundFlightNo;

    // Look for historical logs matching this route pair (either direction, preferring same direction for track)
    const matchingLogs = logs.filter(
      (l) =>
        (l.depIcao.toUpperCase() === route.hubIcao.toUpperCase() &&
          l.arrIcao.toUpperCase() === route.destIcao.toUpperCase()) ||
        (l.depIcao.toUpperCase() === route.destIcao.toUpperCase() &&
          l.arrIcao.toUpperCase() === route.hubIcao.toUpperCase())
    );
    const sameDirTrackLog = matchingLogs.find(
      (l) =>
        l.depIcao.toUpperCase() === depIcao.toUpperCase() &&
        l.arrIcao.toUpperCase() === arrIcao.toUpperCase() &&
        l.trackPoints &&
        l.trackPoints.length >= 2
    );
    const anyTrackLog =
      sameDirTrackLog || matchingLogs.find((l) => l.trackPoints && l.trackPoints.length >= 2);

    return {
      depIcao,
      arrIcao,
      depMeta,
      arrMeta,
      flightNo,
      trackPoints: anyTrackLog?.trackPoints,
      distanceNm:
        route.distanceNm ||
        calculateGreatCircleNm(depIcao, arrIcao, customAirports) ||
        undefined,
      historicalLogsForPair: matchingLogs,
    };
  }, [props, routeDirection]);

  // Compute localized 2D map geometry (centered on spherical midpoint, antimeridian/polar-safe)
  const mapGeom = useMemo(() => {
    const depLon = resolved.depMeta.lon;
    const depLat = resolved.depMeta.lat;
    const arrLon = resolved.arrMeta.lon;
    const arrLat = resolved.arrMeta.lat;
    if (
      depLon === undefined ||
      depLat === undefined ||
      arrLon === undefined ||
      arrLat === undefined
    ) {
      return null;
    }
    return buildLocalizedRouteMapGeometry({
      originCoord: [depLon, depLat],
      destCoord: [arrLon, arrLat],
      trackPoints: resolved.trackPoints,
      avoidRussianAirspace: props.profile.avoidRussianAirspace !== false,
      width: MAP_W,
      height: MAP_H,
      padding: 40,
    });
  }, [resolved, props.profile.avoidRussianAirspace]);

  const landPathD = useMemo(() => {
    if (!mapGeom) return '';
    return mapGeom.pathGenerator(LAND_GEO) || '';
  }, [mapGeom]);

  const graticulePathD = useMemo(() => {
    if (!mapGeom) return '';
    return mapGeom.pathGenerator(GRATICULE_GEO) || '';
  }, [mapGeom]);

  const depLocalNow = getAirportLocalParts(
    new Date(nowIso),
    resolved.depIcao,
    props.customAirports
  );
  const arrLocalNow = getAirportLocalParts(
    new Date(nowIso),
    resolved.arrIcao,
    props.customAirports
  );

  const handleCopy = async (text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text.trim());
      setCopiedRoute(true);
      window.setTimeout(() => setCopiedRoute(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[92dvh] rounded-t-2xl sm:rounded-2xl bg-[#0F172A] border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#111827] border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-mono text-sm sm:text-base font-bold px-2.5 py-0.5 rounded-md bg-[#006564]/45 text-[#38BDF8] border border-[#006564] whitespace-nowrap">
              {resolved.flightNo}
            </span>
            <div className="font-mono text-base sm:text-lg font-bold text-white flex items-center gap-1.5 whitespace-nowrap">
              <span>{resolved.depIcao}</span>
              <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-[#38BDF8]">{resolved.arrIcao}</span>
            </div>
            <span className="text-xs text-slate-400 truncate">
              {resolved.depMeta.city} → {resolved.arrMeta.city}
            </span>
          </div>

          <button
            type="button"
            onClick={props.onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Direction Toggle for Blueprint Mode */}
          {props.mode === 'route' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl bg-[#0B0F19] border border-slate-800 p-1 text-xs font-mono">
                <button
                  type="button"
                  onClick={() => setRouteDirection('outbound')}
                  className={`px-3 py-1 rounded-lg font-semibold transition whitespace-nowrap ${
                    routeDirection === 'outbound'
                      ? 'bg-[#006564] text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {props.route.outboundFlightNo} ({props.route.hubIcao}→{props.route.destIcao})
                </button>
                <button
                  type="button"
                  onClick={() => setRouteDirection('inbound')}
                  className={`px-3 py-1 rounded-lg font-semibold transition whitespace-nowrap ${
                    routeDirection === 'inbound'
                      ? 'bg-[#006564] text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {props.route.inboundFlightNo} ({props.route.destIcao}→{props.route.hubIcao})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {mapGeom?.isBypass && !mapGeom.isRealTrack && (
                  <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35 whitespace-nowrap">
                    {isZh ? mapGeom.corridorLabelZh : mapGeom.corridorLabelEn}
                  </span>
                )}
                {(() => {
                  const fTier =
                    props.route.flightTier ||
                    inferTierFromFlightNumber(props.route.outboundFlightNo);
                  const fMeta = getTierEconomicMeta(fTier);
                  const dTier = getDestinationTier(
                    props.route.destIcao,
                    props.route.destinationTier
                  );
                  const dMeta = getDestinationTierMeta(dTier);
                  return (
                    <>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-[#006564]/30 text-emerald-200 border border-[#008987]/50 whitespace-nowrap">
                        {isZh ? fMeta.shortZh : fMeta.shortEn}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap">
                        {isZh ? dMeta.labelZh : dMeta.labelEn}
                      </span>
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Localized 2D Adaptive Map Canvas */}
          <div className="rounded-xl overflow-hidden border border-slate-800 bg-[#0C2340] relative">
            {mapGeom ? (
              <svg
                viewBox={`0 0 ${MAP_W} ${MAP_H}`}
                className="w-full h-auto block select-none"
                role="img"
                aria-label={`${resolved.depIcao} to ${resolved.arrIcao} 2D Route Map`}
              >
                <rect width={MAP_W} height={MAP_H} fill="#0C2340" />
                {graticulePathD && (
                  <path
                    d={graticulePathD}
                    fill="none"
                    stroke="#1E3A5F"
                    strokeWidth={0.5}
                    strokeOpacity={0.45}
                  />
                )}
                {landPathD && (
                  <path
                    d={landPathD}
                    fill="#1E5631"
                    stroke="#2E7D4F"
                    strokeWidth={0.7}
                  />
                )}

                {/* Route Glow & Line */}
                {mapGeom.routePathD && (
                  <>
                    <path
                      d={mapGeom.routePathD}
                      fill="none"
                      stroke={mapGeom.isRealTrack ? '#10B981' : '#38BDF8'}
                      strokeWidth={5}
                      strokeOpacity={0.2}
                      strokeLinecap="round"
                    />
                    <path
                      d={mapGeom.routePathD}
                      fill="none"
                      stroke={mapGeom.isRealTrack ? '#10B981' : '#38BDF8'}
                      strokeWidth={2.2}
                      strokeDasharray={mapGeom.isRealTrack ? undefined : '6 4'}
                      strokeLinecap="round"
                    />
                  </>
                )}

                {/* Key Intermediate Waypoint Dots */}
                {mapGeom.waypointScreens.map((wp, idx) => (
                  <circle
                    key={idx}
                    cx={wp.screen[0]}
                    cy={wp.screen[1]}
                    r={2.4}
                    fill={mapGeom.isRealTrack ? '#6EE7B7' : '#BAE6FD'}
                    stroke="#0C2340"
                    strokeWidth={0.8}
                  />
                ))}

                {/* Origin Marker */}
                {mapGeom.originScreen && (
                  <g>
                    <circle
                      cx={mapGeom.originScreen[0]}
                      cy={mapGeom.originScreen[1]}
                      r={7}
                      fill="#10B981"
                      fillOpacity={0.22}
                    />
                    <circle
                      cx={mapGeom.originScreen[0]}
                      cy={mapGeom.originScreen[1]}
                      r={4}
                      fill="#10B981"
                      stroke="#FFFFFF"
                      strokeWidth={1.3}
                    />
                    <text
                      x={mapGeom.originScreen[0]}
                      y={mapGeom.originScreen[1] - 11}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="11"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fontWeight="700"
                      style={{ paintOrder: 'stroke', stroke: '#0C2340', strokeWidth: 3 }}
                    >
                      {resolved.depIcao}
                    </text>
                  </g>
                )}

                {/* Destination Marker */}
                {mapGeom.destScreen && (
                  <g>
                    <circle
                      cx={mapGeom.destScreen[0]}
                      cy={mapGeom.destScreen[1]}
                      r={7}
                      fill="#38BDF8"
                      fillOpacity={0.24}
                    />
                    <circle
                      cx={mapGeom.destScreen[0]}
                      cy={mapGeom.destScreen[1]}
                      r={4}
                      fill="#38BDF8"
                      stroke="#FFFFFF"
                      strokeWidth={1.3}
                    />
                    <text
                      x={mapGeom.destScreen[0]}
                      y={mapGeom.destScreen[1] - 11}
                      textAnchor="middle"
                      fill="#38BDF8"
                      fontSize="11"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fontWeight="700"
                      style={{ paintOrder: 'stroke', stroke: '#0C2340', strokeWidth: 3 }}
                    >
                      {resolved.arrIcao}
                    </text>
                  </g>
                )}
              </svg>
            ) : (
              <div className="h-[220px] flex items-center justify-center text-xs text-slate-400">
                {isZh ? '暂无起降机场经纬度坐标' : 'Airport coordinates unavailable'}
              </div>
            )}

            {/* Compact Map Overlay Badges */}
            {mapGeom && (
              <div className="absolute bottom-2 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
                <span className="px-2 py-0.5 rounded bg-[#0B0F19]/85 border border-slate-700/80 font-mono text-[10px] text-slate-200">
                  {mapGeom.isRealTrack
                    ? t.routeDetail.realTrackBadge
                    : t.routeDetail.greatCircleBadge}
                </span>
                <span className="px-2 py-0.5 rounded bg-[#0B0F19]/85 border border-slate-700/80 font-mono text-[10px] text-[#38BDF8]">
                  {resolved.distanceNm ? `${resolved.distanceNm.toLocaleString()} NM` : '-- NM'} ·{' '}
                  HDG {String(mapGeom.initialBearingDeg).padStart(3, '0')}°T
                </span>
              </div>
            )}
          </div>

          {/* MODE 1: ROUTE BLUEPRINT INSTRUMENTATION GRID */}
          {props.mode === 'route' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-[#111827] border border-slate-800 p-3">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Navigation className="w-3 h-3 text-[#38BDF8]" />
                    <span>{t.routeDetail.greatCircleDist}</span>
                  </div>
                  <div className="font-mono text-sm font-bold text-white mt-1">
                    {props.route.distanceDisplay}
                  </div>
                </div>

                <div className="rounded-xl bg-[#111827] border border-slate-800 p-3">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-emerald-400" />
                    <span>{t.routeDetail.estFlightBlock}</span>
                  </div>
                  <div className="font-mono text-sm font-bold text-emerald-300 mt-1">
                    {props.route.estFlightTimeDisplay}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">
                    Block ~{formatDurationMinutes(props.route.estMinutes + 30)}
                  </div>
                </div>

                <div className="rounded-xl bg-[#111827] border border-slate-800 p-3">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Globe2 className="w-3 h-3 text-[#38BDF8]" />
                    <span className="whitespace-nowrap">{resolved.depIcao} LT</span>
                  </div>
                  <div className="font-mono text-sm font-bold text-white mt-1 whitespace-nowrap">
                    {depLocalNow.timeShort}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                    {depLocalNow.dateStr} ({depLocalNow.offsetLabel})
                  </div>
                </div>

                <div className="rounded-xl bg-[#111827] border border-slate-800 p-3">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Globe2 className="w-3 h-3 text-amber-400" />
                    <span className="whitespace-nowrap">{resolved.arrIcao} LT</span>
                  </div>
                  <div className="font-mono text-sm font-bold text-[#38BDF8] mt-1 whitespace-nowrap">
                    {arrLocalNow.timeShort}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                    {arrLocalNow.dateStr} ({arrLocalNow.offsetLabel})
                  </div>
                </div>
              </div>

              {props.route.opsRestriction && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{props.route.opsRestriction}</span>
                </div>
              )}

              <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-slate-300">
                  <Compass className="w-4 h-4 text-[#38BDF8] shrink-0" />
                  <span>
                    {t.routeDetail.historySummary}:{' '}
                    <strong className="font-mono text-white">
                      {resolved.historicalLogsForPair.length}
                    </strong>{' '}
                    {isZh ? '条历史执飞记录' : 'logged flights'}
                  </span>
                </div>
                {props.route.notes && (
                  <span className="text-[11px] text-slate-400">{props.route.notes}</span>
                )}
              </div>
            </div>
          )}

          {/* MODE 2: LOGBOOK HISTORICAL DETAIL INSTRUMENTATION */}
          {props.mode === 'log' && (
            <div className="space-y-3">
              {/* Prominent 24h ATD / Duration / ATA Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-7 gap-3 rounded-xl bg-[#111827] border border-slate-800 p-3.5 items-center">
                <div className="sm:col-span-3">
                  <div className="text-[10px] text-slate-400 font-mono">
                    DEP · {props.log.depIcao} ({resolved.depMeta.city})
                  </div>
                  <div className="font-mono text-base font-bold text-[#38BDF8] mt-0.5 whitespace-nowrap">
                    ATD {formatUtcZulu(props.log.atdUtc)}
                  </div>
                  <div className="font-mono text-xs text-slate-300 whitespace-nowrap">
                    {(() => {
                      const p = getAirportLocalParts(
                        new Date(props.log.atdUtc),
                        props.log.depIcao,
                        props.customAirports
                      );
                      return `${p.dateStr} ${p.timeShort} LT (${p.offsetLabel})`;
                    })()}
                  </div>
                </div>

                <div className="sm:col-span-1 flex sm:flex-col items-center justify-between sm:justify-center gap-1 py-1.5 sm:py-0 border-y sm:border-y-0 border-slate-800">
                  <span className="font-mono text-lg font-extrabold text-emerald-400 whitespace-nowrap">
                    {formatDurationMinutes(props.log.durationMinutes)}
                  </span>
                  <ArrowLeftRight className="w-3.5 h-3.5 text-slate-500 hidden sm:block" />
                </div>

                <div className="sm:col-span-3 sm:text-right">
                  <div className="text-[10px] text-slate-400 font-mono">
                    ARR · {props.log.arrIcao} ({resolved.arrMeta.city})
                  </div>
                  <div className="font-mono text-base font-bold text-emerald-300 mt-0.5 whitespace-nowrap">
                    ATA {formatUtcZulu(props.log.ataUtc)}
                  </div>
                  <div className="font-mono text-xs text-slate-300 whitespace-nowrap">
                    {(() => {
                      const p = getAirportLocalParts(
                        new Date(props.log.ataUtc),
                        props.log.arrIcao,
                        props.customAirports
                      );
                      return `${p.dateStr} ${p.timeShort} LT (${p.offsetLabel})`;
                    })()}
                  </div>
                </div>
              </div>

              {/* Meta Chips */}
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-lg bg-[#111827] border border-slate-800 text-white whitespace-nowrap">
                  {props.log.aircraftReg} · {props.log.aircraftType}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-lg border whitespace-nowrap ${
                    props.log.crewRole === 'DEADHEAD'
                      ? 'bg-purple-500/15 text-purple-300 border-purple-500/35'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                  }`}
                >
                  {props.log.crewRole === 'DEADHEAD' ? 'DEADHEAD' : 'PIC'}
                </span>
                {props.log.altnIcao && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                    ALTN {props.log.altnIcao}
                  </span>
                )}
                {props.log.routeTag && (
                  <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 font-sans whitespace-nowrap">
                    {props.log.routeTag}
                  </span>
                )}
              </div>

              {/* Full Route String with Copy */}
              <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                    ROUTE STRING
                  </span>
                  {props.log.routeString && (
                    <button
                      type="button"
                      onClick={() => handleCopy(props.log.routeString)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition"
                    >
                      {copiedRoute ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-300">{t.dispatch.copiedShort}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#38BDF8]" />
                          <span>{t.dispatch.copyRouteBtn}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                {props.log.routeString ? (
                  <div className="rounded-lg bg-[#0B0F19] border border-slate-800 p-2.5 font-mono text-xs text-slate-200">
                    <RouteTokenDisplay routeString={props.log.routeString} />
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 italic">
                    {isZh ? '未记录航路字符串' : 'No route string recorded'}
                  </div>
                )}
                {props.log.remarks && (
                  <div className="text-xs text-slate-300 pt-1 border-t border-slate-800/80 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                    <span>{props.log.remarks}</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-[#111827] border-t border-slate-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={props.onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition"
          >
            {isZh ? '关闭' : 'Close'}
          </button>
          {props.mode === 'route' && (
            <button
              type="button"
              onClick={() => {
                props.onDispatchRoute(
                  props.route,
                  routeDirection === 'inbound' ? 'ONE_WAY_IN' : 'ROUND_TRIP'
                );
                props.onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 transition"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t.routeDetail.dispatchThisRouteBtn}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
