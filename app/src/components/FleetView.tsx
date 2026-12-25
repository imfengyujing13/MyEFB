import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Clock,
  History,
  MapPin,
  Plane,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { Aircraft, AirportMeta, DispatchTask, PilotProfile } from '../types/efb';
import { isCargoAircraftType } from '../utils/aircraftSpecs';
import {
  AircraftOpStatus,
  getAircraftOperationalStatus,
} from '../utils/fleetReconcile';
import { formatUtcHhMmZ } from '../utils/flightOpsUtils';
import {
  AircraftLiveSnapshot,
  AircraftLiveState,
  LivingFleetOverview,
} from '../utils/livingFleetEngine';
import { formatDurationMinutes, resolveAirportMeta } from '../utils/timeUtils';

interface FleetViewProps {
  fleet: Aircraft[];
  dispatches: DispatchTask[];
  profile: PilotProfile;
  customAirports: Record<string, AirportMeta>;
  livingFleet: LivingFleetOverview;
  onToggleLivingFleet: (enabled: boolean) => void;
  onInspectAircraft: (registration: string) => void;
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
  { code: 'B773', name: 'Boeing 777-300' },
  { code: 'A333', name: 'Airbus A330-300' },
  { code: 'A21N', name: 'Airbus A321neo' },
  { code: 'B748F', name: 'Boeing 747-8F Freighter' },
  { code: 'B744F', name: 'Boeing 747-400ERF Freighter' },
  { code: 'B789', name: 'Boeing 787-9 Dreamliner' },
  { code: 'B78X', name: 'Boeing 787-10 Dreamliner' },
  { code: 'A388', name: 'Airbus A380-800' },
  { code: 'C919', name: 'COMAC C919' },
];

type FleetCategoryFilter = 'ALL' | 'PAX' | 'CARGO';
const FLEET_PAGE_SIZE = 30;

type FleetSortMode =
  | 'RECENT_HANDOVER'
  | 'AIRFRAME_HOURS_DESC'
  | 'LAST_FLOWN_DESC'
  | 'HOURS_DESC'
  | 'REG_ASC';
