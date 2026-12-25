import React, { useMemo, useState } from 'react';
import { type GeoPermissibleObjects } from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  Check,
  Clock,
  History,
  MapPin,
  Plane,
  Radio,
  Save,
  Send,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  DispatchTask,
  PilotProfile,
} from '../types/efb';
import { formatUtcHhMmZ } from '../utils/flightOpsUtils';
import { AircraftLiveSnapshot, AircraftUpcomingFlight } from '../utils/livingFleetEngine';
import {
  buildLocalizedAirportMapGeometry,
  buildLocalizedRouteMapGeometry,
} from '../utils/localMapProjection';
import { computeSafeHeadingDeg, sampleAndSplitPolyline } from '../utils/mapGeometry';
import {
  formatDurationMinutes,
  getActiveClockDate,
  getAirportLocalParts,
  resolveAirportMeta,
} from '../utils/timeUtils';

interface AircraftDetailModalProps {
  aircraft: Aircraft;
  liveSnapshot?: AircraftLiveSnapshot;
  livingFleetEnabled: boolean;
  profile: PilotProfile;
  activeTask?: DispatchTask;
  customAirports: Record<string, AirportMeta>;
  onClose: () => void;
  onViewAircraftLogs: (registration: string) => void;
  onDispatchWithAircraft: (registration: string) => void;
  onClaimUpcomingSlot?: (upcoming: AircraftUpcomingFlight) => void;
  onSaveAirframeId: (registration: string, airframeId?: string) => void;
}

const MAP_W = 640;
const MAP_H = 230;

