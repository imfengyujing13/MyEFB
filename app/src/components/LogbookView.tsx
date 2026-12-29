import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  FileText,
  Map as MapIcon,
  Pencil,
  Plane,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_AIRAC_CYCLE } from '../data/seedData';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  FlightLogEntry,
  LogbookFilterPreset,
  PilotProfile,
  RoutePair,
  RouteTag,
} from '../types/efb';
import { ParsedFlightPlan } from '../utils/flightPlanParser';
import { sanitizeLegacyAiracText } from '../utils/flightOpsUtils';
import { hasAnyOoooIData } from '../services/telemetryService';
import {
  getLogArchivedTimeMs,
  getLogSimFlightTimeMs,
  inferAirlineIcao,
} from '../utils/fleetReconcile';
import {
  addMinutesUtc,
  diffMinutesUtc,
  formatDurationMinutes,
  formatUtcZulu,
  getActiveClockIso,
  getAirportLocalParts,
  isoToUtcInput,
  resolveAirportMeta,
  utcInputToIso,
} from '../utils/timeUtils';
import { FlightPlanDropzone } from './FlightPlanDropzone';
import { RouteDetailModal } from './RouteDetailModal';
import { RouteTokenDisplay } from './RouteTokenDisplay';
import { UtcDatetimePicker } from './UtcDatetimePicker';

interface LogbookViewProps {
  profile: PilotProfile;
  logs: FlightLogEntry[];
  fleet: Aircraft[];
  routes: RoutePair[];
  customAirports: Record<string, AirportMeta>;
  mapFilter: LogbookFilterPreset | null;
  onClearMapFilter: () => void;
  onSaveSimbriefUsername: (username: string) => void;
  onManualAddLog: (entry: FlightLogEntry, syncFleetStats: boolean) => void;
  onEditLog: (updated: FlightLogEntry) => void;
  onDeleteLog: (logId: string) => void;
}

type LogSortMode = 'SIM_DESC' | 'SIM_ASC' | 'ARCHIVED_DESC' | 'ARCHIVED_ASC';

const ROUTE_TAG_STYLES: Record<RouteTag, string> = {
  标准航路: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  延长绕飞: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  '备降/改航': 'bg-red-500/15 text-red-300 border-red-500/30',
  测试: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
};

const LocalTime24Compact: React.FC<{
  isoUtc: string;
  icao: string;
  customAirports: Record<string, AirportMeta>;
}> = ({ isoUtc, icao, customAirports }) => {
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return <span>--:-- LT</span>;
  const { dateStr, timeShort, offsetLabel } = getAirportLocalParts(d, icao, customAirports);
  return (
    <span>
      <span className="whitespace-nowrap">
        {dateStr} {timeShort} LT
      </span>{' '}
      <span className="whitespace-nowrap text-slate-400">({offsetLabel})</span>
    </span>
  );
};

