import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  History,
  Plane,
  Send,
  X,
} from 'lucide-react';
import { DEFAULT_AIRAC_CYCLE } from '../data/seedData';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DispatchTask,
  FlightLogEntry,
  OfpBriefing,
  PilotProfile,
  RoutePair,
  RouteTag,
  TripType,
} from '../types/efb';
import {
  matchRouteFromCatalog,
  ParsedFlightPlan,
} from '../utils/flightPlanParser';
import {
  addMinutesUtc,
  formatAirportLocal,
  formatDurationMinutes,
  formatUtcZulu,
  getActiveClockIso,
  isoToUtcInput,
  utcInputToIso,
} from '../utils/timeUtils';
import { FlightPlanDropzone } from './FlightPlanDropzone';
import { UtcDatetimePicker } from './UtcDatetimePicker';

interface DispatchModalProps {
  profile: PilotProfile;
  routes: RoutePair[];
  fleet: Aircraft[];
  logs: FlightLogEntry[];
  customAirports: Record<string, AirportMeta>;
  initialRoute?: RoutePair | null;
  initialTripType?: TripType;
  initialAircraftReg?: string;
  pilotOutstationIcao?: string | null;
  onSaveSimbriefUsername: (username: string) => void;
  onClose: () => void;
  onCreateDispatch: (task: DispatchTask) => void;
}

const TURNAROUND_PRESETS = [
  { label: '90m 快速过站', minutes: 90 },
  { label: '2h 标准过站', minutes: 120 },
  { label: '14h 跨夜休整', minutes: 840 },
  { label: '18h 次日执飞', minutes: 1080 },
  { label: '24h 隔日同刻', minutes: 1440 },
];

