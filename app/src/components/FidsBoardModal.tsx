import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  Pause,
  PlaneLanding,
  PlaneTakeoff,
  Radio,
  Search,
  Send,
  Tv,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { AirportMeta, DispatchTask, PilotProfile } from '../types/efb';
import { formatLocalizedAirportCity } from '../utils/airportCityZh';
import { formatUtcHhMmZ } from '../utils/flightOpsUtils';
import {
  AirlineTimetableSnapshot,
  buildFidsRows,
  FidsRow,
  FidsRowStatus,
  ScheduledFlightSlot,
} from '../utils/scheduleTimetableEngine';
import {
  getActiveClockDate,
  getAirportLocalParts,
  resolveAirportMeta,
} from '../utils/timeUtils';

const UTC_MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

function formatFidsUtcClock(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const mon = UTC_MONTHS[date.getUTCMonth()] || 'JAN';
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${day} ${mon} ${hh}:${mm}:${ss}Z`;
}

function normalizeUtcOffset(offsetLabel?: string): string {
  const clean = (offsetLabel || '').trim();
  if (!clean || clean.toUpperCase() === 'UTC' || clean.toUpperCase() === 'GMT') {
    return 'UTC+0';
  }
  return clean;
}

interface FidsBoardModalProps {
  profile: PilotProfile;
  timetable: AirlineTimetableSnapshot;
  dispatches: DispatchTask[];
  simNowMs?: number;
  pilotOutstationIcao?: string | null;
  customAirports: Record<string, AirportMeta>;
  initialSearchQuery?: string;
  initialCategory?: 'ALL' | 'PAX' | 'CARGO';
  initialWindowHours?: 6 | 24;
  onClose: () => void;
  onClaimSlot: (slot: ScheduledFlightSlot, roundTrip: boolean) => void;
  onInspectAircraft: (registration: string) => void;
}

export const FidsBoardModal: React.FC<FidsBoardModalProps> = ({
  profile,
  timetable,
  dispatches,
  simNowMs,
  pilotOutstationIcao,
  customAirports,
  initialSearchQuery,
  initialCategory,
  initialWindowHours,
  onClose,
  onClaimSlot,
  onInspectAircraft,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const cleanOutstation =
    pilotOutstationIcao && pilotOutstationIcao.toUpperCase() !== homeBase
      ? pilotOutstationIcao.toUpperCase()
      : null;

  const [airportIcao, setAirportIcao] = useState<string>(homeBase);
  const [airportInput, setAirportInput] = useState<string>(homeBase);
  const [direction, setDirection] = useState<'DEP' | 'ARR'>('DEP');
  const [windowHours, setWindowHours] = useState<6 | 24>(initialWindowHours ?? 6);
  const [category, setCategory] = useState<'ALL' | 'PAX' | 'CARGO'>(initialCategory ?? 'ALL');
  const [searchQuery, setSearchQuery] = useState<string>(initialSearchQuery ?? '');
  const [clockTickMs, setClockTickMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setClockTickMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const liveClockDate = useMemo(() => {
    if (profile.clockMode === 'REAL' || profile.simAnchorUtc) {
      return getActiveClockDate(profile, clockTickMs);
    }
    return new Date(simNowMs ?? timetable.simNowMs ?? clockTickMs);
  }, [profile, clockTickMs, simNowMs, timetable.simNowMs]);

  const isSimClock = profile.clockMode !== 'REAL';
  const liveUtcStr = useMemo(() => formatFidsUtcClock(liveClockDate), [liveClockDate]);
  const liveStationLocal = useMemo(() => {
    const parts = getAirportLocalParts(liveClockDate, airportIcao, customAirports);
    return {
      timeShort: parts.timeShort,
      offset: normalizeUtcOffset(parts.offsetLabel),
    };
  }, [liveClockDate, airportIcao, customAirports]);
  const liveBaseLocal = useMemo(() => {
    if (airportIcao === homeBase) return null;
    const parts = getAirportLocalParts(liveClockDate, homeBase, customAirports);
    return {
      timeShort: parts.timeShort,
      offset: normalizeUtcOffset(parts.offsetLabel),
    };
  }, [liveClockDate, airportIcao, homeBase, customAirports]);

  const airportMeta = useMemo(
    () => resolveAirportMeta(airportIcao, customAirports),
    [airportIcao, customAirports]
  );
  const localizedStationCity = useMemo(
    () => formatLocalizedAirportCity(airportIcao, airportMeta.city, isZh, customAirports),
    [airportIcao, airportMeta.city, isZh, customAirports]
  );

  const rows = useMemo(
    () =>
      buildFidsRows(timetable, dispatches, {
        airportIcao,
        direction,
        windowHours,
        category,
        searchQuery,
      }),
    [timetable, dispatches, airportIcao, direction, windowHours, category, searchQuery]
  );

  const formatTimeDual = (isoUtc: string) => {
    const utcHm = formatUtcHhMmZ(isoUtc);
    const local = getAirportLocalParts(new Date(isoUtc), airportIcao, customAirports);
    const offset =
      !local.offsetLabel || local.offsetLabel.toUpperCase() === 'UTC'
        ? 'UTC+0'
        : local.offsetLabel;
    return {
      utc: utcHm,
      local: `${local.timeShort} LT`,
      offset,
    };
  };

  const getStatusBadge = (row: FidsRow) => {
    const map: Record<FidsRowStatus, { label: string; cls: string }> = {
      AIRBORNE: {
        label: row.progressPct !== undefined ? `${t.fids.statusAirborne} ${row.progressPct}%` : t.fids.statusAirborne,
        cls: 'bg-sky-500/18 text-sky-300 border-sky-400/45',
      },
      ESTIMATED: {
        label: row.progressPct !== undefined ? `${t.fids.statusEstimated} ${row.progressPct}%` : t.fids.statusEstimated,
        cls: 'bg-sky-500/18 text-sky-300 border-sky-400/45',
      },
      TURNAROUND: {
        label: t.fids.statusTurnaround,
        cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      },
      SCHEDULED: {
        label: t.fids.statusScheduled,
        cls: 'bg-slate-800 text-slate-300 border-slate-700',
      },
      USER_CLAIMED: {
        label: t.fids.statusUserClaimed,
        cls: 'bg-violet-500/20 text-violet-200 border-violet-400/50',
      },
      USER_OPERATING: {
        label: t.fids.statusUserActive,
        cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50',
      },
    };
    return map[row.status];
  };

  const applyAirportCode = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (clean.length === 4) {
      setAirportIcao(clean);
      setAirportInput(clean);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-5xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] rounded-t-2xl sm:rounded-2xl bg-[#0B0F19] border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 bg-gradient-to-r from-[#006564]/40 via-[#111827] to-[#111827] border-b border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-[#006564]/40 border border-[#38BDF8]/35 text-[#38BDF8] shrink-0">
                <Tv className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-white truncate">
                    {t.fids.title}
                  </h2>
                  <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-slate-800 text-[#38BDF8] border border-slate-700 whitespace-nowrap shrink-0">
                    {airportIcao} · {localizedStationCity}
                  </span>
                </div>
              </div>
            </div>

            {/* Desktop Live Sim/Real UTC & Station LT Clock (1440px single-line) */}
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0B0F19]/90 border border-slate-700/80 font-mono text-[11px] tabular-nums shrink-0">
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                  isSimClock
                    ? 'bg-[#006564]/55 text-emerald-200 border border-[#008987]/70'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {isSimClock && profile.simPaused ? (
                  <Pause className="w-2.5 h-2.5" />
                ) : (
                  <Clock className="w-2.5 h-2.5" />
                )}
                <span>
                  {isSimClock
                    ? profile.simPaused
                      ? `${t.fids.clockSim} ${t.fids.clockPaused}`
                      : profile.simRate && profile.simRate !== 1
                      ? `${t.fids.clockSim} ${profile.simRate}x`
                      : t.fids.clockSim
                    : t.fids.clockReal}
                </span>
              </span>
              <span className="text-white font-bold whitespace-nowrap">{liveUtcStr}</span>
              <span className="text-slate-700">|</span>
              <span className="text-emerald-300 font-semibold whitespace-nowrap">
                {airportIcao} {liveStationLocal.timeShort} LT · {liveStationLocal.offset}
              </span>
              {liveBaseLocal && (
                <>
                  <span className="text-slate-700">|</span>
                  <span className="text-slate-400 text-[10px] whitespace-nowrap">
                    {t.fids.baseClockLabel} {homeBase} {liveBaseLocal.timeShort} LT
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mobile 390px Live Clock Sub-Row (compact, zero overlap, zero horizontal overflow) */}
          <div className="flex md:hidden flex-wrap items-center gap-x-2 gap-y-1 mt-2 pt-2 border-t border-slate-800/80 font-mono text-[11px] tabular-nums">
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap ${
                isSimClock
                  ? 'bg-[#006564]/55 text-emerald-200 border border-[#008987]/70'
                  : 'bg-slate-800 text-slate-300 border border-slate-700'
              }`}
            >
              {isSimClock
                ? profile.simPaused
                  ? `${t.fids.clockSim} ⏸`
                  : t.fids.clockSim
                : t.fids.clockReal}
            </span>
            <span className="text-white font-bold whitespace-nowrap">{liveUtcStr}</span>
            <span className="text-slate-600">·</span>
            <span className="text-emerald-300 font-semibold whitespace-nowrap">
              {airportIcao} {liveStationLocal.timeShort} LT ({liveStationLocal.offset})
            </span>
            {liveBaseLocal && (
              <span className="text-slate-400 text-[10px] whitespace-nowrap">
                {t.fids.baseClockLabel} {homeBase} {liveBaseLocal.timeShort} LT
              </span>
            )}
          </div>
        </div>

        {/* Control Bar */}
        <div className="px-4 sm:px-5 py-3 bg-[#111827]/90 border-b border-slate-800 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* DEP / ARR + 6h / 24h + Category */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center rounded-lg bg-[#0B0F19] border border-slate-700/80 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setDirection('DEP')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition whitespace-nowrap ${
                    direction === 'DEP'
                      ? 'bg-[#006564] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <PlaneTakeoff className="w-3.5 h-3.5" />
                  <span>{t.fids.tabDep}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('ARR')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition whitespace-nowrap ${
                    direction === 'ARR'
                      ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <PlaneLanding className="w-3.5 h-3.5" />
                  <span>{t.fids.tabArr}</span>
                </button>
              </div>

              <div className="inline-flex items-center rounded-lg bg-[#0B0F19] border border-slate-800 p-0.5 text-[11px] font-mono">
                {([6, 24] as const).map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => setWindowHours(hrs)}
                    className={`px-2 py-1 rounded-md transition whitespace-nowrap ${
                      windowHours === hrs
                        ? 'bg-slate-700 text-white font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {hrs === 6 ? t.fids.window6h : t.fids.window24h}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center rounded-lg bg-[#0B0F19] border border-slate-800 p-0.5 text-[11px]">
                {(
                  [
                    { id: 'ALL', label: t.fleet.categoryAll },
                    { id: 'PAX', label: t.fleet.categoryPax },
                    { id: 'CARGO', label: t.fleet.categoryCargo },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`px-2 py-1 rounded-md transition whitespace-nowrap ${
                      category === c.id
                        ? c.id === 'CARGO'
                          ? 'bg-amber-500/20 text-amber-300 font-medium'
                          : 'bg-[#38BDF8]/20 text-[#38BDF8] font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Airport Quick Switch + Search */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => applyAirportCode(homeBase)}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-mono transition whitespace-nowrap ${
                    airportIcao === homeBase
                      ? 'bg-[#006564]/45 text-emerald-200 border-[#008987]'
                      : 'bg-[#0B0F19] text-slate-400 border-slate-700 hover:text-white'
                  }`}
                >
                  {t.fids.useHomeBtn} {homeBase}
                </button>
                {cleanOutstation && (
                  <button
                    type="button"
                    onClick={() => applyAirportCode(cleanOutstation)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-mono transition whitespace-nowrap ${
                      airportIcao === cleanOutstation
                        ? 'bg-amber-500/20 text-amber-200 border-amber-500/50'
                        : 'bg-[#0B0F19] text-slate-400 border-slate-700 hover:text-white'
                    }`}
                  >
                    {t.fids.useOutstationBtn} {cleanOutstation}
                  </button>
                )}
                <input
                  type="text"
                  maxLength={4}
                  value={airportInput}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    setAirportInput(val);
                    if (val.length === 4) setAirportIcao(val);
                  }}
                  placeholder="ICAO"
                  aria-label="FIDS Airport ICAO"
                  className="w-16 h-7 rounded-lg bg-[#0B0F19] border border-slate-700 px-2 text-xs font-mono text-[#38BDF8] uppercase focus:outline-none focus:border-[#38BDF8]"
                />
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.fids.searchPlaceholder}
                  className="w-40 sm:w-48 h-7 pl-7 pr-6 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Board Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          {rows.length === 0 ? (
            <div className="rounded-xl bg-[#111827] border border-dashed border-slate-700 py-10 text-center text-xs text-slate-400">
              {t.fids.empty}
            </div>
          ) : (
            <>
              {/* DESKTOP 1440px: Crisp Monospace Airport FIDS Table */}
              <div className="hidden md:block rounded-xl border border-slate-800 overflow-hidden bg-[#111827]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0B0F19] border-b border-slate-800 text-[11px] font-mono text-slate-400">
                      <th className="py-2.5 px-3 font-semibold">{t.fids.colTime}</th>
                      <th className="py-2.5 px-3 font-semibold">{t.fids.colFlight}</th>
                      <th className="py-2.5 px-3 font-semibold">{t.fids.colRoute}</th>
                      <th className="py-2.5 px-3 font-semibold">{t.fids.colAircraft}</th>
                      <th className="py-2.5 px-3 font-semibold">{t.fids.colStatus}</th>
                      <th className="py-2.5 px-3 font-semibold">{t.fids.colCrew}</th>
                      <th className="py-2.5 px-3 font-semibold text-right">{t.fids.colAction}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-xs">
                    {rows.map((row) => {
                      const tm = formatTimeDual(row.scheduledTimeUtc);
                      const st = getStatusBadge(row);
                      return (
                        <tr
                          key={row.slotId}
                          className="hover:bg-slate-800/35 transition"
                        >
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            <div className="text-white font-bold">{tm.utc}</div>
                            <div className="text-[10px] text-slate-400">
                              {tm.local} ({tm.offset})
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            <span
                              className={`font-bold ${
                                row.isCargo ? 'text-amber-300' : 'text-[#38BDF8]'
                              }`}
                            >
                              {row.flightNumber}
                            </span>
                            {row.isCargo && (
                              <span className="ml-1.5 text-[9px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35">
                                FRT
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 font-mono text-slate-200">
                              <span className="text-slate-400">
                                {direction === 'DEP' ? '→' : '←'}
                              </span>
                              <strong className="text-white">{row.otherAirportIcao}</strong>
                              <span className="font-sans text-slate-400">
                                {formatLocalizedAirportCity(
                                  row.otherAirportIcao,
                                  row.otherAirportCity,
                                  isZh,
                                  customAirports
                                )}
                              </span>
                              {row.viaIcao && row.viaIcao !== row.otherAirportIcao && (
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/35 whitespace-nowrap">
                                  {isZh ? `经 ${row.viaIcao}` : `Via ${row.viaIcao}`}
                                </span>
                              )}
                              {row.isFifthFreedom && (
                                <span className="font-sans text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 whitespace-nowrap">
                                  {isZh ? '联程' : 'Multi'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onInspectAircraft(row.aircraftReg)}
                              className="inline-flex items-center gap-1.5 hover:underline text-left"
                            >
                              <span className="text-slate-400">{row.aircraftType}</span>
                              <span className="text-[#38BDF8] font-semibold">
                                {row.aircraftReg}
                              </span>
                            </button>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold ${st.cls}`}
                            >
                              {row.status === 'AIRBORNE' || row.status === 'ESTIMATED' ? (
                                <Radio className="w-3 h-3 animate-pulse" />
                              ) : null}
                              <span>{st.label}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-400 max-w-[170px] truncate">
                            {row.operatorType === 'USER_ACTIVE' ||
                            row.operatorType === 'USER_CLAIMED' ? (
                              <span className="text-emerald-300 font-semibold">
                                {isZh ? '本人机组' : 'Captain (You)'}
                              </span>
                            ) : (
                              row.crewLabel
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {row.canClaim ? (
                              <button
                                type="button"
                                onClick={() => onClaimSlot(row.slot, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/35 text-[11px] font-semibold text-white transition"
                              >
                                <Send className="w-3 h-3" />
                                <span>{t.fids.claimBtn}</span>
                              </button>
                            ) : row.nextDepartureSlot ? (
                              <button
                                type="button"
                                onClick={() => onClaimSlot(row.nextDepartureSlot!, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-[#38BDF8]/40 text-[11px] font-medium text-[#38BDF8] transition"
                              >
                                <ArrowRight className="w-3 h-3" />
                                <span>
                                  {t.fids.nextLegBtn} {row.nextDepartureSlot.flightNumber}
                                </span>
                              </button>
                            ) : row.operatorType === 'USER_CLAIMED' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-violet-300">
                                <Check className="w-3.5 h-3.5" />
                                <span>{t.fids.claimedLabel}</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-600 font-mono">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE 390px: Clean 2-Line Zero-Overlap FIDS Cards */}
              <div className="md:hidden space-y-2">
                {rows.map((row) => {
                  const tm = formatTimeDual(row.scheduledTimeUtc);
                  const st = getStatusBadge(row);
                  return (
                    <div
                      key={row.slotId}
                      className="rounded-xl bg-[#111827] border border-slate-800 p-3 space-y-2"
                    >
                      {/* Line 1: Time + FlightNo + Dest + Status */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 font-mono">
                          <span className="text-xs font-bold text-white whitespace-nowrap">
                            {tm.utc}
                          </span>
                          <span
                            className={`text-xs font-bold whitespace-nowrap ${
                              row.isCargo ? 'text-amber-300' : 'text-[#38BDF8]'
                            }`}
                          >
                            {row.flightNumber}
                          </span>
                          <span className="text-xs text-slate-300 truncate">
                            {direction === 'DEP' ? '→' : '←'} {row.otherAirportIcao}{' '}
                            <span className="font-sans text-[11px] text-slate-400">
                              {formatLocalizedAirportCity(
                                row.otherAirportIcao,
                                row.otherAirportCity,
                                isZh,
                                customAirports
                              )}
                            </span>
                            {row.viaIcao && row.viaIcao !== row.otherAirportIcao && (
                              <span className="ml-1 text-[10px] px-1 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                                {isZh ? `经${row.viaIcao}` : `Via ${row.viaIcao}`}
                              </span>
                            )}
                          </span>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap shrink-0 ${st.cls}`}
                        >
                          {st.label}
                        </span>
                      </div>

                      {/* Line 2: Local Time + Tail + Action */}
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-800/80 text-[11px]">
                        <div className="flex items-center gap-2 min-w-0 font-mono">
                          <span className="text-slate-400 whitespace-nowrap">
                            {tm.local} ({tm.offset})
                          </span>
                          <span className="text-slate-700">·</span>
                          <button
                            type="button"
                            onClick={() => onInspectAircraft(row.aircraftReg)}
                            className="text-[#38BDF8] font-semibold hover:underline whitespace-nowrap"
                          >
                            {row.aircraftType} {row.aircraftReg}
                          </button>
                        </div>

                        {row.canClaim ? (
                          <button
                            type="button"
                            onClick={() => onClaimSlot(row.slot, true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#006564] hover:bg-[#008987] text-[11px] font-semibold text-white shrink-0 whitespace-nowrap"
                          >
                            <Send className="w-3 h-3" />
                            <span>{t.fids.claimBtn}</span>
                          </button>
                        ) : row.nextDepartureSlot ? (
                          <button
                            type="button"
                            onClick={() => onClaimSlot(row.nextDepartureSlot!, true)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0B0F19] border border-[#38BDF8]/40 text-[10px] font-medium text-[#38BDF8] shrink-0 whitespace-nowrap"
                          >
                            <span>
                              {t.fids.nextLegBtn} {row.nextDepartureSlot.flightNumber}
                            </span>
                          </button>
                        ) : row.operatorType === 'USER_CLAIMED' ? (
                          <span className="text-[10px] font-medium text-violet-300 shrink-0 whitespace-nowrap">
                            {t.fids.claimedLabel}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