export const LogbookView: React.FC<LogbookViewProps> = ({
  profile,
  logs,
  fleet,
  routes,
  customAirports,
  mapFilter,
  onClearMapFilter,
  onSaveSimbriefUsername,
  onManualAddLog,
  onEditLog,
  onDeleteLog,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [airlineFilter, setAirlineFilter] = useState<string>('ALL');
  const [airportFilter, setAirportFilter] = useState<string>('ALL');
  const [sortMode, setSortMode] = useState<LogSortMode>('SIM_DESC');
  const [flightNoFilter, setFlightNoFilter] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showCareerOverview, setShowCareerOverview] = useState<boolean>(false);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [detailLog, setDetailLog] = useState<FlightLogEntry | null>(null);

  const toggleExpandLog = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Edit Log Modal State
  const [editingLog, setEditingLog] = useState<FlightLogEntry | null>(null);
  const [editRouteString, setEditRouteString] = useState<string>('');
  const [editRouteTag, setEditRouteTag] = useState<RouteTag>('标准航路');
  const [editAltnIcao, setEditAltnIcao] = useState<string>('');
  const [editAirac, setEditAirac] = useState<string>(DEFAULT_AIRAC_CYCLE);
  const [editRemarks, setEditRemarks] = useState<string>('');

  const openEditModal = (log: FlightLogEntry) => {
    setEditingLog(log);
    setEditRouteString(log.routeString || '');
    setEditRouteTag(log.routeTag || '标准航路');
    setEditAltnIcao(log.altnIcao || '');
    setEditAirac(log.airacCycle || DEFAULT_AIRAC_CYCLE);
    setEditRemarks(sanitizeLegacyAiracText(log.remarks));
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLog) return;
    onEditLog({
      ...editingLog,
      routeString: editRouteString.trim().toUpperCase(),
      routeTag: editRouteTag,
      altnIcao: editAltnIcao.trim().toUpperCase() || undefined,
      airacCycle: editAirac.trim().toUpperCase() || DEFAULT_AIRAC_CYCLE,
      remarks: editRemarks.trim(),
    });
    setEditingLog(null);
  };

  // Manual Log Form State
  const [flightNo, setFlightNo] = useState<string>(`${profile.callsignPrefix || 'CX'}147`);
  const [aircraftReg, setAircraftReg] = useState<string>(fleet[0]?.registration || 'B-LXS');
  const [depIcao, setDepIcao] = useState<string>(profile.homeBase || 'VHHH');
  const [arrIcao, setArrIcao] = useState<string>('YBCS');
  const [altnIcao, setAltnIcao] = useState<string>('');
  const [airacCycle, setAiracCycle] = useState<string>(DEFAULT_AIRAC_CYCLE);
  const [routeTag, setRouteTag] = useState<RouteTag>('标准航路');
  const [crewRole, setCrewRole] = useState<CrewRole>('PIC');
  const [atdInput, setAtdInput] = useState<string>(() =>
    isoToUtcInput(addMinutesUtc(getActiveClockIso(profile), -390))
  );
  const [ataInput, setAtaInput] = useState<string>(() =>
    isoToUtcInput(getActiveClockIso(profile))
  );
  const [routeString, setRouteString] = useState<string>('');
  const [trackPoints, setTrackPoints] = useState<[number, number][] | undefined>(undefined);
  const [remarks, setRemarks] = useState<string>('');
  const [syncFleet, setSyncFleet] = useState<boolean>(true);

  // Dynamic Filter Options derived from existing logs
  const { airlineList, airportList } = useMemo(() => {
    const airlines = new Set<string>();
    const airports = new Set<string>();
    for (const l of logs) {
      airlines.add(inferAirlineIcao(l.flightNo, fleet, l.aircraftReg, l.airlineIcao));
      if (l.depIcao) airports.add(l.depIcao.toUpperCase());
      if (l.arrIcao) airports.add(l.arrIcao.toUpperCase());
    }
    return {
      airlineList: Array.from(airlines).sort(),
      airportList: Array.from(airports).sort(),
    };
  }, [logs, fleet]);

  // SSOT Captain Career Overview (strictly excludes DEADHEAD legs)
  const careerStats = useMemo(() => {
    const picLogs = logs.filter((l) => l.crewRole !== 'DEADHEAD');
    const uniqueAirports = new Set<string>();
    const airportVisits: Record<string, number> = {};
    const monthlyMap: Record<string, { month: string; minutes: number; legs: number }> = {};
    let longest: FlightLogEntry | null = null;

    for (const l of picLogs) {
      const dep = l.depIcao.toUpperCase();
      const arr = l.arrIcao.toUpperCase();
      if (dep) {
        uniqueAirports.add(dep);
        airportVisits[dep] = (airportVisits[dep] || 0) + 1;
      }
      if (arr) {
        uniqueAirports.add(arr);
        airportVisits[arr] = (airportVisits[arr] || 0) + 1;
      }

      if (!longest || (l.durationMinutes || 0) > (longest.durationMinutes || 0)) {
        longest = l;
      }

      const simIso = l.atdUtc || l.ataUtc;
      const d = simIso ? new Date(simIso) : null;
      if (d && !Number.isNaN(d.getTime())) {
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        if (!monthlyMap[key]) {
          monthlyMap[key] = { month: key, minutes: 0, legs: 0 };
        }
        monthlyMap[key].minutes += l.durationMinutes || 0;
        monthlyMap[key].legs += 1;
      }
    }

    const topAirports = Object.entries(airportVisits)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([icao, count]) => ({
        icao,
        city: resolveAirportMeta(icao, customAirports).city,
        count,
      }));

    const recentMonths = Object.values(monthlyMap)
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6);

    const maxMonthMinutes = recentMonths.reduce((m, item) => Math.max(m, item.minutes), 1);

    return {
      picLegsCount: picLogs.length,
      uniqueAirportsCount: uniqueAirports.size,
      longest,
      topAirports,
      recentMonths,
      maxMonthMinutes,
    };
  }, [logs, customAirports]);

  // Dedicated Aircraft Stats Banner when navigated from FleetView ("查看执飞日志")
  const focusedAircraftBanner = useMemo(() => {
    if (mapFilter?.mode !== 'aircraft' || !mapFilter.aircraftReg) return null;
    const reg = mapFilter.aircraftReg.toUpperCase();
    const ac = fleet.find((a) => a.registration.toUpperCase() === reg);
    const matchingPicLogs = logs.filter(
      (l) => l.aircraftReg.toUpperCase() === reg && l.crewRole !== 'DEADHEAD'
    );
    const totalMinutes = matchingPicLogs.reduce((acc, l) => acc + (l.durationMinutes || 0), 0);
    const totalCycles = matchingPicLogs.length;
    const sampleLog = logs.find((l) => l.aircraftReg.toUpperCase() === reg);
    return {
      registration: reg,
      type: ac?.type || sampleLog?.aircraftType || '—',
      airlineIcao:
        ac?.airlineIcao ||
        inferAirlineIcao(sampleLog?.flightNo, fleet, reg, sampleLog?.airlineIcao),
      totalMinutes,
      totalCycles,
    };
  }, [mapFilter, fleet, logs]);

  // Count how many route versions exist per flight number
  const flightVersionCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const log of logs) {
      map[log.flightNo] = (map[log.flightNo] || 0) + 1;
    }
    return map;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return logs
      .filter((l) => {
        const logAirline = inferAirlineIcao(l.flightNo, fleet, l.aircraftReg, l.airlineIcao);
        if (airlineFilter !== 'ALL' && logAirline !== airlineFilter) return false;
        if (
          airportFilter !== 'ALL' &&
          l.depIcao.toUpperCase() !== airportFilter &&
          l.arrIcao.toUpperCase() !== airportFilter
        ) {
          return false;
        }
        if (flightNoFilter && l.flightNo !== flightNoFilter) return false;
        if (mapFilter) {
          if (mapFilter.mode === 'route' && mapFilter.depIcao && mapFilter.arrIcao) {
            const matchesPair =
              (l.depIcao === mapFilter.depIcao && l.arrIcao === mapFilter.arrIcao) ||
              (l.depIcao === mapFilter.arrIcao && l.arrIcao === mapFilter.depIcao);
            if (!matchesPair) return false;
          } else if (mapFilter.mode === 'departure' && mapFilter.depIcao) {
            if (l.depIcao !== mapFilter.depIcao) return false;
          } else if (mapFilter.mode === 'arrival' && mapFilter.arrIcao) {
            if (l.arrIcao !== mapFilter.arrIcao) return false;
          } else if (mapFilter.mode === 'aircraft' && mapFilter.aircraftReg) {
            if (l.aircraftReg.toUpperCase() !== mapFilter.aircraftReg.toUpperCase()) return false;
          }
        }
        if (!q) return true;
        return (
          l.flightNo.toUpperCase().includes(q) ||
          logAirline.includes(q) ||
          l.depIcao.toUpperCase().includes(q) ||
          l.arrIcao.toUpperCase().includes(q) ||
          (l.altnIcao || '').toUpperCase().includes(q) ||
          l.aircraftReg.toUpperCase().includes(q) ||
          l.routeString.toUpperCase().includes(q) ||
          l.city.toUpperCase().includes(q) ||
          l.remarks.toUpperCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortMode === 'SIM_DESC') return getLogSimFlightTimeMs(b) - getLogSimFlightTimeMs(a);
        if (sortMode === 'SIM_ASC') return getLogSimFlightTimeMs(a) - getLogSimFlightTimeMs(b);
        if (sortMode === 'ARCHIVED_DESC') return getLogArchivedTimeMs(b) - getLogArchivedTimeMs(a);
        return getLogArchivedTimeMs(a) - getLogArchivedTimeMs(b);
      });
  }, [
    logs,
    fleet,
    searchQuery,
    airlineFilter,
    airportFilter,
    flightNoFilter,
    mapFilter,
    sortMode,
  ]);

  const handleCopyRoute = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleQuickFillFromRoute = (flightCode: string) => {
    const clean = flightCode.trim().toUpperCase();
    setFlightNo(clean);
    const matchedOut = routes.find((r) => r.outboundFlightNo === clean);
    if (matchedOut) {
      setDepIcao(matchedOut.hubIcao);
      setArrIcao(matchedOut.destIcao);
      return;
    }
    const matchedIn = routes.find((r) => r.inboundFlightNo === clean);
    if (matchedIn) {
      setDepIcao(matchedIn.destIcao);
      setArrIcao(matchedIn.hubIcao);
    }
  };

  const handlePlanParsedForLog = (parsed: ParsedFlightPlan) => {
    if (parsed.flightNo) setFlightNo(parsed.flightNo);
    setDepIcao(parsed.depIcao);
    setArrIcao(parsed.arrIcao);
    if (parsed.altnIcao) setAltnIcao(parsed.altnIcao);
    if (parsed.airacCycle) setAiracCycle(parsed.airacCycle);
    if (parsed.routeString) setRouteString(parsed.routeString);
    if (parsed.remarksSummary) setRemarks(parsed.remarksSummary);
    setTrackPoints(parsed.trackPoints);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ac = fleet.find((a) => a.registration === aircraftReg);
    const atdIso = utcInputToIso(atdInput);
    const ataIso = utcInputToIso(ataInput);
    const duration = diffMinutesUtc(atdIso, ataIso);
    const arrMeta = resolveAirportMeta(arrIcao, customAirports);
    const depMeta = resolveAirportMeta(depIcao, customAirports);
    const cityLabel =
      arrIcao.toUpperCase() === (profile.homeBase || 'VHHH') ? depMeta.city : arrMeta.city;
    const nowIso = new Date().toISOString();

    const entry: FlightLogEntry = {
      id: `log-${Date.now()}`,
      flightNo: flightNo.trim().toUpperCase(),
      airlineIcao: inferAirlineIcao(flightNo, fleet, aircraftReg),
      aircraftReg,
      aircraftType: ac?.type || 'A35K',
      crewRole,
      depIcao: depIcao.trim().toUpperCase(),
      arrIcao: arrIcao.trim().toUpperCase(),
      altnIcao: altnIcao.trim().toUpperCase() || undefined,
      city: cityLabel,
      airacCycle: airacCycle.trim().toUpperCase() || DEFAULT_AIRAC_CYCLE,
      routeString: routeString.trim().toUpperCase(),
      routeTag,
      atdUtc: atdIso,
      ataUtc: ataIso,
      durationMinutes: duration,
      remarks: remarks.trim(),
      trackPoints,
      archivedAt: nowIso,
      createdAtUtc: nowIso,
    };

    onManualAddLog(entry, syncFleet);
    setShowAddModal(false);
    setRouteString('');
    setAltnIcao('');
    setRemarks('');
    setTrackPoints(undefined);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            {t.logbook.title}
          </h1>
          {t.logbook.subtitle && (
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">{t.logbook.subtitle}</p>
          )}
        </div>

        <button
          onClick={() => {
            const simNowIso = getActiveClockIso(profile);
            setAtaInput(isoToUtcInput(simNowIso));
            setAtdInput(isoToUtcInput(addMinutesUtc(simNowIso, -390)));
            setShowAddModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/30 text-xs font-semibold text-white shadow-lg shadow-[#006564]/20 transition self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>{t.logbook.manualAddBtn}</span>
        </button>
      </div>

      {/* Dedicated Aircraft Statistics Banner (when navigated from FleetView) */}
      {focusedAircraftBanner && (
        <div className="rounded-2xl bg-gradient-to-r from-[#006564]/35 via-[#111827] to-[#111827] border border-[#38BDF8]/40 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono">
            <span className="inline-flex items-center gap-1.5 text-base font-bold text-white">
              <Plane className="w-4 h-4 text-[#38BDF8]" />
              <span>{focusedAircraftBanner.registration}</span>
            </span>
            <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
              {focusedAircraftBanner.type}
            </span>
            <span className="text-xs px-2 py-0.5 rounded bg-[#006564]/40 text-[#38BDF8] border border-[#006564]">
              {focusedAircraftBanner.airlineIcao}
            </span>
            <span className="text-slate-600 hidden sm:inline">|</span>
            <span className="text-xs sm:text-sm text-slate-300 font-sans">
              {isZh ? '累计执飞' : 'Total'}{' '}
              <strong className="font-mono text-emerald-400">
                {formatDurationMinutes(focusedAircraftBanner.totalMinutes)}
              </strong>{' '}
              · {isZh ? '完成' : ''}{' '}
              <strong className="font-mono text-[#38BDF8]">
                {focusedAircraftBanner.totalCycles}
              </strong>{' '}
              {t.fleet.cyclesUnit}
            </span>
          </div>

          <button
            type="button"
            onClick={onClearMapFilter}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 transition"
          >
            <span>{t.logbook.clearMapFilter}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible Captain Career Overview (Default Collapsed, Pure CSS/SVG, SSOT PIC-only) */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden shadow-md">
        <button
          type="button"
          onClick={() => setShowCareerOverview((prev) => !prev)}
          className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-800/40 transition"
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-white">
            {showCareerOverview ? (
              <ChevronDown className="w-4 h-4 text-[#38BDF8] shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-[#38BDF8] shrink-0" />
            )}
            <BarChart3 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{t.logbook.careerOverviewToggle}</span>
          </div>
          <div className="font-mono text-[11px] text-slate-400 flex items-center gap-2">
            <span>
              <strong className="text-[#38BDF8]">{careerStats.picLegsCount}</strong>{' '}
              {t.fleet.cyclesUnit}
            </span>
            <span>·</span>
            <span>
              <strong className="text-emerald-400">{careerStats.uniqueAirportsCount}</strong>{' '}
              {isZh ? '座机场' : 'airports'}
            </span>
          </div>
        </button>

        {showCareerOverview && (
          <div className="px-4 pb-4 pt-2 border-t border-slate-800/80">
            {careerStats.picLegsCount === 0 ? (
              <p className="text-xs text-slate-400 py-2">{t.logbook.careerNoData}</p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
                {/* 1. Core Records Card */}
                <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3.5 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <Award className="w-3.5 h-3.5" />
                    <span>{t.logbook.careerLongestFlight}</span>
                  </div>
                  {careerStats.longest && (
                    <div className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-white">
                          {careerStats.longest.flightNo} · {careerStats.longest.depIcao}→
                          {careerStats.longest.arrIcao}
                        </span>
                        <span className="font-mono text-base font-extrabold text-emerald-400 whitespace-nowrap">
                          {formatDurationMinutes(careerStats.longest.durationMinutes)}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {careerStats.longest.aircraftReg} ({careerStats.longest.aircraftType})
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                    <div className="rounded-lg bg-[#111827] border border-slate-800 px-2.5 py-2">
                      <div className="text-[10px] text-slate-400">{t.logbook.careerTotalLegs}</div>
                      <div className="font-mono text-base font-bold text-[#38BDF8] mt-0.5">
                        {careerStats.picLegsCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#111827] border border-slate-800 px-2.5 py-2">
                      <div className="text-[10px] text-slate-400">
                        {t.logbook.careerUniqueAirports}
                      </div>
                      <div className="font-mono text-base font-bold text-emerald-400 mt-0.5">
                        {careerStats.uniqueAirportsCount}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Top 5 Visited Airports (Pure CSS slim bars) */}
                <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-200">
                    {t.logbook.careerTopAirports}
                  </div>
                  <div className="space-y-2">
                    {careerStats.topAirports.map((ap) => {
                      const maxVisits = careerStats.topAirports[0]?.count || 1;
                      const pct = Math.max(8, Math.round((ap.count / maxVisits) * 100));
                      return (
                        <div key={ap.icao} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span className="text-slate-200 truncate pr-2">
                              <strong className="text-[#38BDF8]">{ap.icao}</strong>{' '}
                              <span className="font-sans text-slate-400">{ap.city}</span>
                            </span>
                            <span className="text-slate-300 whitespace-nowrap">
                              {ap.count} {t.map.timesUnit}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#008987] to-[#38BDF8]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Recent Monthly Hours Distribution (Last 6 Recorded Months, Pure CSS bars) */}
                <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3.5 flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      {t.logbook.careerMonthlyHours}
                    </span>
                    {selectedMonthKey && (() => {
                      const found = careerStats.recentMonths.find(
                        (m) => m.month === selectedMonthKey
                      );
                      if (!found) return null;
                      return (
                        <span className="font-mono text-[11px] text-emerald-400 whitespace-nowrap">
                          {found.month}: {formatDurationMinutes(found.minutes)}
                        </span>
                      );
                    })()}
                  </div>

                  <div className="h-28 flex items-end justify-around gap-2 pt-4">
                    {careerStats.recentMonths.map((item) => {
                      const heightPct = Math.max(
                        12,
                        Math.round((item.minutes / careerStats.maxMonthMinutes) * 100)
                      );
                      const hoursLabel = `${(item.minutes / 60).toFixed(1)}h`;
                      const isSelected = selectedMonthKey === item.month;
                      return (
                        <button
                          key={item.month}
                          type="button"
                          onClick={() =>
                            setSelectedMonthKey((prev) =>
                              prev === item.month ? null : item.month
                            )
                          }
                          title={`${item.month}: ${formatDurationMinutes(item.minutes)} (${item.legs} ${t.fleet.cyclesUnit})`}
                          className="flex-1 h-full flex flex-col items-center justify-end gap-1 group"
                        >
                          <span className="font-mono text-[10px] text-slate-400 group-hover:text-white transition whitespace-nowrap">
                            {hoursLabel}
                          </span>
                          <div className="w-full max-w-[30px] flex-1 flex items-end">
                            <div
                              className={`w-full rounded-t-md transition-all ${
                                isSelected
                                  ? 'bg-emerald-400'
                                  : 'bg-[#38BDF8]/75 group-hover:bg-[#38BDF8]'
                              }`}
                              style={{ height: `${heightPct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                            {item.month.slice(2)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Multi-Dimensional Filter & Dual-Time Sort Bar */}
      <div className="rounded-2xl bg-[#111827] p-3.5 border border-slate-800 space-y-2.5">
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {/* Airline Filter */}
          <select
            value={airlineFilter}
            onChange={(e) => setAirlineFilter(e.target.value)}
            aria-label={t.logbook.allAirlines}
            className="h-9 rounded-xl bg-[#0B0F19] border border-slate-700/80 px-2.5 font-sans text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="ALL">
              {t.logbook.allAirlines} ({airlineList.length})
            </option>
            {airlineList.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>

          {/* Airport Filter */}
          <select
            value={airportFilter}
            onChange={(e) => setAirportFilter(e.target.value)}
            aria-label={t.logbook.allAirports}
            className="h-9 rounded-xl bg-[#0B0F19] border border-slate-700/80 px-2.5 font-mono text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="ALL">
              {t.logbook.allAirports} ({airportList.length})
            </option>
            {airportList.map((icao) => (
              <option key={icao} value={icao}>
                {icao} · {resolveAirportMeta(icao, customAirports).city}
              </option>
            ))}
          </select>

          {/* 4-Way Dual-Time Sort */}
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as LogSortMode)}
            aria-label="Sort Logs"
            className="h-9 rounded-xl bg-[#0B0F19] border border-slate-700/80 px-2.5 font-sans text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="SIM_DESC">{t.logbook.sortSimDesc}</option>
            <option value="SIM_ASC">{t.logbook.sortSimAsc}</option>
            <option value="ARCHIVED_DESC">{t.logbook.sortArchivedDesc}</option>
            <option value="ARCHIVED_ASC">{t.logbook.sortArchivedAsc}</option>
          </select>

          {/* Search Box */}
          <div className="relative col-span-2 sm:col-span-2 lg:col-span-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.logbook.searchPlaceholder}
              className="w-full h-9 pl-8 pr-7 rounded-xl bg-[#0B0F19] border border-slate-700/80 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Active Contextual Filter Chips */}
        {(flightNoFilter || (mapFilter && mapFilter.mode !== 'aircraft')) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/70">
            {flightNoFilter && (
              <button
                type="button"
                onClick={() => setFlightNoFilter(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40 hover:bg-[#38BDF8]/30 transition"
              >
                <span>
                  {t.logbook.clearFlightFilter}: {flightNoFilter}
                </span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {mapFilter && mapFilter.mode !== 'aircraft' && (
              <button
                type="button"
                onClick={onClearMapFilter}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition"
              >
                <span>
                  {mapFilter.mode === 'route'
                    ? `${t.logbook.filterRouteLabel}: ${mapFilter.depIcao}↔${mapFilter.arrIcao}`
                    : mapFilter.mode === 'departure'
                    ? `${t.logbook.filterDepLabel}: ${mapFilter.depIcao}`
                    : `${t.logbook.filterArrLabel}: ${mapFilter.arrIcao}`}
                </span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Log Entries List (Clear Hierarchy: Prominent 24h Times & Duration, Collapsed Route/Remarks) */}
      {filteredLogs.length === 0 ? (
        <div className="rounded-2xl bg-[#111827]/90 border border-dashed border-slate-700/80 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center mx-auto text-[#38BDF8]">
            <BookOpen className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-white">{t.logbook.emptyTitle}</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
            {t.logbook.emptyDesc}
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredLogs.map((log) => {
            const depMeta = resolveAirportMeta(log.depIcao, customAirports);
            const arrMeta = resolveAirportMeta(log.arrIcao, customAirports);
            const logAirline = inferAirlineIcao(
              log.flightNo,
              fleet,
              log.aircraftReg,
              log.airlineIcao
            );
            const versionsForFlight = flightVersionCounts[log.flightNo] || 1;
            const isExpanded = Boolean(expandedIds[log.id]);
            const hasDetails = Boolean(
              log.routeString || log.remarks || log.altnIcao || hasAnyOoooIData(log.oooi)
            );

            return (
              <div
                key={log.id}
                className="rounded-2xl bg-[#111827] border border-slate-800 hover:border-slate-700 transition p-4 sm:p-5 shadow-lg space-y-3"
              >
                {/* Row 1: Compact Metadata Tags */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {logAirline}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFlightNoFilter((prev) => (prev === log.flightNo ? null : log.flightNo))
                      }
                      title={isZh ? '点击对比该航班历史记录' : 'Filter by flight number'}
                      className={`font-mono text-xs sm:text-sm font-bold px-2.5 py-0.5 rounded-md border transition ${
                        flightNoFilter === log.flightNo
                          ? 'bg-[#38BDF8] text-slate-950 border-[#38BDF8]'
                          : 'bg-[#006564]/40 text-[#38BDF8] border-[#006564] hover:border-[#38BDF8]'
                      }`}
                    >
                      {log.flightNo}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyRoute(`fno-${log.id}`, log.flightNo)}
                      title={isZh ? '复制航班号' : 'Copy Flight No'}
                      className="p-1 rounded bg-slate-800/70 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                    >
                      {copiedId === `fno-${log.id}` ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                    <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-800 text-white border border-slate-700 whitespace-nowrap">
                      {log.aircraftReg} · {log.aircraftType}
                    </span>
                    {log.routeTag && (
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded border whitespace-nowrap ${
                          ROUTE_TAG_STYLES[log.routeTag] ||
                          'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {log.routeTag}
                      </span>
                    )}
                    {log.crewRole === 'DEADHEAD' && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 whitespace-nowrap">
                        DEADHEAD
                      </span>
                    )}
                    {log.legSequenceLabel && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/35 whitespace-nowrap">
                        {isZh ? `联程 ${log.legSequenceLabel}` : `Chain ${log.legSequenceLabel}`}
                      </span>
                    )}
                    {log.isFifthFreedom && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35 whitespace-nowrap">
                        {isZh ? '第五航权' : '5th Freedom'}
                      </span>
                    )}
                    {versionsForFlight > 1 && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                        {isZh ? `${versionsForFlight} 次记录` : `${versionsForFlight} logs`}
                      </span>
                    )}
                  </div>
                </div>

                {/* Row 2: Hero Core Flight Time & 24h Timestamps Highlight Block */}
                <div className="grid grid-cols-1 md:grid-cols-7 gap-3 bg-[#0B0F19] rounded-xl p-3.5 sm:p-4 border border-slate-800/90 items-center">
                  {/* Origin & Prominent 24h ATD */}
                  <div className="md:col-span-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono text-xl font-extrabold text-white tracking-tight">
                        {log.depIcao}
                      </span>
                      <span className="text-xs text-slate-300 whitespace-nowrap">
                        {depMeta.city} ({depMeta.iata})
                      </span>
                    </div>
                    <div className="font-mono text-sm font-bold text-[#38BDF8] mt-1 whitespace-nowrap">
                      ATD {formatUtcZulu(log.atdUtc)}
                    </div>
                    <div className="font-mono text-xs text-slate-300 mt-0.5">
                      <LocalTime24Compact
                        isoUtc={log.atdUtc}
                        icao={log.depIcao}
                        customAirports={customAirports}
                      />
                    </div>
                  </div>

                  {/* Center: Bold Hero Flight Duration */}
                  <div className="md:col-span-1 flex md:flex-col items-center justify-between md:justify-center gap-1 py-1.5 md:py-0 border-y md:border-y-0 border-slate-800/70">
                    <span className="font-mono text-lg sm:text-xl font-extrabold text-emerald-400 tracking-tight whitespace-nowrap">
                      {formatDurationMinutes(log.durationMinutes)}
                    </span>
                    <div className="flex items-center gap-1 text-slate-500">
                      <div className="h-px w-6 bg-slate-700" />
                      <ArrowRight className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <div className="h-px w-6 bg-slate-700" />
                    </div>
                  </div>

                  {/* Destination & Prominent 24h ATA */}
                  <div className="md:col-span-3 md:text-right">
                    <div className="flex flex-wrap items-baseline md:justify-end gap-2">
                      <span className="text-xs text-slate-300 whitespace-nowrap order-2 md:order-1">
                        {arrMeta.city} ({arrMeta.iata})
                      </span>
                      <span className="font-mono text-xl font-extrabold text-white tracking-tight order-1 md:order-2">
                        {log.arrIcao}
                      </span>
                    </div>
                    <div className="font-mono text-sm font-bold text-emerald-300 mt-1 whitespace-nowrap">
                      ATA {formatUtcZulu(log.ataUtc)}
                    </div>
                    <div className="font-mono text-xs text-slate-300 mt-0.5">
                      <LocalTime24Compact
                        isoUtc={log.ataUtc}
                        icao={log.arrIcao}
                        customAirports={customAirports}
                      />
                    </div>
                  </div>
                </div>

                {/* Row 3: Compact Bottom Actions (Foldable Route & Remarks + Edit/Delete) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => toggleExpandLog(log.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                      isExpanded
                        ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40'
                        : 'bg-[#0B0F19] hover:bg-slate-800 text-slate-300 border-slate-800'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>
                      {isExpanded ? t.logbook.hideRouteDetails : t.logbook.toggleRouteDetails}
                    </span>
                    {!isExpanded && log.altnIcao && (
                      <span className="font-mono text-[10px] text-amber-300/90">
                        · ALTN {log.altnIcao}
                      </span>
                    )}
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDetailLog(log)}
                      title={t.routes.routeDetailsBtn}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 text-xs text-slate-200 border border-slate-700/80 transition whitespace-nowrap"
                    >
                      <MapIcon className="w-3 h-3 text-[#38BDF8]" />
                      <span>{t.routes.routeDetailsBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(log)}
                      title={t.logbook.editLogBtn}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700 transition"
                    >
                      <Pencil className="w-3 h-3 text-[#38BDF8]" />
                      <span>{t.logbook.editLogBtn}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            isZh
                              ? `确定删除 ${log.flightNo} (${log.depIcao}→${log.arrIcao}) 的历史日志吗？删除后将自动重新计算该机累计工时。`
                              : `Delete flight log ${log.flightNo} (${log.depIcao}→${log.arrIcao})? Fleet hours will auto-reconcile.`
                          )
                        ) {
                          onDeleteLog(log.id);
                        }
                      }}
                      title={isZh ? '删除此条日志' : 'Delete log'}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/30 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Collapsible Route String, ALTN & Remarks */}
                {isExpanded && (
                  <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <div className="flex flex-wrap items-center gap-2 font-mono">
                        <span className="uppercase tracking-wider">
                          ARCHIVED ROUTE STRING
                        </span>
                        {log.altnIcao && (
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 border border-slate-700">
                            ALTN {log.altnIcao}
                          </span>
                        )}
                      </div>
                      {log.routeString && (
                        <button
                          type="button"
                          onClick={() => handleCopyRoute(log.id, log.routeString)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 transition"
                        >
                          {copiedId === log.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-300">{t.logbook.copied}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>{t.logbook.copyRoute}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    <div className="rounded-xl bg-[#0B0F19] border border-slate-800 px-3.5 py-2.5 text-xs text-slate-200">
                      <RouteTokenDisplay
                        routeString={log.routeString}
                        emptyText={
                          isZh
                            ? '（当次未记录详细航路字符串）'
                            : '(No route string archived)'
                        }
                      />
                    </div>

                    {hasAnyOoooIData(log.oooi) && log.oooi && (
                      <div className="rounded-xl bg-[#0B0F19] border border-slate-800 px-3.5 py-2.5 space-y-2 text-[11px] font-mono">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                          <span className="text-[10px] uppercase tracking-wider text-[#38BDF8] font-semibold">
                            {isZh
                              ? '节点时间 (OOOI / TOC / S/C / TOD)'
                              : 'FLIGHT EVENTS (OOOI / TOC / S/C / TOD)'}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {log.oooi.blockTimeMin !== undefined && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 whitespace-nowrap">
                                BLK {formatDurationMinutes(log.oooi.blockTimeMin)}
                              </span>
                            )}
                            {log.oooi.flightTimeMin !== undefined && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 whitespace-nowrap">
                                FLT {formatDurationMinutes(log.oooi.flightTimeMin)}
                              </span>
                            )}
                            {log.oooi.touchdownFpm !== undefined && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/35 whitespace-nowrap">
                                TD {log.oooi.touchdownFpm} fpm
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
                          {log.oooi.outUtc && (
                            <span className="whitespace-nowrap">
                              <span className="text-slate-500">OUT</span>{' '}
                              {formatUtcZulu(log.oooi.outUtc)}
                            </span>
                          )}
                          {log.oooi.offUtc && (
                            <span className="whitespace-nowrap">
                              <span className="text-slate-500">OFF</span>{' '}
                              {formatUtcZulu(log.oooi.offUtc)}
                            </span>
                          )}
                          {log.oooi.tocUtc && (
                            <span className="whitespace-nowrap text-sky-300">
                              <span className="text-slate-500">TOC</span>{' '}
                              {formatUtcZulu(log.oooi.tocUtc)}
                              {log.oooi.tocFl ? ` FL${log.oooi.tocFl}` : ''}
                            </span>
                          )}
                          {log.oooi.stepClimbs &&
                            log.oooi.stepClimbs.map((sc, idx) => (
                              <span
                                key={`${sc.startUtc}-${idx}`}
                                className="whitespace-nowrap text-violet-300"
                              >
                                <span className="text-slate-500">S/C</span> FL{sc.fromFl}→FL
                                {sc.toFl} ({formatUtcZulu(sc.reachedUtc)})
                              </span>
                            ))}
                          {log.oooi.todUtc && (
                            <span className="whitespace-nowrap text-amber-300">
                              <span className="text-slate-500">TOD</span>{' '}
                              {formatUtcZulu(log.oooi.todUtc)}
                              {log.oooi.todFl ? ` FL${log.oooi.todFl}` : ''}
                            </span>
                          )}
                          {log.oooi.onUtc && (
                            <span className="whitespace-nowrap">
                              <span className="text-slate-500">ON</span>{' '}
                              {formatUtcZulu(log.oooi.onUtc)}
                            </span>
                          )}
                          {log.oooi.inUtc && (
                            <span className="whitespace-nowrap">
                              <span className="text-slate-500">IN</span>{' '}
                              {formatUtcZulu(log.oooi.inUtc)}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {sanitizeLegacyAiracText(log.remarks) && (
                      <div className="text-xs text-slate-300 bg-slate-900/70 border border-slate-800/80 rounded-lg px-3 py-2">
                        <span className="text-slate-500 mr-1.5">{t.logbook.remarksLabel}:</span>
                        {sanitizeLegacyAiracText(log.remarks)}
                      </div>
                    )}

                    {!hasDetails && (
                      <div className="text-xs text-slate-500">
                        {isZh ? '暂无额外航路或备注信息。' : 'No route string or remarks recorded.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Archived Log Modal */}
      {editingLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-[#111827] border border-slate-700 shadow-2xl overflow-hidden my-8">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  {t.logbook.editModalTitle} ·{' '}
                  <span className="font-mono text-[#38BDF8]">{editingLog.flightNo}</span>
                </h2>
                <p className="text-[11px] font-mono text-slate-400">
                  {editingLog.depIcao} → {editingLog.arrIcao} · {editingLog.aircraftReg}
                </p>
              </div>
              <button
                onClick={() => setEditingLog(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">ALTN</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={editAltnIcao}
                    onChange={(e) => setEditAltnIcao(e.target.value.toUpperCase())}
                    placeholder="YBTL"
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-amber-300 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '航路标签' : 'Tag'}
                  </label>
                  <select
                    value={editRouteTag}
                    onChange={(e) => setEditRouteTag(e.target.value as RouteTag)}
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-white"
                  >
                    <option value="标准航路">标准航路</option>
                    <option value="延长绕飞">延长绕飞</option>
                    <option value="备降/改航">备降/改航</option>
                    <option value="测试">测试</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {isZh ? '航路字符串 (Route String)' : 'Route String'}
                </label>
                <textarea
                  rows={3}
                  value={editRouteString}
                  onChange={(e) => setEditRouteString(e.target.value.toUpperCase())}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {t.logbook.remarksLabel}
                </label>
                <textarea
                  rows={2}
                  value={editRemarks}
                  onChange={(e) => setEditRemarks(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
                />
              </div>

              <p className="text-[11px] text-slate-400 bg-[#0B0F19] border border-slate-800 rounded-lg px-3 py-2">
                {t.logbook.editTimeNote}
              </p>

              <div className="pt-2 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingLog(null)}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300"
                >
                  {isZh ? '取消' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white"
                >
                  {t.logbook.saveEditBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Add Flight Log Modal (Uses Strict 24h UtcDatetimePicker) */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl bg-[#111827] border border-slate-700 shadow-2xl overflow-hidden my-8">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">{t.logbook.manualAddBtn}</h2>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleManualSubmit}
              className="p-5 space-y-4 max-h-[82vh] overflow-y-auto"
            >
              <FlightPlanDropzone
                onParsed={handlePlanParsedForLog}
                simbriefUsername={profile.simbriefUsername}
                onSaveSimbriefUsername={onSaveSimbriefUsername}
                compact
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '航班号' : 'Flight No'}
                  </label>
                  <input
                    type="text"
                    required
                    value={flightNo}
                    onChange={(e) => handleQuickFillFromRoute(e.target.value)}
                    placeholder="CX147"
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-white uppercase"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '执飞注册号' : 'Aircraft Reg'}
                  </label>
                  <select
                    value={aircraftReg}
                    onChange={(e) => setAircraftReg(e.target.value)}
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs font-sans text-white"
                  >
                    {fleet.map((ac) => (
                      <option key={ac.registration} value={ac.registration}>
                        {ac.registration} ({ac.type})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '起飞机场' : 'Origin'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={depIcao}
                    onChange={(e) => setDepIcao(e.target.value.toUpperCase())}
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '落地机场' : 'Arrival'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={arrIcao}
                    onChange={(e) => setArrIcao(e.target.value.toUpperCase())}
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">ALTN</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={altnIcao}
                    onChange={(e) => setAltnIcao(e.target.value.toUpperCase())}
                    placeholder="YBTL"
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-amber-300 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '航路标签' : 'Tag'}
                  </label>
                  <select
                    value={routeTag}
                    onChange={(e) => setRouteTag(e.target.value as RouteTag)}
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-white"
                  >
                    <option value="标准航路">标准航路</option>
                    <option value="延长绕飞">延长绕飞</option>
                    <option value="备降/改航">备降/改航</option>
                    <option value="测试">测试</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '实际起飞 ATD (UTC 24h)' : 'Actual ATD (UTC 24h)'}
                  </label>
                  <UtcDatetimePicker
                    value={atdInput}
                    onChange={setAtdInput}
                    accent="sky"
                    ariaLabel="Manual Log ATD UTC"
                    className="w-full justify-between"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '实际落地 ATA (UTC 24h)' : 'Actual ATA (UTC 24h)'}
                  </label>
                  <UtcDatetimePicker
                    value={ataInput}
                    onChange={setAtaInput}
                    accent="emerald"
                    ariaLabel="Manual Log ATA UTC"
                    className="w-full justify-between"
                  />
                </div>
              </div>

              <div className="text-xs font-mono text-slate-400">
                {isZh ? '自动计算空中耗时:' : 'Calculated Flight Time:'}{' '}
                <strong className="text-emerald-400">
                  {formatDurationMinutes(
                    diffMinutesUtc(utcInputToIso(atdInput), utcInputToIso(ataInput))
                  )}
                </strong>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {isZh ? '当次完整航路字符串 (Route String)' : 'Route String'}
                </label>
                <textarea
                  rows={3}
                  value={routeString}
                  onChange={(e) => setRouteString(e.target.value.toUpperCase())}
                  placeholder="VHHH DALO1A DALOL V642 NOMAN A461 AVMUP ... YBCS"
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {t.logbook.remarksLabel}
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="FL350, BLOCK 56.7T"
                  className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs text-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncFleet && crewRole === 'PIC'}
                    disabled={crewRole === 'DEADHEAD'}
                    onChange={(e) => setSyncFleet(e.target.checked)}
                    className="rounded border-slate-600 bg-[#0B0F19] text-[#006564]"
                  />
                  <span>
                    {isZh
                      ? '更新该注册号停场位置并同步统计'
                      : 'Update aircraft location & sync stats'}
                  </span>
                </label>
                <select
                  value={crewRole}
                  onChange={(e) => setCrewRole(e.target.value as CrewRole)}
                  className="h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-white"
                >
                  <option value="PIC">
                    {isZh ? 'PIC 主驾 (计入工时)' : 'PIC (Counts Hours)'}
                  </option>
                  <option value="DEADHEAD">
                    {isZh ? 'DEADHEAD 乘机/备用 (不计工时)' : 'DEADHEAD (No Hours)'}
                  </option>
                </select>
              </div>

              <div className="pt-2 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300"
                >
                  {isZh ? '取消' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white"
                >
                  {isZh ? '归档写入日志' : 'Save Log Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Localized 2D Log Detail Modal */}
      {detailLog && (
        <RouteDetailModal
          mode="log"
          log={detailLog}
          profile={profile}
          customAirports={customAirports}
          onClose={() => setDetailLog(null)}
        />
      )}
    </div>
  );
};