export const DispatchModal: React.FC<DispatchModalProps> = ({
  profile,
  routes,
  fleet,
  logs,
  customAirports,
  initialRoute,
  initialTripType = 'ROUND_TRIP',
  initialAircraftReg,
  pilotOutstationIcao,
  onSaveSimbriefUsername,
  onClose,
  onCreateDispatch,
}) => {
  const [adHocRoute, setAdHocRoute] = useState<RoutePair | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string>(
    initialRoute?.id || routes[0]?.id || ''
  );
  const [tripType, setTripType] = useState<TripType>(initialTripType);
  const [outboundCrewRole, setOutboundCrewRole] = useState<CrewRole>('PIC');
  const [inboundCrewRole, setInboundCrewRole] = useState<CrewRole>('PIC');

  const defaultReg = useMemo(() => {
    if (initialAircraftReg) return initialAircraftReg;
    return fleet[0]?.registration || '';
  }, [fleet, initialAircraftReg]);

  const [aircraftReg, setAircraftReg] = useState<string>(defaultReg);
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [airacCycle, setAiracCycle] = useState<string>(DEFAULT_AIRAC_CYCLE);
  const [etdInputUtc, setEtdInputUtc] = useState<string>(() =>
    isoToUtcInput(getActiveClockIso(profile))
  );
  const [turnaroundMinutes, setTurnaroundMinutes] = useState<number>(() => {
    const r = initialRoute || routes[0];
    return r && r.estMinutes >= 360 ? 960 : 120; // Long-haul defaults to 16h overnight rest
  });
  const [outboundRouteStr, setOutboundRouteStr] = useState<string>('');
  const [inboundRouteStr, setInboundRouteStr] = useState<string>('');
  const [outboundTrackPoints, setOutboundTrackPoints] = useState<[number, number][] | undefined>(
    undefined
  );
  const [inboundTrackPoints, setInboundTrackPoints] = useState<[number, number][] | undefined>(
    undefined
  );
  const [outboundOfpBriefing, setOutboundOfpBriefing] = useState<OfpBriefing | undefined>(
    undefined
  );
  const [inboundOfpBriefing, setInboundOfpBriefing] = useState<OfpBriefing | undefined>(
    undefined
  );
  const [altnIcao, setAltnIcao] = useState<string>('');
  const [routeTag, setRouteTag] = useState<RouteTag>('标准航路');
  const [remarks, setRemarks] = useState<string>('');
  const [routeMatchHint, setRouteMatchHint] = useState<string | null>(null);

  const handlePlanParsed = (parsed: ParsedFlightPlan) => {
    const matched = matchRouteFromCatalog(parsed.depIcao, parsed.arrIcao, routes);
    if (matched) {
      setSelectedRouteId(matched.route.id);
      setTripType(matched.tripType);
      setTurnaroundMinutes(matched.route.estMinutes >= 360 ? 960 : 120);
      setRouteMatchHint(
        `已自动匹配国泰航线库: ${matched.matchedFlightNo} (${matched.route.hubIcao}↔${matched.route.destIcao} ${matched.route.city})`
      );
      if (matched.tripType === 'ONE_WAY_IN') {
        setInboundRouteStr(parsed.routeString);
        setInboundTrackPoints(parsed.trackPoints);
        setInboundOfpBriefing(parsed.ofpBriefing);
      } else {
        setOutboundRouteStr(parsed.routeString);
        setOutboundTrackPoints(parsed.trackPoints);
        setOutboundOfpBriefing(parsed.ofpBriefing);
      }
    } else {
      const adHoc: RoutePair = {
        id: `adhoc-${parsed.depIcao}-${parsed.arrIcao}-${Date.now()}`,
        airlineIcao: profile.airlineIcao || 'CPA',
        region: '自定义',
        city: parsed.arrIcao,
        hubIcao: parsed.depIcao.toUpperCase(),
        hubIata: parsed.depIcao.toUpperCase().slice(1),
        destIcao: parsed.arrIcao.toUpperCase(),
        destIata: parsed.arrIcao.toUpperCase().slice(1),
        destTimezone: 'UTC',
        outboundFlightNo: parsed.flightNo || `${profile.callsignPrefix || 'CX'}901`,
        inboundFlightNo: `${profile.callsignPrefix || 'CX'}902`,
        distanceNm: 1500,
        distanceDisplay: '~1500 NM',
        estFlightTimeDisplay: parsed.eteMinutes ? formatDurationMinutes(parsed.eteMinutes) : '03h30',
        estMinutes: parsed.eteMinutes || 210,
        notes: parsed.remarksSummary || '',
        source: 'USER',
        isCustom: true,
      };
      setAdHocRoute(adHoc);
      setSelectedRouteId(adHoc.id);
      setRouteMatchHint(
        `已按计划创建临时航段 ${parsed.depIcao}→${parsed.arrIcao}（落地后自动解锁入航线簿）`
      );
      setOutboundRouteStr(parsed.routeString);
      setOutboundTrackPoints(parsed.trackPoints);
      setOutboundOfpBriefing(parsed.ofpBriefing);
    }

    if (parsed.airacCycle) setAiracCycle(parsed.airacCycle);
    if (parsed.altnIcao) setAltnIcao(parsed.altnIcao);
    if (parsed.remarksSummary) setRemarks(parsed.remarksSummary);
  };

  const effectiveRoutes = useMemo(() => {
    const list = [...routes];
    if (initialRoute && !list.some((r) => r.id === initialRoute.id)) {
      list.unshift(initialRoute);
    }
    if (adHocRoute && !list.some((r) => r.id === adHocRoute.id)) {
      list.unshift(adHocRoute);
    }
    if (list.length === 0) {
      const base = (pilotOutstationIcao || profile.homeBase || 'VHHH').toUpperCase();
      const fallbackDest = base === 'RJAA' ? 'VHHH' : 'RJAA';
      list.push({
        id: `blank-default-${base}-${fallbackDest}`,
        airlineIcao: profile.airlineIcao || 'CPA',
        region: '自定义',
        city: fallbackDest === 'RJAA' ? '东京成田' : '香港',
        hubIcao: base,
        hubIata: base.slice(1),
        destIcao: fallbackDest,
        destIata: fallbackDest === 'RJAA' ? 'NRT' : 'HKG',
        destTimezone: fallbackDest === 'RJAA' ? 'Asia/Tokyo' : 'Asia/Hong_Kong',
        outboundFlightNo: `${profile.callsignPrefix || 'CX'}517`,
        inboundFlightNo: `${profile.callsignPrefix || 'CX'}518`,
        distanceNm: 1600,
        distanceDisplay: '~1600 NM',
        estFlightTimeDisplay: '04h00–04h30',
        estMinutes: 255,
        notes: '',
        source: 'USER',
        isCustom: true,
      });
    }
    return list;
  }, [
    routes,
    initialRoute,
    adHocRoute,
    pilotOutstationIcao,
    profile.homeBase,
    profile.airlineIcao,
    profile.callsignPrefix,
  ]);

  const selectedRoute = useMemo(
    () => effectiveRoutes.find((r) => r.id === selectedRouteId) || effectiveRoutes[0],
    [effectiveRoutes, selectedRouteId]
  );

  const selectedAircraft = useMemo(
    () => fleet.find((a) => a.registration === aircraftReg) || fleet[0],
    [fleet, aircraftReg]
  );

  const filteredFleet = useMemo(() => {
    const list =
      typeFilter === 'ALL' ? fleet : fleet.filter((a) => a.type === typeFilter);
    return [...list].sort((a, b) => a.registration.localeCompare(b.registration));
  }, [fleet, typeFilter]);

  const availableTypes = useMemo(
    () => Array.from(new Set(fleet.map((f) => f.type))),
    [fleet]
  );

  const latestOutboundLog = useMemo(() => {
    if (!selectedRoute) return undefined;
    return [...logs]
      .sort((a, b) => new Date(b.ataUtc).getTime() - new Date(a.ataUtc).getTime())
      .find(
        (l) =>
          l.routeString &&
          ((l.depIcao === selectedRoute.hubIcao && l.arrIcao === selectedRoute.destIcao) ||
            l.flightNo === selectedRoute.outboundFlightNo)
      );
  }, [logs, selectedRoute]);

  const latestInboundLog = useMemo(() => {
    if (!selectedRoute) return undefined;
    return [...logs]
      .sort((a, b) => new Date(b.ataUtc).getTime() - new Date(a.ataUtc).getTime())
      .find(
        (l) =>
          l.routeString &&
          ((l.depIcao === selectedRoute.destIcao && l.arrIcao === selectedRoute.hubIcao) ||
            l.flightNo === selectedRoute.inboundFlightNo)
      );
  }, [logs, selectedRoute]);

  const handleReusePreviousRoute = () => {
    const targetLog = tripType === 'ONE_WAY_IN' ? latestInboundLog || latestOutboundLog : latestOutboundLog || latestInboundLog;
    if (!targetLog) return;
    if (latestOutboundLog && tripType !== 'ONE_WAY_IN') {
      setOutboundRouteStr(latestOutboundLog.routeString);
      if (latestOutboundLog.trackPoints) setOutboundTrackPoints(latestOutboundLog.trackPoints);
    }
    if (latestInboundLog && tripType !== 'ONE_WAY_OUT') {
      setInboundRouteStr(latestInboundLog.routeString);
      if (latestInboundLog.trackPoints) setInboundTrackPoints(latestInboundLog.trackPoints);
    }
    if (tripType === 'ONE_WAY_IN' && latestInboundLog) {
      setInboundRouteStr(latestInboundLog.routeString);
      if (latestInboundLog.trackPoints) setInboundTrackPoints(latestInboundLog.trackPoints);
    }
    if (targetLog.airacCycle) setAiracCycle(targetLog.airacCycle);
    if (targetLog.altnIcao) setAltnIcao(targetLog.altnIcao);
    setRouteMatchHint(
      `已复用历史航路 (${targetLog.flightNo} · AIRAC ${targetLog.airacCycle})`
    );
  };

  if (!selectedRoute) return null;

  const etdIso = utcInputToIso(etdInputUtc);
  const etaIso = addMinutesUtc(etdIso, selectedRoute.estMinutes);

  const depIcao =
    tripType === 'ONE_WAY_IN' ? selectedRoute.destIcao : selectedRoute.hubIcao;
  const arrIcao =
    tripType === 'ONE_WAY_IN' ? selectedRoute.hubIcao : selectedRoute.destIcao;

  const locationMismatch =
    selectedAircraft && selectedAircraft.currentLocation !== depIcao;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAircraft) return;

    const nowIso = new Date().toISOString();
    const id = `dsp-${Date.now()}`;

    const outboundPlan =
      tripType !== 'ONE_WAY_IN'
        ? {
            flightNo: selectedRoute.outboundFlightNo,
            depIcao: selectedRoute.hubIcao,
            arrIcao: selectedRoute.destIcao,
            aircraftReg: selectedAircraft.registration,
            aircraftType: selectedAircraft.type,
            crewRole: outboundCrewRole,
            altnIcao: altnIcao.trim().toUpperCase() || undefined,
            airacCycle: airacCycle.trim() || DEFAULT_AIRAC_CYCLE,
            routeString: outboundRouteStr.trim(),
            routeTag,
            etdUtc: etdIso,
            etaUtc: etaIso,
            remarks: remarks.trim(),
            trackPoints: outboundTrackPoints,
            ofpBriefing: outboundOfpBriefing,
          }
        : undefined;

    const inboundEtdIso =
      tripType === 'ONE_WAY_IN'
        ? etdIso
        : addMinutesUtc(etaIso, turnaroundMinutes);
    const inboundEtaIso = addMinutesUtc(inboundEtdIso, selectedRoute.estMinutes);

    const inboundPlan =
      tripType !== 'ONE_WAY_OUT'
        ? {
            flightNo: selectedRoute.inboundFlightNo,
            depIcao: selectedRoute.destIcao,
            arrIcao: selectedRoute.hubIcao,
            aircraftReg: selectedAircraft.registration,
            aircraftType: selectedAircraft.type,
            crewRole: inboundCrewRole,
            altnIcao:
              tripType === 'ONE_WAY_IN'
                ? altnIcao.trim().toUpperCase() || undefined
                : undefined,
            airacCycle: airacCycle.trim() || DEFAULT_AIRAC_CYCLE,
            routeString: inboundRouteStr.trim(),
            routeTag: tripType === 'ONE_WAY_IN' ? routeTag : '标准航路',
            etdUtc: inboundEtdIso,
            etaUtc: inboundEtaIso,
            remarks: tripType === 'ONE_WAY_IN' ? remarks.trim() : '',
            trackPoints: inboundTrackPoints,
            ofpBriefing: inboundOfpBriefing,
          }
        : undefined;

    const newTask: DispatchTask = {
      id,
      routeId: selectedRoute.id,
      city: selectedRoute.city,
      region: selectedRoute.region,
      tripType,
      aircraftReg: selectedAircraft.registration,
      aircraftType: selectedAircraft.type,
      outboundCrewRole: tripType !== 'ONE_WAY_IN' ? outboundCrewRole : undefined,
      inboundCrewRole: tripType !== 'ONE_WAY_OUT' ? inboundCrewRole : undefined,
      status: 'SCHEDULED',
      turnaroundMinutes,
      outbound: outboundPlan,
      inbound: inboundPlan,
      createdAtUtc: nowIso,
      updatedAtUtc: nowIso,
    };

    onCreateDispatch(newTask);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-[#111827] border border-slate-700/90 shadow-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#006564]/40 via-[#111827] to-[#111827] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#006564]/40 border border-[#38BDF8]/30 text-[#38BDF8]">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                新建航班签派任务 · Flight Dispatch Release
              </h2>
              <p className="text-xs text-slate-400">
                所有时间均按 UTC 输入并自动换算起降机场当地时间
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* 0. Flight Plan File Dropzone & SimBrief Live Fetch */}
          <div className="space-y-2">
            <FlightPlanDropzone
              onParsed={handlePlanParsed}
              simbriefUsername={profile.simbriefUsername}
              onSaveSimbriefUsername={onSaveSimbriefUsername}
              compact
            />
            {routeMatchHint && (
              <div className="text-[11px] font-mono text-[#38BDF8] px-2">
                {routeMatchHint}
              </div>
            )}
          </div>

          {/* 0.5 Outstation Context Banner (when pilot is currently idle at an outstation) */}
          {pilotOutstationIcao && (
            <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-cyan-200">
                当前检测到您位于外站 <strong className="font-mono text-white">{pilotOutstationIcao}</strong>，已自动优先按外站出发预填。
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const matched = routes.find(
                      (r) => r.destIcao.toUpperCase() === pilotOutstationIcao.toUpperCase()
                    );
                    if (matched) setSelectedRouteId(matched.id);
                    setTripType('ONE_WAY_IN');
                    setInboundCrewRole('PIC');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#006564] hover:bg-[#008987] text-[11px] font-semibold text-white transition whitespace-nowrap"
                >
                  一键设为返港至 {profile.homeBase || 'VHHH'}
                </button>
                <button
                  type="button"
                  onClick={() => setTripType('ROUND_TRIP')}
                  className="px-2.5 py-1 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-200 transition whitespace-nowrap"
                >
                  切回 {profile.homeBase || 'VHHH'} 出发
                </button>
              </div>
            </div>
          )}

          {/* 1. Select Route */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                执飞航线 (Route Blueprint)
              </label>
              <select
                value={selectedRoute.id}
                onChange={(e) => {
                  const next = effectiveRoutes.find((r) => r.id === e.target.value);
                  setSelectedRouteId(e.target.value);
                  if (next) {
                    setTurnaroundMinutes(next.estMinutes >= 360 ? 960 : 120);
                  }
                }}
                className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-[#38BDF8]"
              >
                {effectiveRoutes.map((r) => (
                  <option key={r.id} value={r.id}>
                    [{r.region}] {r.outboundFlightNo}/{r.inboundFlightNo} · {r.hubIcao}↔{r.destIcao} ({r.city})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                AIRAC 周期
              </label>
              <input
                type="text"
                value={airacCycle}
                onChange={(e) => setAiracCycle(e.target.value.toUpperCase())}
                placeholder="2612"
                maxLength={8}
                className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2.5 text-sm font-mono text-[#38BDF8] font-bold focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                备降场 ALTN
              </label>
              <input
                type="text"
                value={altnIcao}
                onChange={(e) => setAltnIcao(e.target.value.toUpperCase())}
                placeholder="如 YBTL"
                maxLength={4}
                className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2.5 text-sm font-mono text-amber-300 uppercase focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
          </div>

          {/* Route Advisory Strip */}
          <div className="px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-mono">
              <span className="text-[#38BDF8] font-bold">
                {selectedRoute.hubIcao} ({selectedRoute.hubIata})
              </span>
              <span className="text-slate-500">↔</span>
              <span className="text-amber-300 font-bold">
                {selectedRoute.destIcao} ({selectedRoute.destIata})
              </span>
              <span className="text-slate-300 font-sans font-medium">
                {selectedRoute.city}
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono text-slate-400">
              <span>{selectedRoute.distanceDisplay}</span>
              <span>·</span>
              <span>参考耗时 {selectedRoute.estFlightTimeDisplay}</span>
            </div>
            {selectedRoute.notes && (
              <div className="w-full text-[11px] text-amber-300/90 pt-1 border-t border-slate-800/80">
                航线提示：{selectedRoute.notes}
              </div>
            )}
          </div>

          {/* 2. Trip Type & Crew Role */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-300">
                任务类型 (Dispatch Mode)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {tripType !== 'ONE_WAY_IN' && (
                  <select
                    value={outboundCrewRole}
                    onChange={(e) => setOutboundCrewRole(e.target.value as CrewRole)}
                    className="rounded-lg bg-[#0B0F19] border border-slate-700 px-2 py-1 text-[11px] text-white"
                  >
                    <option value="PIC">
                      {tripType === 'ROUND_TRIP' ? '去程: PIC 主驾' : '执飞角色: PIC 主驾 (计入工时)'}
                    </option>
                    <option value="DEADHEAD">
                      {tripType === 'ROUND_TRIP' ? '去程: DEADHEAD 置位' : '执飞角色: DEADHEAD 乘机 (不计工时)'}
                    </option>
                  </select>
                )}
                {tripType !== 'ONE_WAY_OUT' && (
                  <select
                    value={inboundCrewRole}
                    onChange={(e) => setInboundCrewRole(e.target.value as CrewRole)}
                    className="rounded-lg bg-[#0B0F19] border border-slate-700 px-2 py-1 text-[11px] text-white"
                  >
                    <option value="PIC">
                      {tripType === 'ROUND_TRIP' ? '回程: PIC 主驾' : '执飞角色: PIC 主驾 (计入工时)'}
                    </option>
                    <option value="DEADHEAD">
                      {tripType === 'ROUND_TRIP' ? '回程: DEADHEAD 置位' : '执飞角色: DEADHEAD 乘机 (不计工时)'}
                    </option>
                  </select>
                )}
                {(tripType === 'ONE_WAY_OUT' || tripType === 'ONE_WAY_IN') && (
                  <button
                    type="button"
                    onClick={() =>
                      setTripType((prev) =>
                        prev === 'ONE_WAY_OUT' ? 'ONE_WAY_IN' : 'ONE_WAY_OUT'
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-[#38BDF8] transition"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span>交换去/回程</span>
                  </button>
                )}
              </div>
            </div>
            <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-1.5">
              提示：短途同机当日短停建议选【往返联程】；长途跨日或可能换机执飞建议选【单程去程】{selectedRoute.estMinutes >= 480 ? '（当前航线 ≥8h，推荐单程）' : ''}。
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  id: 'ROUND_TRIP' as TripType,
                  title: '往返联程 (含外站过站)',
                  sub: `${selectedRoute.outboundFlightNo} + ${selectedRoute.inboundFlightNo}`,
                },
                {
                  id: 'ONE_WAY_OUT' as TripType,
                  title: '单程去程 (香港出港)',
                  sub: `${selectedRoute.outboundFlightNo} · ${selectedRoute.hubIcao}→${selectedRoute.destIcao}`,
                },
                {
                  id: 'ONE_WAY_IN' as TripType,
                  title: '单程回程 (外站返港)',
                  sub: `${selectedRoute.inboundFlightNo} · ${selectedRoute.destIcao}→${selectedRoute.hubIcao}`,
                },
              ].map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  onClick={() => setTripType(opt.id)}
                  className={`p-2.5 rounded-xl border text-left transition ${
                    tripType === opt.id
                      ? 'bg-[#006564]/30 border-[#38BDF8] text-white'
                      : 'bg-[#0B0F19] border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.title}</div>
                  <div className="font-mono text-[11px] text-[#38BDF8] mt-0.5">
                    {opt.sub}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Aircraft Registration Selection */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Plane className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>指派执飞机型与注册号 (Aircraft Tail)</span>
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {['ALL', ...availableTypes].map((t) => (
                  <button
                    type="button"
                    key={t}
                    onClick={() => setTypeFilter(t)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono transition ${
                      typeFilter === t
                        ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                        : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t === 'ALL' ? '全部' : t}
                  </button>
                ))}
              </div>
            </div>

            <select
              value={aircraftReg}
              onChange={(e) => setAircraftReg(e.target.value)}
              className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2.5 text-sm font-sans text-white focus:outline-none focus:border-[#38BDF8]"
            >
              {filteredFleet.map((ac) => (
                <option key={ac.registration} value={ac.registration}>
                  {ac.registration} · {ac.type} ({ac.typeName}) — 当前停场: {ac.currentLocation} · 累计 {formatDurationMinutes(ac.totalMinutes)}
                </option>
              ))}
            </select>

            {locationMismatch && selectedAircraft && (
              <div className="mt-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  位置提醒：<strong className="font-mono">{selectedAircraft.registration}</strong> 当前记录停场在{' '}
                  <strong className="font-mono">{selectedAircraft.currentLocation}</strong>，而本段始发机场为{' '}
                  <strong className="font-mono">{depIcao}</strong>（仍可强制签派）。
                </span>
              </div>
            )}
          </div>

          {/* 4. Schedule ETD (UTC) & Turnaround */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-300 flex items-center gap-1">
                  <CalendarClock className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>计划起飞时刻 ETD (UTC)</span>
                </label>
                <div className="flex gap-1">
                  {[
                    { label: '当前(SIM)', offset: 0 },
                    { label: '+30m', offset: 30 },
                    { label: '+1h', offset: 60 },
                  ].map((btn) => (
                    <button
                      type="button"
                      key={btn.label}
                      onClick={() =>
                        setEtdInputUtc(
                          isoToUtcInput(addMinutesUtc(getActiveClockIso(profile), btn.offset))
                        )
                      }
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
              <UtcDatetimePicker
                value={etdInputUtc}
                onChange={setEtdInputUtc}
                accent="sky"
                ariaLabel="Scheduled ETD UTC"
                className="w-full justify-between"
              />
              <div className="mt-1.5 space-y-0.5 font-mono text-[11px]">
                <div className="text-slate-400">
                  起飞 ({depIcao}):{' '}
                  <span className="text-[#38BDF8]">{formatUtcZulu(etdIso)}</span> ·{' '}
                  <span className="text-slate-200">
                    {formatAirportLocal(etdIso, depIcao, customAirports)}
                  </span>
                </div>
                <div className="text-slate-400">
                  预计落地 ({arrIcao}):{' '}
                  <span className="text-emerald-400">{formatUtcZulu(etaIso)}</span> ·{' '}
                  <span className="text-slate-200">
                    {formatAirportLocal(etaIso, arrIcao, customAirports)}
                  </span>
                </div>
              </div>
            </div>

            {tripType === 'ROUND_TRIP' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  外站预设过站/休整时长 (落地后可随时调整)
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {TURNAROUND_PRESETS.map((p) => (
                    <button
                      type="button"
                      key={p.minutes}
                      onClick={() => setTurnaroundMinutes(p.minutes)}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono transition ${
                        turnaroundMinutes === p.minutes
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                          : 'bg-[#0B0F19] text-slate-400 border border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={30}
                    max={4320}
                    step={15}
                    value={turnaroundMinutes}
                    onChange={(e) =>
                      setTurnaroundMinutes(Math.max(30, Number(e.target.value) || 120))
                    }
                    className="w-28 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-1.5 text-sm font-mono text-amber-300 focus:outline-none focus:border-amber-400"
                  />
                  <span className="text-xs text-slate-400 font-mono">
                    分钟 ({formatDurationMinutes(turnaroundMinutes)})
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* 5. Optional Route String & Remarks */}
          <div className="space-y-3">
            {(latestOutboundLog || latestInboundLog) && (
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#006564]/20 border border-[#006564]/50 text-xs">
                <span className="text-slate-300 font-mono text-[11px]">
                  历史库有同航线航路记录 (AIRAC{' '}
                  {(latestOutboundLog || latestInboundLog)?.airacCycle})
                </span>
                <button
                  type="button"
                  onClick={handleReusePreviousRoute}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#006564] hover:bg-[#008987] text-[11px] font-semibold text-white transition"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>复用上次同航线航路</span>
                </button>
              </div>
            )}

            {tripType !== 'ONE_WAY_IN' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  去程航路字符串 ({selectedRoute.outboundFlightNo} Route String，可留空并在执飞中填写)
                </label>
                <textarea
                  rows={2}
                  value={outboundRouteStr}
                  onChange={(e) => setOutboundRouteStr(e.target.value.toUpperCase())}
                  placeholder={`例如: ${selectedRoute.hubIcao} DALO1A DALOL V642 NOMAN A461 ... ${selectedRoute.destIcao}`}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            )}

            {tripType !== 'ONE_WAY_OUT' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  回程航路字符串 ({selectedRoute.inboundFlightNo} Route String，可在外站过站时填写)
                </label>
                <textarea
                  rows={2}
                  value={inboundRouteStr}
                  onChange={(e) => setInboundRouteStr(e.target.value.toUpperCase())}
                  placeholder={`例如: ${selectedRoute.destIcao} ... ${selectedRoute.hubIcao}`}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  签派备注 (天气 / 预计油量 / 巡航高度层)
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="例如: FL350, BLOCK 56.7T, CI 35, 目的站注意夜间消音程序"
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  航路版本标签
                </label>
                <select
                  value={routeTag}
                  onChange={(e) => setRouteTag(e.target.value as RouteTag)}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-[#38BDF8]"
                >
                  <option value="标准航路">标准航路</option>
                  <option value="延长绕飞">延长绕飞</option>
                  <option value="备降/改航">备降/改航</option>
                  <option value="测试">测试</option>
                </select>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 transition"
            >
              取消
            </button>
            <button
              type="submit"
              className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white shadow-lg shadow-[#006564]/30 border border-[#38BDF8]/30 transition"
            >
              <Send className="w-3.5 h-3.5" />
              <span>签派放行 · 生成执飞任务</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