type LiveFilterMode = 'ALL' | AircraftLiveState;
type StaticFilterMode = 'ALL' | AircraftOpStatus;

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
  livingFleet,
  onToggleLivingFleet,
  onInspectAircraft,
  onSyncFromLogs,
  onDispatchWithAircraft,
  onViewAircraftLogs,
  onAddAircraft,
  onRepositionAircraft,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const homeBase = profile.homeBase || 'VHHH';
  const livingEnabled = profile.livingFleetEnabled !== false;

  const [categoryFilter, setCategoryFilter] = useState<FleetCategoryFilter>('ALL');
  const [selectedAirline, setSelectedAirline] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [liveFilter, setLiveFilter] = useState<LiveFilterMode>('ALL');
  const [staticFilter, setStaticFilter] = useState<StaticFilterMode>('ALL');
  const [sortBy, setSortBy] = useState<FleetSortMode>('RECENT_HANDOVER');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [visibleCount, setVisibleCount] = useState<number>(FLEET_PAGE_SIZE);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [repositionTarget, setRepositionTarget] = useState<Aircraft | null>(null);
  const [takeoverTarget, setTakeoverTarget] = useState<{
    ac: Aircraft;
    snap: AircraftLiveSnapshot;
  } | null>(null);
  const [newLocationInput, setNewLocationInput] = useState<string>(homeBase);
  const [editAirframeInput, setEditAirframeInput] = useState<string>('');

  // Add Aircraft Form
  const [regInput, setRegInput] = useState<string>('');
  const [typeCode, setTypeCode] = useState<string>('B789');
  const [customTypeName, setCustomTypeName] = useState<string>('Boeing 787-9 Dreamliner');
  const [initLocation, setInitLocation] = useState<string>(homeBase);
  const [notesInput, setNotesInput] = useState<string>('');
  const [addAirframeInput, setAddAirframeInput] = useState<string>('');

  const enrichedFleet = useMemo(() => {
    return fleet.map((ac) => {
      const snap = livingFleet.byRegistration[ac.registration.toUpperCase()];
      const lastHandoverIso =
        snap?.activeAiFlight?.atdUtc || snap?.lastHandover?.ataUtc || ac.lastFlownAt;
      return {
        ac,
        airline: (ac.airlineIcao || 'CPA').toUpperCase(),
        opStatus: getAircraftOperationalStatus(ac, homeBase, dispatches),
        snap,
        lastFlownMs: ac.lastFlownAt ? new Date(ac.lastFlownAt).getTime() || 0 : 0,
        lastHandoverMs: lastHandoverIso ? new Date(lastHandoverIso).getTime() || 0 : 0,
        airframeMinutes: snap?.airframeLifetime.estimatedTotalMinutes ?? ac.totalMinutes,
      };
    });
  }, [fleet, homeBase, dispatches, livingFleet]);

  // Static personal operational status counts (used when Living Fleet is OFF)
  const staticCounts = useMemo(() => {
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

  // Strict Captain PIC SSOT totals & distributions (never polluted by AI flights)
  const {
    totalMinutes,
    totalCycles,
    paxCount,
    cargoCount,
    airlineCounts,
    typeCounts,
    topTypeDistribution,
    leaderboard,
  } = useMemo(() => {
    let mins = 0;
    let cycs = 0;
    let pax = 0;
    let cargo = 0;
    const airlines: Record<string, number> = {};
    const types: Record<string, number> = {};
    const typeMinutesMap: Record<string, { type: string; count: number; minutes: number }> = {};

    for (const { ac, airline } of enrichedFleet) {
      mins += ac.totalMinutes;
      cycs += ac.totalCycles;
      if (isCargoAircraftType(ac.type)) {
        cargo += 1;
      } else {
        pax += 1;
      }
      airlines[airline] = (airlines[airline] || 0) + 1;
      types[ac.type] = (types[ac.type] || 0) + 1;

      if (!typeMinutesMap[ac.type]) {
        typeMinutesMap[ac.type] = { type: ac.type, count: 0, minutes: 0 };
      }
      typeMinutesMap[ac.type].count += 1;
      typeMinutesMap[ac.type].minutes += ac.totalMinutes;
    }

    const allTypeItems = Object.values(typeMinutesMap);
    const activeTypeItems = mins > 0 ? allTypeItems.filter((item) => item.minutes > 0) : allTypeItems;
    const sortedTypes = activeTypeItems
      .sort((a, b) => b.minutes - a.minutes || b.count - a.count)
      .slice(0, 4);

    const topBoard = [...enrichedFleet]
      .filter((item) => item.ac.totalMinutes > 0 || item.ac.totalCycles > 0)
      .sort((a, b) => b.ac.totalMinutes - a.ac.totalMinutes)
      .slice(0, 5);

    return {
      totalMinutes: mins,
      totalCycles: cycs,
      paxCount: pax,
      cargoCount: cargo,
      airlineCounts: airlines,
      typeCounts: types,
      topTypeDistribution: sortedTypes,
      leaderboard: topBoard,
    };
  }, [enrichedFleet]);

  useEffect(() => {
    setVisibleCount(FLEET_PAGE_SIZE);
  }, [
    categoryFilter,
    selectedAirline,
    selectedType,
    liveFilter,
    staticFilter,
    sortBy,
    searchQuery,
    livingEnabled,
  ]);

  const airlineList = useMemo(() => Object.keys(airlineCounts).sort(), [airlineCounts]);
  const typeList = useMemo(() => Object.keys(typeCounts).sort(), [typeCounts]);

  const filteredFleet = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return enrichedFleet
      .filter(({ ac, airline, opStatus, snap }) => {
        if (categoryFilter === 'PAX' && isCargoAircraftType(ac.type)) return false;
        if (categoryFilter === 'CARGO' && !isCargoAircraftType(ac.type)) return false;
        if (selectedAirline !== 'ALL' && airline !== selectedAirline) return false;
        if (selectedType !== 'ALL' && ac.type !== selectedType) return false;
        if (livingEnabled) {
          if (liveFilter !== 'ALL' && (snap?.liveState || 'IDLE_READY') !== liveFilter) {
            return false;
          }
        } else if (staticFilter !== 'ALL' && opStatus !== staticFilter) {
          return false;
        }
        if (!q) return true;
        const aiFlightNo = snap?.activeAiFlight?.flightNumber?.toUpperCase() || '';
        const aiDest = snap?.activeAiFlight?.destIcao?.toUpperCase() || '';
        const liveLoc = snap?.currentAirportIcao?.toUpperCase() || '';
        return (
          ac.registration.toUpperCase().includes(q) ||
          ac.type.toUpperCase().includes(q) ||
          airline.includes(q) ||
          ac.currentLocation.toUpperCase().includes(q) ||
          liveLoc.includes(q) ||
          aiFlightNo.includes(q) ||
          aiDest.includes(q) ||
          (ac.lastFlightNumber || '').toUpperCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Always float USER_ACTIVE tails to top when viewing ALL in Living Fleet mode
        if (livingEnabled && liveFilter === 'ALL' && sortBy === 'RECENT_HANDOVER') {
          const aUser = a.snap?.liveState === 'USER_ACTIVE' ? 0 : 1;
          const bUser = b.snap?.liveState === 'USER_ACTIVE' ? 0 : 1;
          if (aUser !== bUser) return aUser - bUser;
          if (b.lastHandoverMs !== a.lastHandoverMs) return b.lastHandoverMs - a.lastHandoverMs;
          return a.ac.registration.localeCompare(b.ac.registration);
        }
        if (sortBy === 'AIRFRAME_HOURS_DESC') {
          if (b.airframeMinutes !== a.airframeMinutes) {
            return b.airframeMinutes - a.airframeMinutes;
          }
          return a.ac.registration.localeCompare(b.ac.registration);
        }
        if (sortBy === 'LAST_FLOWN_DESC') {
          if (b.lastFlownMs !== a.lastFlownMs) return b.lastFlownMs - a.lastFlownMs;
          if (b.ac.totalMinutes !== a.ac.totalMinutes) {
            return b.ac.totalMinutes - a.ac.totalMinutes;
          }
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
  }, [
    enrichedFleet,
    categoryFilter,
    selectedAirline,
    selectedType,
    livingEnabled,
    liveFilter,
    staticFilter,
    sortBy,
    searchQuery,
  ]);

  const visibleFleet = useMemo(
    () => filteredFleet.slice(0, visibleCount),
    [filteredFleet, visibleCount]
  );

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

  const liveStateBadge = (st: AircraftLiveState) => {
    switch (st) {
      case 'USER_ACTIVE':
        return {
          label: t.fleet.liveStateUserActive,
          badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/45',
          dotClass: 'bg-emerald-400 animate-pulse',
        };
      case 'AI_IN_FLIGHT':
        return {
          label: t.fleet.liveStateAiInFlight,
          badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/45',
          dotClass: 'bg-sky-400 animate-pulse',
        };
      case 'AI_TURNAROUND':
        return {
          label: t.fleet.liveStateAiTurnaround,
          badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/45',
          dotClass: 'bg-amber-400',
        };
      default:
        return {
          label: t.fleet.liveStateIdleReady,
          badgeClass: 'bg-slate-800/90 text-slate-300 border-slate-700',
          dotClass: 'bg-emerald-400/80',
        };
    }
  };

  const staticStatusBadge = (st: AircraftOpStatus) => {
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
          {t.fleet.subtitle && (
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">{t.fleet.subtitle}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Living Fleet Virtual Airline Toggle */}
          <button
            type="button"
            onClick={() => onToggleLivingFleet(!livingEnabled)}
            title={t.fleet.livingFleetActiveHint}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
              livingEnabled
                ? 'bg-sky-500/15 text-sky-200 border-sky-500/45 hover:bg-sky-500/25'
                : 'bg-[#111827] text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${livingEnabled ? 'text-sky-400' : 'text-slate-500'}`} />
            <span>{t.fleet.livingFleetToggleLabel}</span>
            <span
              className={`ml-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono ${
                livingEnabled
                  ? 'bg-sky-400/20 text-sky-300'
                  : 'bg-slate-800 text-slate-500'
              }`}
            >
              {livingEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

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

      {/* Summary Row (100% Pure Captain PIC SSOT + 4-State Mutually-Exclusive Live Operations) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Total Captain PIC Hours & Cycles (Strictly SSOT) */}
        <div className="rounded-2xl bg-gradient-to-br from-[#006564]/35 via-[#111827] to-[#111827] border border-[#006564]/60 p-4 sm:p-5 flex flex-col justify-between shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-300 font-medium">{t.fleet.totalHours}</span>
            <span className="text-[10px] text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-0.5 rounded whitespace-nowrap">
              {t.fleet.captainPicOnlyNote}
            </span>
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

        {/* Card 2: Captain PIC Hours by Aircraft Type (Strictly SSOT) */}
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

        {/* Card 3: Mutually-Exclusive Live Fleet Status Partition */}
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 flex flex-col justify-between shadow-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
              {livingEnabled ? (
                <Sparkles className="w-3.5 h-3.5 text-sky-400" />
              ) : (
                <MapPin className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>{t.fleet.deploymentTitle}</span>
            </span>
            <span className="text-[10px] font-mono text-slate-500">
              {fleet.length} {t.hubModal.aircraftCountUnit}
            </span>
          </div>

          {livingEnabled ? (
            <>
              <div className="grid grid-cols-4 gap-1.5 text-center font-mono">
                <button
                  type="button"
                  onClick={() =>
                    setLiveFilter((prev) => (prev === 'USER_ACTIVE' ? 'ALL' : 'USER_ACTIVE'))
                  }
                  className={`rounded-lg bg-[#0B0F19] border py-2 px-1 transition ${
                    liveFilter === 'USER_ACTIVE'
                      ? 'border-emerald-400 bg-emerald-500/10'
                      : 'border-emerald-500/25 hover:border-emerald-500/50'
                  }`}
                >
                  <div className="text-sm font-bold text-emerald-400">
                    {livingFleet.counts.USER_ACTIVE}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.liveStateUserActive}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLiveFilter((prev) => (prev === 'AI_IN_FLIGHT' ? 'ALL' : 'AI_IN_FLIGHT'))
                  }
                  className={`rounded-lg bg-[#0B0F19] border py-2 px-1 transition ${
                    liveFilter === 'AI_IN_FLIGHT'
                      ? 'border-sky-400 bg-sky-500/10'
                      : 'border-sky-500/25 hover:border-sky-500/50'
                  }`}
                >
                  <div className="text-sm font-bold text-sky-300">
                    {livingFleet.counts.AI_IN_FLIGHT}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.liveStateAiInFlight}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLiveFilter((prev) => (prev === 'AI_TURNAROUND' ? 'ALL' : 'AI_TURNAROUND'))
                  }
                  className={`rounded-lg bg-[#0B0F19] border py-2 px-1 transition ${
                    liveFilter === 'AI_TURNAROUND'
                      ? 'border-amber-400 bg-amber-500/10'
                      : 'border-amber-500/25 hover:border-amber-500/50'
                  }`}
                >
                  <div className="text-sm font-bold text-amber-300">
                    {livingFleet.counts.AI_TURNAROUND}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.liveStateAiTurnaround}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLiveFilter((prev) => (prev === 'IDLE_READY' ? 'ALL' : 'IDLE_READY'))
                  }
                  className={`rounded-lg bg-[#0B0F19] border py-2 px-1 transition ${
                    liveFilter === 'IDLE_READY'
                      ? 'border-slate-400 bg-slate-800'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="text-sm font-bold text-slate-200">
                    {livingFleet.counts.IDLE_READY}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.liveStateIdleReady}
                  </div>
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="truncate">{t.fleet.livingFleetActiveHint}</span>
                {livingFleet.maintenanceCount > 0 && (
                  <span className="font-mono text-[10px] text-amber-300/90 whitespace-nowrap shrink-0">
                    {t.fleet.maintCountNote} {livingFleet.maintenanceCount}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-4 gap-1.5 text-center font-mono">
                <div className="rounded-lg bg-[#0B0F19] border border-emerald-500/25 py-2 px-1">
                  <div className="text-sm font-bold text-emerald-400">
                    {staticCounts.AIRBORNE}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.statusAirborne}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0B0F19] border border-amber-500/25 py-2 px-1">
                  <div className="text-sm font-bold text-amber-300">
                    {staticCounts.TURNAROUND}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.statusTurnaround}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0B0F19] border border-[#38BDF8]/25 py-2 px-1">
                  <div className="text-sm font-bold text-[#38BDF8]">
                    {staticCounts.SCHEDULED}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.statusScheduled}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0B0F19] border border-slate-800 py-2 px-1">
                  <div className="text-sm font-bold text-slate-200">
                    {staticCounts.IDLE_BASE}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {t.fleet.statusIdleBase}
                  </div>
                </div>
              </div>
              <div className="mt-2 text-[11px] text-slate-500">
                {isZh ? '静态个人停场模式（开启虚拟航司生态可查看 AI 轮转）' : 'Static parked mode (enable Living Fleet for AI ops)'}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Compact Top Active Airframes Strip (Only when logged PIC hours exist) */}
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
                onClick={() => onInspectAircraft(ac.registration)}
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
        {/* Row 1: PAX/Cargo Category Pills + Mutually-Exclusive Operational Status Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* PAX / Cargo Category Filter */}
          <div className="inline-flex items-center rounded-lg bg-[#0B0F19] border border-slate-800 p-0.5 mr-1">
            {(
              [
                { id: 'ALL', label: `${t.fleet.categoryAll} (${fleet.length})` },
                { id: 'PAX', label: `${t.fleet.categoryPax} (${paxCount})` },
                { id: 'CARGO', label: `${t.fleet.categoryCargo} (${cargoCount})` },
              ] as { id: FleetCategoryFilter; label: string }[]
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-2 py-0.5 rounded-md text-xs font-medium transition whitespace-nowrap ${
                  categoryFilter === cat.id
                    ? cat.id === 'CARGO'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {livingEnabled
            ? (
                [
                  { id: 'ALL', label: `${t.fleet.filterAll} (${fleet.length})` },
                  {
                    id: 'USER_ACTIVE',
                    label: `${t.fleet.liveStateUserActive} (${livingFleet.counts.USER_ACTIVE})`,
                  },
                  {
                    id: 'AI_IN_FLIGHT',
                    label: `${t.fleet.liveStateAiInFlight} (${livingFleet.counts.AI_IN_FLIGHT})`,
                  },
                  {
                    id: 'AI_TURNAROUND',
                    label: `${t.fleet.liveStateAiTurnaround} (${livingFleet.counts.AI_TURNAROUND})`,
                  },
                  {
                    id: 'IDLE_READY',
                    label: `${t.fleet.liveStateIdleReady} (${livingFleet.counts.IDLE_READY})`,
                  },
                ] as { id: LiveFilterMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLiveFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                    liveFilter === tab.id
                      ? 'bg-[#006564] text-white border border-[#38BDF8]/45'
                      : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))
            : (
                [
                  { id: 'ALL', label: `${t.fleet.filterAll} (${fleet.length})` },
                  { id: 'AIRBORNE', label: `${t.fleet.statusAirborne} (${staticCounts.AIRBORNE})` },
                  {
                    id: 'TURNAROUND',
                    label: `${t.fleet.statusTurnaround} (${staticCounts.TURNAROUND})`,
                  },
                  {
                    id: 'SCHEDULED',
                    label: `${t.fleet.statusScheduled} (${staticCounts.SCHEDULED})`,
                  },
                  {
                    id: 'IDLE_BASE',
                    label: `${t.fleet.statusIdleBase} (${staticCounts.IDLE_BASE})`,
                  },
                ] as { id: StaticFilterMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStaticFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                    staticFilter === tab.id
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
            <option value="RECENT_HANDOVER">{t.fleet.sortRecentHandover}</option>
            <option value="AIRFRAME_HOURS_DESC">{t.fleet.sortAirframeHoursDesc}</option>
            <option value="HOURS_DESC">{t.fleet.sortHoursDesc}</option>
            <option value="LAST_FLOWN_DESC">{t.fleet.sortRecentDesc}</option>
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

      {/* Dual-Track Aircraft Cards Grid (Paginated 30/batch for smooth 181+ fleet rendering) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {visibleFleet.map(({ ac, airline, opStatus, snap }) => {
          const badge =
            livingEnabled && snap
              ? liveStateBadge(snap.liveState)
              : staticStatusBadge(opStatus);
          const displayIcao =
            (livingEnabled && snap?.currentAirportIcao) || ac.currentLocation;
          const locMeta = resolveAirportMeta(displayIcao, customAirports);
          const aiFlight = livingEnabled ? snap?.activeAiFlight : undefined;
          const aiTurn = livingEnabled ? snap?.turnaroundInfo : undefined;
          const isAiBusy =
            livingEnabled &&
            snap &&
            (snap.liveState === 'AI_IN_FLIGHT' || snap.liveState === 'AI_TURNAROUND');
          const lifetimeHours = snap
            ? Math.round(snap.airframeLifetime.estimatedTotalMinutes / 60).toLocaleString()
            : null;
          const lastDateTag = formatShortUtcDate(ac.lastFlownAt);

          const cardBorderClass =
            livingEnabled && snap
              ? snap.liveState === 'USER_ACTIVE'
                ? 'border-emerald-500/45'
                : snap.liveState === 'AI_IN_FLIGHT'
                ? 'border-sky-500/40'
                : snap.liveState === 'AI_TURNAROUND'
                ? 'border-amber-500/40'
                : 'border-slate-800 hover:border-slate-700'
              : opStatus === 'AIRBORNE'
              ? 'border-emerald-500/45'
              : opStatus === 'TURNAROUND'
              ? 'border-amber-500/45'
              : opStatus === 'SCHEDULED'
              ? 'border-[#38BDF8]/40'
              : 'border-slate-800 hover:border-slate-700';

          return (
            <div
              key={ac.registration}
              className={`rounded-2xl bg-[#111827] border p-3.5 flex flex-col justify-between transition shadow-md ${cardBorderClass}`}
            >
              <div className="space-y-2.5">
                {/* 1. Registration + Airline Badge + Live Status Pill */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onInspectAircraft(ac.registration)}
                        className="font-mono text-base font-bold text-white hover:text-[#38BDF8] tracking-wide transition text-left"
                      >
                        {ac.registration}
                      </button>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-[#38BDF8] border border-slate-700 shrink-0">
                        {airline}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                      {ac.type} · <span className="font-sans text-slate-500">{ac.typeName}</span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold whitespace-nowrap ${badge.badgeClass}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`} />
                      <span>{badge.label}</span>
                    </span>
                    {livingEnabled &&
                      snap?.liveState === 'IDLE_READY' &&
                      snap.readyReason === 'MAINT' && (
                        <span className="px-1.5 py-0.2 rounded border bg-amber-500/12 text-amber-300 border-amber-500/35 text-[9px] font-semibold whitespace-nowrap">
                          {t.fleet.maintSubBadge}
                        </span>
                      )}
                  </div>
                </div>

                {/* 2. Middle Dynamic Body: User Airborne / AI Airborne Progress OR Ground Status + Station-Validated Handover */}
                <div className="rounded-xl bg-[#0B0F19] border border-slate-800/90 px-3 py-2 space-y-1.5 text-xs">
                  {livingEnabled && snap?.liveState === 'USER_ACTIVE' && snap.activeUserIsAirborne ? (
                    <>
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span
                          className={`font-bold whitespace-nowrap ${
                            snap.activeUserCrewRole === 'DEADHEAD'
                              ? 'text-violet-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {isZh
                            ? `执飞 ${snap.activeUserFlightNo || ''} 中`
                            : `Flying ${snap.activeUserFlightNo || ''}`}
                        </span>
                        <span className="text-slate-200 truncate">
                          {snap.activeUserDepIcao} → {snap.activeUserArrIcao}
                        </span>
                        {snap.activeUserEtaUtc && (
                          <span className="text-slate-400 whitespace-nowrap">
                            ETA {formatUtcHhMmZ(snap.activeUserEtaUtc)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              snap.activeUserCrewRole === 'DEADHEAD'
                                ? 'bg-gradient-to-r from-violet-500 to-sky-400'
                                : 'bg-gradient-to-r from-emerald-500 to-teal-300'
                            }`}
                            style={{
                              width: `${Math.max(
                                4,
                                Math.round((snap.activeUserProgress ?? 0) * 100)
                              )}%`,
                            }}
                          />
                        </div>
                        <span
                          className={`font-mono text-[10px] w-8 text-right ${
                            snap.activeUserCrewRole === 'DEADHEAD'
                              ? 'text-violet-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {Math.round((snap.activeUserProgress ?? 0) * 100)}%
                        </span>
                      </div>
                    </>
                  ) : aiFlight ? (
                    <>
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="text-sky-300 font-bold whitespace-nowrap">
                          {isZh
                            ? `执飞 ${aiFlight.flightNumber} 中`
                            : `Flying ${aiFlight.flightNumber}`}
                        </span>
                        <span className="text-slate-200 truncate">
                          {aiFlight.originIcao} → {aiFlight.destIcao}
                        </span>
                        <span className="text-slate-400 whitespace-nowrap">
                          ETA {formatUtcHhMmZ(aiFlight.etaUtc)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300"
                            style={{
                              width: `${Math.max(4, Math.round(aiFlight.progress * 100))}%`,
                            }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-sky-300 w-8 text-right">
                          {Math.round(aiFlight.progress * 100)}%
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 whitespace-nowrap">
                          {t.fleet.currentStatus}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setRepositionTarget(ac);
                            setNewLocationInput(displayIcao);
                            setEditAirframeInput(ac.simbriefAirframeId || '');
                          }}
                          title={isZh ? '点击手动调整停场位置或 Airframe ID' : 'Reposition or edit Airframe ID'}
                          className={`font-mono text-xs font-bold hover:underline flex items-center gap-1 whitespace-nowrap ${
                            aiTurn
                              ? 'text-amber-300'
                              : displayIcao !== homeBase
                              ? 'text-amber-300'
                              : 'text-emerald-400'
                          }`}
                        >
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="font-sans text-[11px] font-medium">
                            {aiTurn ? t.fleet.turnaroundAtPrefix : t.fleet.parkedAtPrefix}
                          </span>
                          <span>{displayIcao}</span>
                          <span className="font-sans text-[10px] font-normal text-slate-400">
                            ({locMeta.city})
                          </span>
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/70 text-[11px]">
                        {livingEnabled && snap?.liveState === 'USER_ACTIVE' && snap.activeUserFlightNo ? (
                          <span className="text-emerald-300 font-mono truncate">
                            {isZh ? '待飞' : 'Next'} <strong>{snap.activeUserFlightNo}</strong>
                            {snap.activeUserEtdUtc
                              ? ` · ETD ${formatUtcHhMmZ(snap.activeUserEtdUtc)}`
                              : ''}
                          </span>
                        ) : aiTurn ? (
                          <span className="text-amber-300/90 font-mono truncate">
                            AI {aiTurn.prevFlightNumber} → {aiTurn.nextFlightNumber} (
                            {formatUtcHhMmZ(aiTurn.readyAtUtc)})
                          </span>
                        ) : livingEnabled &&
                          snap?.lastHandover &&
                          snap.lastHandover.destIcao.toUpperCase() === displayIcao ? (
                          <span className="text-slate-300 truncate font-mono">
                            <span
                              className={
                                snap.lastHandover.by === 'USER'
                                  ? 'text-emerald-300 font-sans mr-1'
                                  : 'text-slate-400 font-sans mr-1'
                              }
                            >
                              {snap.lastHandover.by === 'USER'
                                ? t.fleet.handoverByUser
                                : t.fleet.handoverByAi}
                            </span>
                            <strong className="text-[#38BDF8]">
                              {snap.lastHandover.flightNumber}
                            </strong>{' '}
                            {snap.lastHandover.originIcao}→{snap.lastHandover.destIcao}
                          </span>
                        ) : displayIcao !== homeBase ? (
                          <span className="text-sky-300/85 font-mono truncate">
                            {t.fleet.outstationRelayHandover} · @{displayIcao}
                          </span>
                        ) : ac.lastFlightNumber ? (
                          <span className="font-mono text-slate-200 whitespace-nowrap">
                            <strong className="text-[#38BDF8]">{ac.lastFlightNumber}</strong>
                            {lastDateTag ? (
                              <span className="text-slate-500 ml-1">· {lastDateTag}</span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="text-slate-500">{t.fleet.noFlightYet}</span>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* 3. Dual-Track Micro Stats Row */}
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>
                      {t.fleet.myHoursShort}:{' '}
                      <strong className="text-slate-200">
                        {formatDurationMinutes(ac.totalMinutes)}
                      </strong>
                    </span>
                  </span>
                  {lifetimeHours && (
                    <span className="text-slate-500 whitespace-nowrap">
                      {t.fleet.airframeTotalShort}:{' '}
                      <span className="text-slate-300">{lifetimeHours}h</span>
                    </span>
                  )}
                </div>
              </div>

              {/* 4. Bottom 3 Crisp Actions: Dossier / Logs / Dispatch or Takeover */}
              <div className="mt-3 pt-2.5 border-t border-slate-800/80 grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onInspectAircraft(ac.registration)}
                  className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-medium text-slate-200 transition whitespace-nowrap"
                >
                  <History className="w-3 h-3 text-[#38BDF8] shrink-0" />
                  <span>{t.fleet.dossierBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onViewAircraftLogs(ac.registration)}
                  className="inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-medium text-slate-300 transition whitespace-nowrap"
                >
                  <BookOpen className="w-3 h-3 text-slate-400 shrink-0" />
                  <span>{t.fleet.logsShortBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isAiBusy && snap) {
                      setTakeoverTarget({ ac, snap });
                    } else {
                      onDispatchWithAircraft(ac.registration);
                    }
                  }}
                  className={`inline-flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-lg text-[11px] font-semibold transition whitespace-nowrap border ${
                    isAiBusy
                      ? 'bg-amber-500/15 hover:bg-amber-500/30 border-amber-500/45 text-amber-200'
                      : 'bg-[#006564]/45 hover:bg-[#006564] border-[#006564] text-white'
                  }`}
                >
                  <Send className="w-3 h-3 shrink-0" />
                  <span>{isAiBusy ? t.fleet.takeoverFlight : t.fleet.assignFlight}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination Footer (Load More + Showing X / Y) */}
      {filteredFleet.length > FLEET_PAGE_SIZE && (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
          <span className="text-xs font-mono text-slate-400">
            {t.fleet.showingCount} {visibleFleet.length} / {filteredFleet.length}{' '}
            {t.hubModal.aircraftCountUnit}
          </span>
          {visibleFleet.length < filteredFleet.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + FLEET_PAGE_SIZE)}
              className="px-4 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 hover:border-[#38BDF8]/50 text-xs font-semibold text-[#38BDF8] transition"
            >
              {t.fleet.loadMoreBtn} (+
              {Math.min(FLEET_PAGE_SIZE, filteredFleet.length - visibleFleet.length)})
            </button>
          )}
        </div>
      )}

      {/* Lightweight Takeover Confirmation Modal (when taking over an AI airborne/turnaround jet) */}
      {takeoverTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-amber-500/45 shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-white">
                  {takeoverTarget.ac.registration} · {t.fleet.takeoverConfirmTitle}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {t.fleet.takeoverConfirmDesc}
                </p>
                {takeoverTarget.snap.activeAiFlight && (
                  <div className="mt-2 rounded-lg bg-[#0B0F19] border border-slate-800 px-2.5 py-1.5 text-[11px] font-mono text-sky-300">
                    {takeoverTarget.snap.activeAiFlight.flightNumber} ·{' '}
                    {takeoverTarget.snap.activeAiFlight.originIcao}→
                    {takeoverTarget.snap.activeAiFlight.destIcao} (
                    {Math.round(takeoverTarget.snap.activeAiFlight.progress * 100)}%)
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTakeoverTarget(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 hover:text-white"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const reg = takeoverTarget.ac.registration;
                  setTakeoverTarget(null);
                  onDispatchWithAircraft(reg);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 transition"
              >
                {t.fleet.takeoverConfirmBtn}
              </button>
            </div>
          </div>
        </div>
      )}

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
                  {isZh
                    ? 'SimBrief Saved Airframe ID (可选 · 单机覆盖)'
                    : 'SimBrief Saved Airframe ID (Optional)'}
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
                  {isZh
                    ? 'SimBrief Airframe ID (可选 · 单机覆盖)'
                    : 'SimBrief Airframe ID (Optional Override)'}
                </label>
                <input
                  type="text"
                  value={editAirframeInput}
                  onChange={(e) => setEditAirframeInput(e.target.value)}
                  placeholder={
                    isZh
                      ? '如 349674_1661382482154（留空跟随机型）'
                      : 'Leave blank to follow type binding'
                  }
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
