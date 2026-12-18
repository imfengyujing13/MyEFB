import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  FileText,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { DEFAULT_AIRAC_CYCLE } from '../data/seedData';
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
import {
  addMinutesUtc,
  diffMinutesUtc,
  formatAirportLocal,
  formatDurationMinutes,
  formatUtcZulu,
  getActiveClockIso,
  isoToUtcInput,
  resolveAirportMeta,
  utcInputToIso,
} from '../utils/timeUtils';
import { FlightPlanDropzone } from './FlightPlanDropzone';
import { RouteTokenDisplay } from './RouteTokenDisplay';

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

const ROUTE_TAG_STYLES: Record<RouteTag, string> = {
  标准航路: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  延长绕飞: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  '备降/改航': 'bg-red-500/15 text-red-300 border-red-500/30',
  测试: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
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
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [airacFilter, setAiracFilter] = useState<string>('ALL');
  const [flightNoFilter, setFlightNoFilter] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);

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
    setEditRemarks(log.remarks || '');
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
  const [flightNo, setFlightNo] = useState<string>('CX147');
  const [aircraftReg, setAircraftReg] = useState<string>('B-LXS');
  const [depIcao, setDepIcao] = useState<string>('VHHH');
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

  const airacList = useMemo(() => {
    const set = new Set<string>(logs.map((l) => l.airacCycle));
    return ['ALL', ...Array.from(set).sort().reverse()];
  }, [logs]);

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
    return [...logs]
      .sort((a, b) => new Date(b.ataUtc).getTime() - new Date(a.ataUtc).getTime())
      .filter((l) => {
        if (airacFilter !== 'ALL' && l.airacCycle !== airacFilter) return false;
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
            if (l.aircraftReg !== mapFilter.aircraftReg) return false;
          }
        }
        if (!q) return true;
        return (
          l.flightNo.toUpperCase().includes(q) ||
          l.depIcao.toUpperCase().includes(q) ||
          l.arrIcao.toUpperCase().includes(q) ||
          (l.altnIcao || '').toUpperCase().includes(q) ||
          l.aircraftReg.toUpperCase().includes(q) ||
          l.airacCycle.toUpperCase().includes(q) ||
          l.routeString.toUpperCase().includes(q) ||
          l.city.toUpperCase().includes(q) ||
          l.remarks.toUpperCase().includes(q)
        );
      });
  }, [logs, searchQuery, airacFilter, flightNoFilter, mapFilter]);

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
    if (parsed.flightNo) {
      setFlightNo(parsed.flightNo);
    }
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
      arrIcao.toUpperCase() === 'VHHH' ? depMeta.city : arrMeta.city;

    const entry: FlightLogEntry = {
      id: `log-${Date.now()}`,
      flightNo: flightNo.trim().toUpperCase(),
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
      createdAtUtc: new Date().toISOString(),
    };

    onManualAddLog(entry, syncFleet);
    setShowAddModal(false);
    setRouteString('');
    setAltnIcao('');
    setRemarks('');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            {t.logbook.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            {t.logbook.subtitle}
          </p>
        </div>

        <button
          onClick={() => {
            const simNowIso = getActiveClockIso(profile);
            setAtaInput(isoToUtcInput(simNowIso));
            setAtdInput(isoToUtcInput(addMinutesUtc(simNowIso, -390)));
            setShowAddModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/30 text-xs font-semibold text-white shadow-lg shadow-[#006564]/20 transition self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>{t.logbook.manualAddBtn}</span>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#111827] p-3.5 rounded-2xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-400 mr-1 flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>{t.logbook.airacFilterLabel}:</span>
          </span>
          {airacList.map((cycle) => (
            <button
              key={cycle}
              onClick={() => setAiracFilter(cycle)}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono transition ${
                airacFilter === cycle
                  ? 'bg-[#006564] text-white border border-[#38BDF8]/40'
                  : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {cycle === 'ALL' ? `${t.logbook.allLogs} (${logs.length})` : `AIRAC ${cycle}`}
            </button>
          ))}
          {flightNoFilter && (
            <button
              onClick={() => setFlightNoFilter(null)}
              className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40 hover:bg-[#38BDF8]/30 transition"
              title="点击清除航班号对比筛选"
            >
              <span>{t.logbook.clearFlightFilter}: {flightNoFilter}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {mapFilter && (
            <button
              onClick={onClearMapFilter}
              className="ml-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition"
              title={t.logbook.clearMapFilter}
            >
              <span>
                {mapFilter.mode === 'route'
                  ? `${t.logbook.filterRouteLabel}: ${mapFilter.depIcao}↔${mapFilter.arrIcao}`
                  : mapFilter.mode === 'departure'
                  ? `${t.logbook.filterDepLabel}: ${mapFilter.depIcao}`
                  : mapFilter.mode === 'arrival'
                  ? `${t.logbook.filterArrLabel}: ${mapFilter.arrIcao}`
                  : `${t.logbook.filterAircraftLabel}: ${mapFilter.aircraftReg}`}
              </span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="relative min-w-[270px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.logbook.searchPlaceholder}
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#0B0F19] border border-slate-700/80 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Log Entries List */}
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
        <div className="space-y-4">
          {filteredLogs.map((log) => {
            const depMeta = resolveAirportMeta(log.depIcao, customAirports);
            const arrMeta = resolveAirportMeta(log.arrIcao, customAirports);
            const versionsForFlight = flightVersionCounts[log.flightNo] || 1;

            return (
              <div
                key={log.id}
                className="rounded-2xl bg-[#111827] border border-slate-800 hover:border-slate-700 transition p-5 shadow-lg space-y-3.5"
              >
                {/* Top Metadata Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setFlightNoFilter((prev) =>
                          prev === log.flightNo ? null : log.flightNo
                        )
                      }
                      title="点击按此航班号筛选对比历史多版本航路"
                      className={`font-mono text-sm font-bold px-2.5 py-1 rounded-md border transition ${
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
                      title="复制航班号"
                      className="p-1 rounded bg-slate-800/70 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                    >
                      {copiedId === `fno-${log.id}` ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                    <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-md bg-slate-800 text-white border border-slate-700">
                      {log.aircraftReg} · {log.aircraftType}
                    </span>
                    <span className="font-mono text-xs px-2.5 py-1 rounded-md bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30">
                      AIRAC {log.airacCycle}
                    </span>
                    {log.altnIcao && (
                      <span className="font-mono text-xs px-2 py-1 rounded-md bg-slate-800/80 text-amber-300 border border-slate-700">
                        ALTN {log.altnIcao}
                      </span>
                    )}
                    {log.routeTag && (
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded border ${
                          ROUTE_TAG_STYLES[log.routeTag] ||
                          'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {log.routeTag}
                      </span>
                    )}
                    {log.crewRole === 'DEADHEAD' && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30">
                        乘机/备用 (DEADHEAD)
                      </span>
                    )}
                    {versionsForFlight > 1 && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        多版本航路 (共 {versionsForFlight} 次)
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-emerald-400">
                      {t.logbook.airborneTime} {formatDurationMinutes(log.durationMinutes)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditModal(log)}
                      title={t.logbook.editLogBtn}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[11px] text-slate-200 border border-slate-700 transition"
                    >
                      <Pencil className="w-3 h-3 text-[#38BDF8]" />
                      <span>{t.logbook.editLogBtn}</span>
                    </button>
                    <button
                      onClick={() => onDeleteLog(log.id)}
                      title="删除此条日志"
                      className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Airports & Actual Timestamps */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-[#0B0F19] rounded-xl p-3.5 border border-slate-800/90 items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-lg font-bold text-white">
                        {log.depIcao}
                      </span>
                      <span className="text-xs text-slate-400">
                        {depMeta.city} ({depMeta.iata})
                      </span>
                    </div>
                    <div className="font-mono text-xs text-[#38BDF8] mt-0.5">
                      ATD {formatUtcZulu(log.atdUtc)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {formatAirportLocal(log.atdUtc, log.depIcao, customAirports)}
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-2 text-slate-500">
                    <div className="h-px w-10 bg-slate-700" />
                    <ArrowRight className="w-4 h-4 text-[#38BDF8]" />
                    <div className="h-px w-10 bg-slate-700" />
                  </div>

                  <div className="md:text-right">
                    <div className="flex items-center md:justify-end gap-2">
                      <span className="text-xs text-slate-400">
                        {arrMeta.city} ({arrMeta.iata})
                      </span>
                      <span className="font-mono text-lg font-bold text-white">
                        {log.arrIcao}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-emerald-400 mt-0.5">
                      ATA {formatUtcZulu(log.ataUtc)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {formatAirportLocal(log.ataUtc, log.arrIcao, customAirports)}
                    </div>
                  </div>
                </div>

                {/* Archived Route String */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono uppercase tracking-wider flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>ARCHIVED ROUTE STRING (AIRAC {log.airacCycle})</span>
                    </span>
                    {log.routeString && (
                      <button
                        onClick={() => handleCopyRoute(log.id, log.routeString)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 transition"
                      >
                        {copiedId === log.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-300">已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>复制航路到 SimBrief</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <div className="rounded-xl bg-[#0B0F19] border border-slate-800 px-3.5 py-2.5 text-xs text-slate-200">
                    <RouteTokenDisplay
                      routeString={log.routeString}
                      emptyText="（当次未记录详细航路字符串）"
                    />
                  </div>
                </div>

                {log.remarks && (
                  <div className="text-xs text-slate-300 bg-slate-900/70 border border-slate-800/80 rounded-lg px-3 py-2">
                    <span className="text-slate-500 mr-1.5">运行备注:</span>
                    {log.remarks}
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
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">AIRAC 周期</label>
                  <input
                    type="text"
                    required
                    value={editAirac}
                    onChange={(e) => setEditAirac(e.target.value.toUpperCase())}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-[#38BDF8] font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">备降场 (ALTN)</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={editAltnIcao}
                    onChange={(e) => setEditAltnIcao(e.target.value.toUpperCase())}
                    placeholder="如 YBTL"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-amber-300 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">航路标签</label>
                  <select
                    value={editRouteTag}
                    onChange={(e) => setEditRouteTag(e.target.value as RouteTag)}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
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
                  航路字符串 (Route String)
                </label>
                <textarea
                  rows={3}
                  value={editRouteString}
                  onChange={(e) => setEditRouteString(e.target.value.toUpperCase())}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">运行备注</label>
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
                  取消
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

      {/* Manual Add Flight Log Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl bg-[#111827] border border-slate-700 shadow-2xl overflow-hidden my-8">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                手动补录历史飞行日志 (支持多版本 AIRAC 对比)
              </h2>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              <FlightPlanDropzone
                onParsed={handlePlanParsedForLog}
                simbriefUsername={profile.simbriefUsername}
                onSaveSimbriefUsername={onSaveSimbriefUsername}
                compact
              />

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">航班号</label>
                  <input
                    type="text"
                    required
                    value={flightNo}
                    onChange={(e) => handleQuickFillFromRoute(e.target.value)}
                    placeholder="CX147"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white uppercase"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">执飞注册号</label>
                  <select
                    value={aircraftReg}
                    onChange={(e) => setAircraftReg(e.target.value)}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                  >
                    {fleet.map((ac) => (
                      <option key={ac.registration} value={ac.registration}>
                        {ac.registration} ({ac.type})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">AIRAC 周期</label>
                  <input
                    type="text"
                    required
                    value={airacCycle}
                    onChange={(e) => setAiracCycle(e.target.value.toUpperCase())}
                    placeholder="2612"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-[#38BDF8] font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">起飞机场 (ICAO)</label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={depIcao}
                    onChange={(e) => setDepIcao(e.target.value.toUpperCase())}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">落地机场 (ICAO)</label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={arrIcao}
                    onChange={(e) => setArrIcao(e.target.value.toUpperCase())}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">备降场 (ALTN)</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={altnIcao}
                    onChange={(e) => setAltnIcao(e.target.value.toUpperCase())}
                    placeholder="如 YBTL"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-amber-300 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">航路标签</label>
                  <select
                    value={routeTag}
                    onChange={(e) => setRouteTag(e.target.value as RouteTag)}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
                  >
                    <option value="标准航路">标准航路</option>
                    <option value="延长绕飞">延长绕飞</option>
                    <option value="备降/改航">备降/改航</option>
                    <option value="测试">测试</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">实际起飞 ATD (UTC)</label>
                  <input
                    type="datetime-local"
                    required
                    value={atdInput}
                    onChange={(e) => setAtdInput(e.target.value)}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">实际落地 ATA (UTC)</label>
                  <input
                    type="datetime-local"
                    required
                    value={ataInput}
                    onChange={(e) => setAtaInput(e.target.value)}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <div className="text-xs font-mono text-slate-400">
                自动计算空中耗时:{' '}
                <strong className="text-emerald-400">
                  {formatDurationMinutes(
                    diffMinutesUtc(utcInputToIso(atdInput), utcInputToIso(ataInput))
                  )}
                </strong>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  当次完整航路字符串 (Route String)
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
                <label className="block text-xs text-slate-300 mb-1">天气 / 油量 / 备注</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="如 FL350, BLOCK 56.7T, 顺风 15kt"
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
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
                  <span>同步累加该注册号飞机的执飞工时、起降架次并更新停场位置</span>
                </label>
                <select
                  value={crewRole}
                  onChange={(e) => setCrewRole(e.target.value as CrewRole)}
                  className="rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 py-1 text-xs text-white"
                >
                  <option value="PIC">PIC 主驾 (计入工时)</option>
                  <option value="DEADHEAD">DEADHEAD 乘机/备用 (不计工时)</option>
                </select>
              </div>

              <div className="pt-2 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white"
                >
                  归档写入日志
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