function formatUtcDateHm(iso?: string): string {
  if (!iso) return '--:--Z';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--Z';
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mon = months[d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${dd} ${mon} ${hh}:${mm}Z`;
}

export const AircraftDetailModal: React.FC<AircraftDetailModalProps> = ({
  aircraft,
  liveSnapshot,
  livingFleetEnabled,
  profile,
  activeTask,
  customAirports,
  onClose,
  onViewAircraftLogs,
  onDispatchWithAircraft,
  onClaimUpcomingSlot,
  onSaveAirframeId,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';

  const [airframeInput, setAirframeInput] = useState<string>(aircraft.simbriefAirframeId || '');
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [confirmingTakeover, setConfirmingTakeover] = useState<boolean>(false);

  const liveState = livingFleetEnabled && liveSnapshot ? liveSnapshot.liveState : 'IDLE_READY';
  const isAiBusy =
    livingFleetEnabled && (liveState === 'AI_IN_FLIGHT' || liveState === 'AI_TURNAROUND');

  const activeUserAirborneLeg = useMemo(() => {
    if (!activeTask) return null;
    if (activeTask.status !== 'OUTBOUND' && activeTask.status !== 'INBOUND') return null;
    if (activeTask.missionPattern === 'MULTI_LEG' && activeTask.legs?.length) {
      const idx = Math.max(0, Math.min(activeTask.legs.length - 1, activeTask.currentLegIndex ?? 0));
      const mLeg = activeTask.legs[idx];
      if (!mLeg) return null;
      const activeClockMs = getActiveClockDate(profile).getTime();
      const atdMs = new Date(mLeg.atdUtc || mLeg.scheduledEtdUtc).getTime();
      const etaMs = new Date(mLeg.scheduledEtaUtc).getTime();
      const progress =
        Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs
          ? Math.max(0, Math.min(1, (activeClockMs - atdMs) / (etaMs - atdMs)))
          : 0.5;
      return {
        leg: {
          flightNo: mLeg.flightNumber,
          depIcao: mLeg.originIcao,
          arrIcao: mLeg.destIcao,
          etdUtc: mLeg.scheduledEtdUtc,
          atdUtc: mLeg.atdUtc,
          etaUtc: mLeg.scheduledEtaUtc,
          crewRole: mLeg.role,
          trackPoints: mLeg.trackPoints,
          ofpBriefing: mLeg.ofpBriefing,
        },
        progress,
      };
    }
    const leg = activeTask.status === 'INBOUND' ? activeTask.inbound : activeTask.outbound;
    if (!leg) return null;
    const activeClockMs = getActiveClockDate(profile).getTime();
    const atdMs = new Date(leg.atdUtc || leg.etdUtc).getTime();
    const etaMs = new Date(leg.etaUtc).getTime();
    const progress =
      Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs
        ? Math.max(0, Math.min(1, (activeClockMs - atdMs) / (etaMs - atdMs)))
        : 0.5;
    return { leg, progress };
  }, [activeTask, profile]);

  const airborneLegInfo = useMemo(() => {
    if (activeUserAirborneLeg) {
      return {
        mode: 'USER' as const,
        flightNo: activeUserAirborneLeg.leg.flightNo,
        originIcao: activeUserAirborneLeg.leg.depIcao.toUpperCase(),
        destIcao: activeUserAirborneLeg.leg.arrIcao.toUpperCase(),
        atdUtc: activeUserAirborneLeg.leg.atdUtc || activeUserAirborneLeg.leg.etdUtc,
        etaUtc: activeUserAirborneLeg.leg.etaUtc,
        progress: activeUserAirborneLeg.progress,
        cruiseFl: activeUserAirborneLeg.leg.ofpBriefing?.cruiseFl || 'FL380',
        crewLabel:
          activeUserAirborneLeg.leg.crewRole === 'DEADHEAD'
            ? isZh
              ? '我执飞 · DEADHEAD'
              : 'My Flight · DEADHEAD'
            : isZh
            ? '我执飞 · PIC'
            : 'My Flight · PIC',
        trackPoints: activeUserAirborneLeg.leg.trackPoints,
      };
    }
    if (livingFleetEnabled && liveSnapshot?.activeAiFlight) {
      const f = liveSnapshot.activeAiFlight;
      return {
        mode: 'AI' as const,
        flightNo: f.flightNumber,
        originIcao: f.originIcao,
        destIcao: f.destIcao,
        atdUtc: f.atdUtc,
        etaUtc: f.etaUtc,
        progress: f.progress,
        cruiseFl: f.cruiseFl,
        crewLabel: f.crewLabel,
        trackPoints: undefined,
      };
    }
    return null;
  }, [activeUserAirborneLeg, livingFleetEnabled, liveSnapshot, isZh]);

  const parkedAirportIcao =
    (livingFleetEnabled && liveSnapshot?.currentAirportIcao) ||
    aircraft.currentLocation ||
    profile.homeBase ||
    'VHHH';
  const parkedMeta = resolveAirportMeta(parkedAirportIcao, customAirports);
  const parkedLocal = getAirportLocalParts(
    getActiveClockDate(profile),
    parkedAirportIcao,
    customAirports
  );

  // Build world landmass features once
  const countriesGeo = useMemo(() => {
    const topo = worldAtlas as unknown as Parameters<typeof feature>[0] & {
      objects: { countries: Parameters<typeof feature>[1] };
    };
    const countries = feature(topo, topo.objects.countries);
    return countries.type === 'FeatureCollection' ? countries.features : [countries];
  }, []);

  // Build localized 2D map geometry (either airborne route or parked airport)
  const mapRender = useMemo(() => {
    if (airborneLegInfo) {
      const oMeta = resolveAirportMeta(airborneLegInfo.originIcao, customAirports);
      const dMeta = resolveAirportMeta(airborneLegInfo.destIcao, customAirports);
      const oCoord: [number, number] = [
        Number.isFinite(oMeta.lon) ? (oMeta.lon as number) : 113.9146,
        Number.isFinite(oMeta.lat) ? (oMeta.lat as number) : 22.3089,
      ];
      const dCoord: [number, number] = [
        Number.isFinite(dMeta.lon) ? (dMeta.lon as number) : 139.7798,
        Number.isFinite(dMeta.lat) ? (dMeta.lat as number) : 35.5523,
      ];
      const geom = buildLocalizedRouteMapGeometry({
        originCoord: oCoord,
        destCoord: dCoord,
        trackPoints: airborneLegInfo.trackPoints,
        avoidRussianAirspace: profile.avoidRussianAirspace !== false,
        width: MAP_W,
        height: MAP_H,
        padding: 36,
      });

      const lands = countriesGeo.map((f, idx) => ({
        id: (f.id ?? idx) as string | number,
        d: geom.pathGenerator(f as unknown as GeoPermissibleObjects) || '',
      }));

      const split = sampleAndSplitPolyline(geom.polylineCoords, airborneLegInfo.progress);
      const coordsToD = (coords: [number, number][]) =>
        coords.length >= 2
          ? geom.pathGenerator({
              type: 'LineString',
              coordinates: coords,
            } as unknown as GeoPermissibleObjects) || ''
          : '';

      const flownD =
        split && airborneLegInfo.progress > 0.01 ? coordsToD(split.flownCoords) : '';
      const remD =
        split && airborneLegInfo.progress < 0.99
          ? coordsToD(split.remainingCoords)
          : geom.routePathD;

      let acPt: [number, number] | null = null;
      let headingDeg = 90;
      if (split) {
        const curr = geom.projection(split.point);
        const before = geom.projection(split.beforePoint);
        const after = geom.projection(split.afterPoint);
        if (curr && Number.isFinite(curr[0]) && Number.isFinite(curr[1])) {
          acPt = [curr[0], curr[1]];
          headingDeg = computeSafeHeadingDeg(acPt, before, after);
        }
      }

      return {
        kind: 'AIRBORNE' as const,
        lands,
        originScreen: geom.originScreen,
        destScreen: geom.destScreen,
        flownD,
        remD,
        acPt,
        headingDeg,
        corridorLabel:
          geom.isBypass && !geom.isRealTrack
            ? isZh
              ? geom.corridorLabelZh
              : geom.corridorLabelEn
            : undefined,
      };
    }

    const pCoord: [number, number] = [
      Number.isFinite(parkedMeta.lon) ? (parkedMeta.lon as number) : 113.9146,
      Number.isFinite(parkedMeta.lat) ? (parkedMeta.lat as number) : 22.3089,
    ];
    const geom = buildLocalizedAirportMapGeometry({
      airportCoord: pCoord,
      width: MAP_W,
      height: MAP_H,
      padding: 24,
      haloDeg: 8.5,
    });
    const lands = countriesGeo.map((f, idx) => ({
      id: (f.id ?? idx) as string | number,
      d: geom.pathGenerator(f as unknown as GeoPermissibleObjects) || '',
    }));

    return {
      kind: 'PARKED' as const,
      lands,
      airportScreen: geom.airportScreen,
    };
  }, [airborneLegInfo, parkedMeta, customAirports, countriesGeo]);

  const handleSaveAirframe = () => {
    onSaveAirframeId(aircraft.registration, airframeInput.trim() || undefined);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handlePrimaryDispatch = () => {
    if (isAiBusy && !confirmingTakeover) {
      setConfirmingTakeover(true);
      return;
    }
    onClose();
    onDispatchWithAircraft(aircraft.registration);
  };

  const stateBadge = (() => {
    if (liveState === 'USER_ACTIVE') {
      return {
        label: t.fleet.liveStateUserActive,
        cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/45',
        dot: 'bg-emerald-400 animate-pulse',
      };
    }
    if (liveState === 'AI_IN_FLIGHT') {
      return {
        label: t.fleet.liveStateAiInFlight,
        cls: 'bg-sky-500/15 text-sky-300 border-sky-500/45',
        dot: 'bg-sky-400 animate-pulse',
      };
    }
    if (liveState === 'AI_TURNAROUND') {
      return {
        label: t.fleet.liveStateAiTurnaround,
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/45',
        dot: 'bg-amber-400',
      };
    }
    return {
      label: t.fleet.liveStateIdleReady,
      cls: 'bg-slate-800 text-slate-200 border-slate-700',
      dot: 'bg-emerald-400',
    };
  })();

  const lifetime = liveSnapshot?.airframeLifetime;
  const lifetimeHoursFormatted = lifetime
    ? `${Math.round(lifetime.estimatedTotalMinutes / 60).toLocaleString()}h`
    : '--';
  const timeline = liveSnapshot?.recentTimeline || [];
  const upcomingFlights = livingFleetEnabled ? liveSnapshot?.upcomingFlights || [] : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[92vh] rounded-2xl bg-[#0F1623] border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#0B0F19] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#006564]/35 border border-[#38BDF8]/35 flex items-center justify-center shrink-0">
              <Plane className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base sm:text-lg font-bold text-white tracking-wide">
                  {aircraft.registration}
                </span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-[#38BDF8] border border-slate-700">
                  {aircraft.airlineIcao || 'CPA'} · {aircraft.type}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold whitespace-nowrap ${stateBadge.cls}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${stateBadge.dot}`} />
                  <span>{stateBadge.label}</span>
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate mt-0.5">
                {aircraft.typeName} · {t.airframeDetail.titleSuffix}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Block 1: Dual-Track Metrics (Pure User PIC SSOT vs Airframe Lifetime Est.) + SimBrief ID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-gradient-to-br from-emerald-500/12 via-[#111827] to-[#111827] border border-emerald-500/35 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-emerald-300 font-semibold flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{t.airframeDetail.myPureStatsTitle}</span>
                </span>
              </div>
              <div className="font-mono text-2xl font-bold text-white">
                {formatDurationMinutes(aircraft.totalMinutes)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-mono">
                  <strong className="text-emerald-300">{aircraft.totalCycles}</strong>{' '}
                  {t.fleet.cyclesUnit}
                </span>
                <span className="text-[10px] text-slate-500">
                  {t.airframeDetail.myPureStatsNote}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-sky-300 font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t.airframeDetail.lifetimeStatsTitle}</span>
                </span>
                {lifetime && (
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    {lifetime.estimatedAgeYears.toFixed(1)} {t.airframeDetail.lifetimeAgeUnit}
                  </span>
                )}
              </div>
              <div className="font-mono text-2xl font-bold text-slate-100">
                {lifetimeHoursFormatted}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                <span>
                  <strong className="text-[#38BDF8]">
                    {lifetime ? lifetime.estimatedTotalCycles.toLocaleString() : '--'}
                  </strong>{' '}
                  {t.fleet.cyclesUnit}
                </span>
                {lifetime && lifetime.aiRecentMinutes > 0 && (
                  <span className="text-[10px] text-slate-500">
                    AI {isZh ? '近期' : 'recent'} {formatDurationMinutes(lifetime.aiRecentMinutes)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Inline SimBrief Saved Airframe ID Override */}
          <div className="rounded-xl bg-[#111827] border border-slate-800 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
            <label className="text-[11px] text-slate-400 shrink-0">
              {t.airframeDetail.simbriefIdLabel}
            </label>
            <div className="flex items-center gap-1.5 flex-1">
              <input
                type="text"
                value={airframeInput}
                onChange={(e) => setAirframeInput(e.target.value)}
                placeholder={t.airframeDetail.simbriefIdPlaceholder}
                className="flex-1 h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs font-mono text-[#38BDF8] placeholder:font-sans placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
              />
              <button
                type="button"
                onClick={handleSaveAirframe}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-[#006564]/50 hover:bg-[#006564] border border-[#006564] text-[11px] font-semibold text-white transition shrink-0"
              >
                {savedNotice ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>{t.airframeDetail.savedIdToast}</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>{t.airframeDetail.saveIdBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Block 2: Localized 2D Live Map (Airborne Track or Parked Airport) */}
          <div className="rounded-xl bg-[#0C2340] border border-slate-800 overflow-hidden">
            <div className="px-3.5 py-2 bg-[#0B0F19]/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{t.airframeDetail.liveMapTitle}</span>
              </span>
              {airborneLegInfo ? (
                <span className="font-mono text-[11px] text-sky-300 flex flex-wrap items-center gap-2">
                  <strong>{airborneLegInfo.flightNo}</strong>
                  <span>
                    {airborneLegInfo.originIcao} → {airborneLegInfo.destIcao}
                  </span>
                  <span className="text-emerald-300">
                    {Math.round(airborneLegInfo.progress * 100)}%
                  </span>
                  <span className="text-slate-400">{airborneLegInfo.cruiseFl}</span>
                  {mapRender.kind === 'AIRBORNE' && mapRender.corridorLabel && (
                    <span className="font-sans text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 whitespace-nowrap">
                      {mapRender.corridorLabel}
                    </span>
                  )}
                </span>
              ) : (
                <span className="font-mono text-[11px] text-emerald-300 flex items-center gap-1.5">
                  <MapPin className="w-3 h-3" />
                  <span>
                    {parkedAirportIcao} ({parkedMeta.city}) · {t.airframeDetail.parkedLocalTime}{' '}
                    {parkedLocal.timeShort} ({parkedLocal.offsetLabel})
                  </span>
                </span>
              )}
            </div>

            <svg
              viewBox={`0 0 ${MAP_W} ${MAP_H}`}
              className="w-full h-[185px] sm:h-[215px] block bg-[#0C2340]"
            >
              <rect width={MAP_W} height={MAP_H} fill="#0C2340" />
              <g>
                {mapRender.lands.map((l) => (
                  <path
                    key={l.id}
                    d={l.d}
                    fill="#1E5631"
                    stroke="#348251"
                    strokeWidth={0.65}
                  />
                ))}
              </g>

              {mapRender.kind === 'AIRBORNE' && airborneLegInfo && (
                <g>
                  {mapRender.remD && (
                    <path
                      d={mapRender.remD}
                      fill="none"
                      stroke={airborneLegInfo.mode === 'USER' ? '#FDE68A' : '#7DD3FC'}
                      strokeWidth={2}
                      strokeOpacity={0.75}
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                    />
                  )}
                  {mapRender.flownD && (
                    <path
                      d={mapRender.flownD}
                      fill="none"
                      stroke={airborneLegInfo.mode === 'USER' ? '#10B981' : '#38BDF8'}
                      strokeWidth={2.8}
                      strokeOpacity={0.95}
                      strokeLinecap="round"
                    />
                  )}
                  {mapRender.originScreen && (
                    <g transform={`translate(${mapRender.originScreen[0]}, ${mapRender.originScreen[1]})`}>
                      <circle r={4.2} fill="#10B981" stroke="#0B0F19" strokeWidth={1.2} />
                      <text
                        y={-7}
                        textAnchor="middle"
                        fill="#ECFDF5"
                        fontSize={10}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight="700"
                        stroke="#0B0F19"
                        strokeWidth={2.4}
                        paintOrder="stroke"
                      >
                        {airborneLegInfo.originIcao}
                      </text>
                    </g>
                  )}
                  {mapRender.destScreen && (
                    <g transform={`translate(${mapRender.destScreen[0]}, ${mapRender.destScreen[1]})`}>
                      <circle r={4.2} fill="#F59E0B" stroke="#0B0F19" strokeWidth={1.2} />
                      <text
                        y={-7}
                        textAnchor="middle"
                        fill="#FEF3C7"
                        fontSize={10}
                        fontFamily="JetBrains Mono, monospace"
                        fontWeight="700"
                        stroke="#0B0F19"
                        strokeWidth={2.4}
                        paintOrder="stroke"
                      >
                        {airborneLegInfo.destIcao}
                      </text>
                    </g>
                  )}
                  {mapRender.acPt && (
                    <g transform={`translate(${mapRender.acPt[0]}, ${mapRender.acPt[1]})`}>
                      <circle
                        r={12}
                        fill={airborneLegInfo.mode === 'USER' ? '#10B981' : '#38BDF8'}
                        fillOpacity={0.22}
                      />
                      <g transform={`rotate(${mapRender.headingDeg}) scale(0.95)`}>
                        <path
                          d="M0,-9.5 L2.1,-3 L9.5,1.2 L9.5,3.2 L2.1,1.4 L1.5,6.6 L4.6,8.7 L4.6,10.2 L0,8.7 L-4.6,10.2 L-4.6,8.7 L-1.5,6.6 L-2.1,1.4 L-9.5,3.2 L-9.5,1.2 L-2.1,-3 Z"
                          fill={airborneLegInfo.mode === 'USER' ? '#10B981' : '#38BDF8'}
                          stroke="#0B0F19"
                          strokeWidth={1.1}
                          strokeLinejoin="round"
                        />
                      </g>
                    </g>
                  )}
                </g>
              )}

              {mapRender.kind === 'PARKED' && mapRender.airportScreen && (
                <g transform={`translate(${mapRender.airportScreen[0]}, ${mapRender.airportScreen[1]})`}>
                  <circle
                    r={14}
                    fill="none"
                    stroke={liveState === 'AI_TURNAROUND' ? '#F59E0B' : '#10B981'}
                    strokeWidth={1.6}
                    strokeOpacity={0.75}
                  />
                  <circle
                    r={5.2}
                    fill={liveState === 'AI_TURNAROUND' ? '#F59E0B' : '#10B981'}
                    stroke="#0B0F19"
                    strokeWidth={1.4}
                  />
                  <text
                    y={-11}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize={11}
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                    stroke="#0B0F19"
                    strokeWidth={2.8}
                    paintOrder="stroke"
                  >
                    {parkedAirportIcao}
                  </text>
                </g>
              )}
            </svg>

            {/* Map Footer Telemetry Strip */}
            <div className="px-3.5 py-2 bg-[#0B0F19]/90 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-300">
              {airborneLegInfo ? (
                <>
                  <span>
                    ATD <strong className="text-white">{formatUtcHhMmZ(airborneLegInfo.atdUtc)}</strong> · ETA{' '}
                    <strong className="text-[#38BDF8]">{formatUtcHhMmZ(airborneLegInfo.etaUtc)}</strong>
                  </span>
                  <span className="text-slate-400">{airborneLegInfo.crewLabel}</span>
                </>
              ) : liveSnapshot?.turnaroundInfo ? (
                <>
                  <span>
                    {t.airframeDetail.readyAtLabel}:{' '}
                    <strong className="text-amber-300">
                      {formatUtcHhMmZ(liveSnapshot.turnaroundInfo.readyAtUtc)}
                    </strong>
                  </span>
                  {liveSnapshot.turnaroundInfo.nextFlightNumber && (
                    <span className="text-slate-300">
                      {t.airframeDetail.nextAiLegLabel}:{' '}
                      <strong className="text-[#38BDF8]">
                        {liveSnapshot.turnaroundInfo.nextFlightNumber}
                      </strong>{' '}
                      → {liveSnapshot.turnaroundInfo.nextDestIcao}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span>
                    {isZh ? '停场状态' : 'Ramp Status'}:{' '}
                    <strong className="text-emerald-300">
                      {parkedAirportIcao} · {stateBadge.label}
                    </strong>
                  </span>
                  <span className="text-slate-400">
                    {parkedMeta.name || parkedMeta.city}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Block 2.5: Upcoming Hosted Schedule (Next 24-48h) — Direct Aircraft Bidding */}
          {livingFleetEnabled && (
            <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>{t.airframeDetail.upcomingTitle}</span>
                </h3>
                <span className="text-[10px] font-mono text-slate-500">
                  {upcomingFlights.length} · 24H UTC
                </span>
              </div>

              {upcomingFlights.length === 0 ? (
                <div className="text-xs text-slate-500 py-2 text-center">
                  {t.airframeDetail.upcomingEmpty}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {upcomingFlights.slice(0, 4).map((up) => (
                    <div
                      key={up.slotId}
                      className="rounded-lg bg-[#0B0F19] border border-slate-800/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono">
                          <span
                            className={`font-bold ${
                              up.isCargo ? 'text-amber-300' : 'text-[#38BDF8]'
                            }`}
                          >
                            {up.flightNumber}
                          </span>
                          <span className="text-white font-semibold whitespace-nowrap">
                            {up.originIcao} → {up.destIcao}
                          </span>
                          <span className="font-sans text-[11px] text-slate-400 truncate">
                            ({up.destCity})
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {formatUtcDateHm(up.etdUtc)} → {formatUtcDateHm(up.etaUtc)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-medium whitespace-nowrap ${
                            up.isClaimedByUser
                              ? 'bg-violet-500/20 text-violet-200 border-violet-400/45'
                              : 'bg-slate-800 text-slate-300 border-slate-700'
                          }`}
                        >
                          {up.isClaimedByUser
                            ? t.airframeDetail.upcomingClaimed
                            : t.airframeDetail.upcomingAiHosted}
                        </span>
                        {!up.isClaimedByUser && onClaimUpcomingSlot && (
                          <button
                            type="button"
                            onClick={() => onClaimUpcomingSlot(up)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/35 text-[11px] font-semibold text-white transition whitespace-nowrap"
                          >
                            <Send className="w-3 h-3" />
                            <span>{t.airframeDetail.upcomingBidBtn}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Block 3: Vertical Mixed Handover Timeline (6–8 legs) */}
          <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{t.airframeDetail.timelineTitle}</span>
              </h3>
              <span className="text-[10px] font-mono text-slate-500">
                {timeline.length} {t.fleet.cyclesUnit} · 24H UTC
              </span>
            </div>

            {timeline.length === 0 ? (
              <div className="text-xs text-slate-500 py-4 text-center">
                {t.fleet.noFlightYet}
              </div>
            ) : (
              <div className="relative pl-4 space-y-2 before:content-[''] before:absolute before:left-[6px] before:top-2 before:bottom-2 before:w-px before:bg-slate-800">
                {timeline.map((leg) => {
                  const isUser = leg.by === 'USER';
                  const isDh = isUser && leg.crewRole === 'DEADHEAD';
                  const dotCls = isUser
                    ? isDh
                      ? 'bg-violet-400 ring-violet-400/25'
                      : 'bg-emerald-400 ring-emerald-400/25'
                    : leg.isLive
                    ? 'bg-sky-400 ring-sky-400/30 animate-pulse'
                    : 'bg-slate-500 ring-slate-600/20';
                  const badgeCls = isUser
                    ? isDh
                      ? 'bg-violet-500/15 text-violet-300 border-violet-500/35'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-slate-800 text-sky-300 border-slate-700';

                  return (
                    <div
                      key={leg.id}
                      className="relative rounded-lg bg-[#0B0F19] border border-slate-800/90 px-3 py-2 text-xs"
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ring-4 absolute -left-[21px] top-3 ${dotCls}`}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded border whitespace-nowrap ${badgeCls}`}
                          >
                            {isUser
                              ? isDh
                                ? t.airframeDetail.badgeUserDh
                                : t.airframeDetail.badgeUserPic
                              : `${t.airframeDetail.badgeAiCrew}`}
                          </span>
                          <span className="font-mono font-bold text-white">
                            {leg.flightNumber}
                          </span>
                          <span className="font-mono text-[#38BDF8]">
                            {leg.originIcao} → {leg.destIcao}
                          </span>
                          {leg.isLive && (
                            <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40">
                              {t.airframeDetail.liveNowBadge}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-slate-300">
                          {formatDurationMinutes(leg.durationMin)}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-400">
                        <span className="font-mono inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-500" />
                          <span>
                            {formatUtcDateHm(leg.atdUtc)} → {formatUtcDateHm(leg.ataUtc)}
                          </span>
                        </span>
                        {!isUser && (
                          <span className="text-[10px] text-slate-500 truncate max-w-[220px]">
                            {leg.crewLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Inline Takeover Confirm Banner when AI Busy */}
          {confirmingTakeover && (
            <div className="rounded-xl bg-amber-500/12 border border-amber-500/45 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2 text-xs text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">{t.fleet.takeoverConfirmTitle}</div>
                  <p className="text-[11px] text-amber-200/80 mt-0.5 leading-relaxed">
                    {t.fleet.takeoverConfirmDesc}
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingTakeover(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 hover:text-white"
                >
                  {isZh ? '取消' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handlePrimaryDispatch}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 transition"
                >
                  {t.fleet.takeoverConfirmBtn}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Block 4: Footer CTAs */}
        <div className="px-4 sm:px-5 py-3 bg-[#0B0F19] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onViewAircraftLogs(aircraft.registration);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>{t.airframeDetail.viewMyLogsBtn}</span>
          </button>

          <button
            type="button"
            onClick={handlePrimaryDispatch}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition ${
              isAiBusy
                ? 'bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/50 text-amber-200'
                : 'bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/35 text-white'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {isAiBusy ? t.airframeDetail.takeoverNowBtn : t.airframeDetail.dispatchNowBtn}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
