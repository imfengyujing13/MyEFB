import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Clock,
  MapPin,
  Plane,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { Aircraft, AirportMeta, DispatchTask, PilotProfile } from '../types/efb';
import {
  AircraftOpStatus,
  getAircraftOperationalStatus,
} from '../utils/fleetReconcile';
import { formatDurationMinutes, resolveAirportMeta } from '../utils/timeUtils';

interface FleetViewProps {
  fleet: Aircraft[];
  dispatches: DispatchTask[];
  profile: PilotProfile;
  customAirports: Record<string, AirportMeta>;
  onSyncFromLogs: () => void;
  onDispatchWithAircraft: (registration: string) => void;
  onViewAircraftLogs: (registration: string) => void;
  onAddAircraft: (aircraft: Aircraft) => void;
  onRepositionAircraft: (
    registration: string,
    newIcao: string,
    simbriefAirframeId?: string
  ) => void;
}

const PRESET_TYPES: { code: string; name: string }[] = [
  { code: 'A35K', name: 'Airbus A350-1000' },
  { code: 'A359', name: 'Airbus A350-900' },
  { code: 'B77W', name: 'Boeing 777-300ER' },
  { code: 'B789', name: 'Boeing 787-9 Dreamliner' },
  { code: 'B78X', name: 'Boeing 787-10 Dreamliner' },
  { code: 'B748', name: 'Boeing 747-8i / 8F' },
  { code: 'A388', name: 'Airbus A380-800' },
  { code: 'A21N', name: 'Airbus A321neo' },
  { code: 'A339', name: 'Airbus A330-900neo' },
  { code: 'C919', name: 'COMAC C919' },
];

type FleetSortMode = 'LAST_FLOWN_DESC' | 'LAST_FLOWN_ASC' | 'HOURS_DESC' | 'REG_ASC';
type StatusFilterMode = 'ALL' | AircraftOpStatus;

function formatShortUtcDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const day = String(d.getUTCDate()).padStart(2, '0');
  const mon = months[d.getUTCMonth()];
  return `${day} ${mon}`;
}

export const FleetView: React.FC<FleetViewProps> = ({
  fleet,
  dispatches,
  profile,
  customAirports,
  onSyncFromLogs,
  onDispatchWithAircraft,
  onViewAircraftLogs,
  onAddAircraft,
  onRepositionAircraft,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const homeBase = profile.homeBase || 'VHHH';

  const [selectedAirline, setSelectedAirline] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilterMode>('ALL');
  const [sortBy, setSortBy] = useState<FleetSortMode>('LAST_FLOWN_DESC');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [repositionTarget, setRepositionTarget] = useState<Aircraft | null>(null);
  const [newLocationInput, setNewLocationInput] = useState<string>(homeBase);
  const [editAirframeInput, setEditAirframeInput] = useState<string>('');

  // Add Aircraft Form
  const [regInput, setRegInput] = useState<string>('');
  const [typeCode, setTypeCode] = useState<string>('B789');
  const [customTypeName, setCustomTypeName] = useState<string>('Boeing 787-9 Dreamliner');
  const [initLocation, setInitLocation] = useState<string>(homeBase);
  const [notesInput, setNotesInput] = useState<string>('');
  const [addAirframeInput, setAddAirframeInput] = useState<string>('');

  // Enrich each aircraft with its strictly mutually-exclusive operational status
  const enrichedFleet = useMemo(() => {
    return fleet.map((ac) => ({
      ac,
      airline: (ac.airlineIcao || 'CPA').toUpperCase(),
      opStatus: getAircraftOperationalStatus(ac, homeBase, dispatches),
      lastFlownMs: ac.lastFlownAt ? new Date(ac.lastFlownAt).getTime() || 0 : 0,
    }));
  }, [fleet, homeBase, dispatches]);

  // Exact mutually-exclusive status counts (sum ALWAYS equals fleet.length)
  const statusCounts = useMemo(() => {
    const counts: Record<AircraftOpStatus, number> = {
      AIRBORNE: 0,
      TURNAROUND: 0,
      SCHEDULED: 0,
      IDLE_BASE: 0,
    };
    for (const item of enrichedFleet) {
      counts[item.opStatus] += 1;
    }
    return counts;
  }, [enrichedFleet]);

  // Dynamic airline & type distributions
  const {
    totalMinutes,
    totalCycles,
    airlineCounts,
    typeCounts,
    topTypeDistribution,
    leaderboard,
    activeOrOutItems,
  } = useMemo(() => {
    let mins = 0;
    let cycs = 0;
    const airlines: Record<string, number> = {};
    const types: Record<string, number> = {};
    const typeMinutesMap: Record<string, { type: string; count: number; minutes: number }> = {};

    for (const { ac, airline } of enrichedFleet) {
      mins += ac.totalMinutes;
      cycs += ac.totalCycles;
      airlines[airline] = (airlines[airline] || 0) + 1;
      types[ac.type] = (types[ac.type] || 0) + 1;

      if (!typeMinutesMap[ac.type]) {
        typeMinutesMap[ac.type] = { type: ac.type, count: 0, minutes: 0 };
      }
      typeMinutesMap[ac.type].count += 1;
      typeMinutesMap[ac.type].minutes += ac.totalMinutes;
    }

    const sortedTypes = Object.values(typeMinutesMap)
      .sort((a, b) => b.minutes - a.minutes || b.count - a.count)
      .slice(0, 4);

    const topBoard = [...enrichedFleet]
      .filter((item) => item.ac.totalMinutes > 0 || item.ac.totalCycles > 0)
      .sort((a, b) => b.ac.totalMinutes - a.ac.totalMinutes)
      .slice(0, 5);

    const nonIdle = enrichedFleet.filter(
      (item) => item.opStatus === 'AIRBORNE' || item.opStatus === 'TURNAROUND'
    );

    return {
      totalMinutes: mins,
      totalCycles: cycs,
      airlineCounts: airlines,
      typeCounts: types,
      topTypeDistribution: sortedTypes,
      leaderboard: topBoard,
      activeOrOutItems: nonIdle,
    };
  }, [enrichedFleet]);

  const airlineList = useMemo(() => Object.keys(airlineCounts).sort(), [airlineCounts]);
  const typeList = useMemo(() => Object.keys(typeCounts).sort(), [typeCounts]);

  const filteredFleet = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return enrichedFleet
      .filter(({ ac, airline, opStatus }) => {
        if (selectedAirline !== 'ALL' && airline !== selectedAirline) return false;
        if (selectedType !== 'ALL' && ac.type !== selectedType) return false;
        if (statusFilter !== 'ALL' && opStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          ac.registration.toUpperCase().includes(q) ||
          ac.type.toUpperCase().includes(q) ||
          airline.includes(q) ||
          ac.currentLocation.toUpperCase().includes(q) ||
          (ac.lastFlightNumber || '').toUpperCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'LAST_FLOWN_DESC') {
          if (b.lastFlownMs !== a.lastFlownMs) return b.lastFlownMs - a.lastFlownMs;
          if (b.ac.totalMinutes !== a.ac.totalMinutes) {
            return b.ac.totalMinutes - a.ac.totalMinutes;
          }
          return a.ac.registration.localeCompare(b.ac.registration);
        }
        if (sortBy === 'LAST_FLOWN_ASC') {
          // Aircraft with logs sorted oldest-first; never-flown placed after logged ones
          if (a.lastFlownMs > 0 && b.lastFlownMs === 0) return -1;
          if (a.lastFlownMs === 0 && b.lastFlownMs > 0) return 1;
          if (a.lastFlownMs !== b.lastFlownMs) return a.lastFlownMs - b.lastFlownMs;
          return a.ac.registration.localeCompare(b.ac.registration);
        }
        if (sortBy === 'HOURS_DESC') {
          if (b.ac.totalMinutes !== a.ac.totalMinutes) {
            return b.ac.totalMinutes - a.ac.totalMinutes;
          }
          if (b.ac.totalCycles !== a.ac.totalCycles) {
            return b.ac.totalCycles - a.ac.totalCycles;
          }
        }
        return a.ac.registration.localeCompare(b.ac.registration);
      });
  }, [enrichedFleet, selectedAirline, selectedType, statusFilter, sortBy, searchQuery]);

  const handleCreateAircraft = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanReg = regInput.trim().toUpperCase();
    if (!cleanReg || fleet.some((a) => a.registration === cleanReg)) return;

    onAddAircraft({
      registration: cleanReg,
      type: typeCode.trim().toUpperCase(),
      typeName: customTypeName.trim() || typeCode,
      airlineIcao: profile.airlineIcao,
      airlineName: profile.airlineName,
      currentLocation: initLocation.trim().toUpperCase() || homeBase,
      totalMinutes: 0,
      totalCycles: 0,
      simbriefAirframeId: addAirframeInput.trim() || undefined,
      isCustom: true,
      notes: notesInput.trim() || undefined,
    });

    setShowAddModal(false);
    setRegInput('');
    setNotesInput('');
    setAddAirframeInput('');
  };

  const statusMeta = (st: AircraftOpStatus) => {
    switch (st) {
      case 'AIRBORNE':
        return {
          label: t.fleet.statusAirborne,
          badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
          dotClass: 'bg-emerald-400 animate-pulse',
        };
      case 'TURNAROUND':
        return {
          label: t.fleet.statusTurnaround,
          badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
          dotClass: 'bg-amber-400',
        };
      case 'SCHEDULED':
        return {
          label: t.fleet.statusScheduled,
          badgeClass: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40',
          dotClass: 'bg-[#38BDF8]',
        };
      default:
        return {
          label: t.fleet.statusIdleBase,
          badgeClass: 'bg-slate-800/90 text-slate-300 border-slate-700',
          dotClass: 'bg-slate-500',
        };
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            {t.fleet.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">{t.fleet.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSyncFromLogs}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#006564]/30 hover:bg-[#006564]/55 border border-[#38BDF8]/35 text-xs font-semibold text-[#38BDF8] transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t.fleet.syncFromLogsBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-100 transition"
          >
            <Plus className="w-4 h-4 text-[#38BDF8]" />
            <span>{t.fleet.addAircraftBtn}</span>
          </button>
        </div>
      </div>

      {/* Dynamic Generic Summary Cards (SSOT from Logbook + Exact Status Partition) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Total Hours & Cycles */}
        <div className="rounded-2xl bg-gradient-to-br from-[#006564]/35 via-[#111827] to-[#111827] border border-[#006564]/60 p-4 sm:p-5 flex flex-col justify-between shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-300 font-medium">{t.fleet.totalHours}</span>
            <Clock className="w-4 h-4 text-[#38BDF8]" />
          </div>
          <div className="mt-3">
            <div className="font-mono text-3xl font-bold text-white tracking-tight">
              {formatDurationMinutes(totalMinutes)}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
              <span>
                {t.fleet.totalCycles}{' '}
                <strong className="text-[#38BDF8]">{totalCycles}</strong> {t.fleet.cyclesUnit}
              </span>
              <span>·</span>
              <span>
                {fleet.length} {t.hubModal.aircraftCountUnit}
              </span>
              {airlineList.length > 0 && (
                <>
                  <span>·</span>
                  <span>{airlineList.join(' / ')}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Card 2: Dynamic Top Active Aircraft Types */}
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 space-y-2.5 shadow-lg">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">{t.fleet.typeDistributionTitle}</span>
            <span className="font-mono text-[11px] text-slate-500">
              {typeList.length} {isZh ? '种机型' : 'types'}
            </span>
          </div>

          <div className="space-y-2">
            {topTypeDistribution.map((item) => {
              const share =
                totalMinutes > 0
                  ? Math.round((item.minutes / totalMinutes) * 100)
                  : Math.round((item.count / Math.max(1, fleet.length)) * 100);
              return (
                <div key={item.type} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-white font-semibold">
                      {item.type}{' '}
                      <span className="text-slate-500 font-normal">({item.count})</span>
                    </span>
                    <span className="text-[#38BDF8]">
                      {formatDurationMinutes(item.minutes)}{' '}
                      <span className="text-slate-500">({share}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#008987] to-[#38BDF8] rounded-full transition-all"
                      style={{ width: `${Math.max(item.minutes > 0 ? 6 : 2, share)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Card 3: Exact Mutually-Exclusive Operational Deployment */}
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 flex flex-col justify-between shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-300 font-medium">{t.fleet.deploymentTitle}</span>
            <MapPin className="w-4 h-4 text-amber-400" />
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-center font-mono">
            <div className="rounded-lg bg-[#0B0F19] border border-emerald-500/25 py-2 px-1">
              <div className="text-sm font-bold text-emerald-400">{statusCounts.AIRBORNE}</div>
              <div className="text-[10px] text-slate-400 truncate">{t.fleet.statusAirborne}</div>
            </div>
            <div className="rounded-lg bg-[#0B0F19] border border-amber-500/25 py-2 px-1">
              <div className="text-sm font-bold text-amber-300">{statusCounts.TURNAROUND}</div>
              <div className="text-[10px] text-slate-400 truncate">{t.fleet.statusTurnaround}</div>
            </div>
            <div className="rounded-lg bg-[#0B0F19] border border-[#38BDF8]/25 py-2 px-1">
              <div className="text-sm font-bold text-[#38BDF8]">{statusCounts.SCHEDULED}</div>
              <div className="text-[10px] text-slate-400 truncate">{t.fleet.statusScheduled}</div>
            </div>
            <div className="rounded-lg bg-[#0B0F19] border border-slate-800 py-2 px-1">
              <div className="text-sm font-bold text-slate-200">{statusCounts.IDLE_BASE}</div>
              <div className="text-[10px] text-slate-400 truncate">{t.fleet.statusIdleBase}</div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {activeOrOutItems.length === 0 ? (
              <span className="text-[11px] text-slate-500">
                {t.fleet.allInBase} ({homeBase})
              </span>
            ) : (
              activeOrOutItems.slice(0, 6).map(({ ac, opStatus }) => (
                <button
                  key={ac.registration}
                  type="button"
                  onClick={() => setSearchQuery(ac.registration)}
                  className={`font-mono text-[11px] px-2 py-0.5 rounded border transition ${
                    opStatus === 'AIRBORNE'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  }`}
                >
                  {ac.registration}@{ac.currentLocation}
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Compact Top Active Airframes Strip (Only when logged hours exist) */}
      {leaderboard.length > 0 && (
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-3.5 sm:p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 mb-2.5">
            <Award className="w-4 h-4 text-amber-400" />
            <span>{t.fleet.leaderboardTitle}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {leaderboard.map(({ ac }, idx) => (
              <button
                key={ac.registration}
                type="button"
                onClick={() => onViewAircraftLogs(ac.registration)}
                className="rounded-xl bg-[#0B0F19] hover:bg-slate-900 border border-slate-800 hover:border-[#38BDF8]/40 px-3 py-2 flex items-center justify-between text-left transition"
              >
                <div>
                  <div className="font-mono text-xs font-bold text-white">
                    #{idx + 1} {ac.registration}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    {ac.type} · {ac.totalCycles} {t.fleet.cyclesUnit}
                  </div>
                </div>
                <div className="font-mono text-xs font-bold text-[#38BDF8]">
                  {formatDurationMinutes(ac.totalMinutes)}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Dimensional Filter, Sort & Search Bar */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 p-3.5 space-y-2.5">
        {/* Row 1: Mutually-Exclusive Operational Status Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: `${t.fleet.filterAll} (${fleet.length})` },
              { id: 'AIRBORNE', label: `${t.fleet.statusAirborne} (${statusCounts.AIRBORNE})` },
              {
                id: 'TURNAROUND',
                label: `${t.fleet.statusTurnaround} (${statusCounts.TURNAROUND})`,
              },
              { id: 'SCHEDULED', label: `${t.fleet.statusScheduled} (${statusCounts.SCHEDULED})` },
              { id: 'IDLE_BASE', label: `${t.fleet.statusIdleBase} (${statusCounts.IDLE_BASE})` },
            ] as { id: StatusFilterMode; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-[#006564] text-white border border-[#38BDF8]/45'
                  : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Row 2: Airline Select, Dynamic Type Select, Sort Select & Search */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select
            value={selectedAirline}
            onChange={(e) => setSelectedAirline(e.target.value)}
            aria-label={t.fleet.allAirlines}
            className="h-9 rounded-xl bg-[#0B0F19] border border-slate-700/80 px-2.5 font-sans text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="ALL">
              {t.fleet.allAirlines} ({airlineList.length})
            </option>
            {airlineList.map((code) => (
              <option key={code} value={code}>
                {code} ({airlineCounts[code]})
              </option>
            ))}
          </select>

          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
            aria-label={t.fleet.allTypes}
            className="h-9 rounded-xl bg-[#0B0F19] border border-slate-700/80 px-2.5 font-sans text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="ALL">
              {t.fleet.allTypes} ({typeList.length})
            </option>
            {typeList.map((tp) => (
              <option key={tp} value={tp}>
                {tp} ({typeCounts[tp]})
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as FleetSortMode)}
            aria-label="Sort Fleet"
            className="h-9 rounded-xl bg-[#0B0F19] border border-slate-700/80 px-2.5 font-sans text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
          >
            <option value="LAST_FLOWN_DESC">{t.fleet.sortRecentDesc}</option>
            <option value="LAST_FLOWN_ASC">{t.fleet.sortRecentAsc}</option>
            <option value="HOURS_DESC">{t.fleet.sortHoursDesc}</option>
            <option value="REG_ASC">{t.fleet.sortRegAsc}</option>
          </select>

          <div className="relative col-span-2 sm:col-span-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.fleet.searchPlaceholder}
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
      </div>

      {/* Minimalist Aircraft Selection Grid (5 High-Signal Fields Only) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {filteredFleet.map(({ ac, airline, opStatus }) => {
          const meta = statusMeta(opStatus);
          const locMeta = resolveAirportMeta(ac.currentLocation, customAirports);
          const lastDateTag = formatShortUtcDate(ac.lastFlownAt);

          return (
            <div
              key={ac.registration}
              className={`rounded-2xl bg-[#111827] border p-4 flex flex-col justify-between transition shadow-md ${
                opStatus === 'AIRBORNE'
                  ? 'border-emerald-500/45'
                  : opStatus === 'TURNAROUND'
                  ? 'border-amber-500/45'
                  : opStatus === 'SCHEDULED'
                  ? 'border-[#38BDF8]/40'
                  : 'border-slate-800 hover:border-slate-700'
              }`}
            >
              <div className="space-y-2.5">
                {/* 1. Registration + Airline Badge & Live Operational Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-base font-bold text-white tracking-wide">
                        {ac.registration}
                      </span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-[#38BDF8] border border-slate-700 shrink-0">
                        {airline}
                      </span>
                    </div>
                    {/* 2. Aircraft Type */}
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                      {ac.type} · <span className="font-sans text-slate-500">{ac.typeName}</span>
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 ${meta.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                    <span>{meta.label}</span>
                  </span>
                </div>

                {/* 3. Current Parked Location + 4. Last Flown Flight */}
                <div className="rounded-xl bg-[#0B0F19] border border-slate-800/90 px-3 py-2 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">{t.fleet.currentLocation}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setRepositionTarget(ac);
                        setNewLocationInput(ac.currentLocation);
                        setEditAirframeInput(ac.simbriefAirframeId || '');
                      }}
                      title={isZh ? '点击手动调整停场位置' : 'Click to reposition aircraft'}
                      className={`font-mono text-xs font-bold hover:underline flex items-center gap-1 whitespace-nowrap ${
                        ac.currentLocation !== homeBase ? 'text-amber-300' : 'text-emerald-400'
                      }`}
                    >
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>{ac.currentLocation}</span>
                      <span className="font-sans text-[10px] font-normal text-slate-400">
                        ({locMeta.city})
                      </span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                    <span className="text-[11px] text-slate-500">{t.fleet.lastFlightLabel}</span>
                    {ac.lastFlightNumber ? (
                      <span className="font-mono text-xs text-slate-200 whitespace-nowrap">
                        <strong className="text-[#38BDF8]">{ac.lastFlightNumber}</strong>
                        {lastDateTag ? (
                          <span className="text-slate-500 ml-1">· {lastDateTag}</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">{t.fleet.noFlightYet}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* 5. Bottom 2 Clean Actions */}
              <div className="mt-3 pt-2.5 border-t border-slate-800/80 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onViewAircraftLogs(ac.registration)}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-medium text-slate-200 transition whitespace-nowrap"
                >
                  <BookOpen className="w-3 h-3 text-[#38BDF8]" />
                  <span>{t.fleet.viewAircraftLogs}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDispatchWithAircraft(ac.registration)}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#006564]/45 hover:bg-[#006564] border border-[#006564] text-[11px] font-semibold text-white transition whitespace-nowrap"
                >
                  <Send className="w-3 h-3" />
                  <span>{t.fleet.assignFlight}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Custom Aircraft Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-slate-700 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plane className="w-4 h-4 text-[#38BDF8]" />
                <h2 className="text-base font-bold text-white">{t.fleet.addAircraftBtn}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAircraft} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '注册号 (Registration)' : 'Registration'}
                  </label>
                  <input
                    type="text"
                    required
                    value={regInput}
                    onChange={(e) => setRegInput(e.target.value.toUpperCase())}
                    placeholder="B-KPA"
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '初始停场 ICAO' : 'Initial Location'}
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={initLocation}
                    onChange={(e) => setInitLocation(e.target.value.toUpperCase())}
                    placeholder={homeBase}
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-white uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {isZh ? '机型代码 (ICAO Type)' : 'Aircraft Type'}
                </label>
                <select
                  value={typeCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    setTypeCode(code);
                    const found = PRESET_TYPES.find((p) => p.code === code);
                    if (found) setCustomTypeName(found.name);
                  }}
                  className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-sans text-white"
                >
                  {PRESET_TYPES.map((pt) => (
                    <option key={pt.code} value={pt.code}>
                      {pt.code} — {pt.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {isZh ? '机型全称' : 'Model Name'}
                </label>
                <input
                  type="text"
                  value={customTypeName}
                  onChange={(e) => setCustomTypeName(e.target.value)}
                  className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {isZh ? 'SimBrief Saved Airframe ID (可选 · 单机覆盖)' : 'SimBrief Saved Airframe ID (Optional)'}
                </label>
                <input
                  type="text"
                  value={addAirframeInput}
                  onChange={(e) => setAddAirframeInput(e.target.value)}
                  placeholder={isZh ? '留空则跟随全局机型绑定' : 'Leave blank to use type binding'}
                  className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-[#38BDF8]"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {isZh ? '备注 (可选)' : 'Notes (Optional)'}
                </label>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs text-white"
                />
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
                  {isZh ? '加入机队' : 'Add Aircraft'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reposition Aircraft Modal */}
      {repositionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-700 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white font-mono">
                {repositionTarget.registration} · {isZh ? '调整停场位置' : 'Reposition'}
              </h3>
              <button
                type="button"
                onClick={() => setRepositionTarget(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {isZh ? '停场机场 (ICAO)' : 'Parked Airport (ICAO)'}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={newLocationInput}
                  onChange={(e) => setNewLocationInput(e.target.value.toUpperCase())}
                  placeholder={homeBase}
                  className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-sm font-mono text-[#38BDF8] uppercase"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {isZh ? 'SimBrief Airframe ID (可选 · 单机覆盖)' : 'SimBrief Airframe ID (Optional Override)'}
                </label>
                <input
                  type="text"
                  value={editAirframeInput}
                  onChange={(e) => setEditAirframeInput(e.target.value)}
                  placeholder={isZh ? '如 349674_1661382482154（留空跟随机型）' : 'Leave blank to follow type binding'}
                  className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-600"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRepositionTarget(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const clean = newLocationInput.trim().toUpperCase();
                  if (clean.length === 4) {
                    onRepositionAircraft(
                      repositionTarget.registration,
                      clean,
                      editAirframeInput.trim() || undefined
                    );
                  }
                  setRepositionTarget(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white"
              >
                {isZh ? '保存设置' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
