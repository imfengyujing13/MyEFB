import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Clock,
  MapPin,
  Plane,
  Plus,
  Search,
  Send,
  Star,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { Aircraft, AirportMeta, PilotProfile } from '../types/efb';
import { formatDurationMinutes, resolveAirportMeta } from '../utils/timeUtils';

interface FleetViewProps {
  fleet: Aircraft[];
  profile: PilotProfile;
  activeRegistrations: string[];
  customAirports: Record<string, AirportMeta>;
  onDispatchWithAircraft: (registration: string) => void;
  onViewAircraftLogs: (registration: string) => void;
  onAddAircraft: (aircraft: Aircraft) => void;
  onRepositionAircraft: (registration: string, newIcao: string) => void;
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

export const FleetView: React.FC<FleetViewProps> = ({
  fleet,
  profile,
  activeRegistrations,
  customAirports,
  onDispatchWithAircraft,
  onViewAircraftLogs,
  onAddAircraft,
  onRepositionAircraft,
}) => {
  const { t } = useI18n();
  const homeBase = profile.homeBase || 'VHHH';
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [locationFilter, setLocationFilter] = useState<'ALL' | 'VHHH' | 'ACTIVE_OR_OUTSTATION'>('ALL');
  const [sortBy, setSortBy] = useState<'HOURS_DESC' | 'REG_ASC'>('HOURS_DESC');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [repositionTarget, setRepositionTarget] = useState<Aircraft | null>(null);
  const [newLocationInput, setNewLocationInput] = useState<string>(homeBase);

  // Add Aircraft Form
  const [regInput, setRegInput] = useState<string>('');
  const [typeCode, setTypeCode] = useState<string>('B789');
  const [customTypeName, setCustomTypeName] = useState<string>('Boeing 787-9 Dreamliner');
  const [initLocation, setInitLocation] = useState<string>(homeBase);
  const [notesInput, setNotesInput] = useState<string>('');

  const stats = useMemo(() => {
    const totalMinutes = fleet.reduce((acc, a) => acc + a.totalMinutes, 0);
    const totalCycles = fleet.reduce((acc, a) => acc + a.totalCycles, 0);

    const a35kList = fleet.filter((a) => a.type === 'A35K');
    const a359List = fleet.filter((a) => a.type === 'A359');

    const a35kMinutes = a35kList.reduce((acc, a) => acc + a.totalMinutes, 0);
    const a359Minutes = a359List.reduce((acc, a) => acc + a.totalMinutes, 0);

    const outstationAircraft = fleet.filter(
      (a) => a.currentLocation !== homeBase
    );

    const leaderboard = [...fleet]
      .filter((a) => a.totalMinutes > 0 || a.totalCycles > 0)
      .sort((a, b) => b.totalMinutes - a.totalMinutes)
      .slice(0, 5);

    return {
      totalMinutes,
      totalCycles,
      a35kCount: a35kList.length,
      a359Count: a359List.length,
      a35kMinutes,
      a359Minutes,
      outstationAircraft,
      inBaseCount: fleet.length - outstationAircraft.length,
      leaderboard,
    };
  }, [fleet]);

  const typeCounts = useMemo(() => {
    const map: Record<string, number> = { ALL: fleet.length };
    for (const ac of fleet) {
      map[ac.type] = (map[ac.type] || 0) + 1;
    }
    return map;
  }, [fleet]);

  const activeOrOutstationSet = useMemo(() => {
    const set = new Set<string>(activeRegistrations);
    for (const ac of fleet) {
      if (ac.currentLocation !== homeBase) set.add(ac.registration);
    }
    return set;
  }, [fleet, activeRegistrations, homeBase]);

  const filteredFleet = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return fleet
      .filter((ac) => {
        if (selectedType !== 'ALL' && ac.type !== selectedType) return false;
        if (locationFilter === 'VHHH' && ac.currentLocation !== homeBase)
          return false;
        if (
          locationFilter === 'ACTIVE_OR_OUTSTATION' &&
          !activeOrOutstationSet.has(ac.registration)
        )
          return false;
        if (!q) return true;
        return (
          ac.registration.toUpperCase().includes(q) ||
          ac.type.toUpperCase().includes(q) ||
          ac.currentLocation.toUpperCase().includes(q) ||
          (ac.notes || '').toUpperCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'HOURS_DESC') {
          if (b.totalMinutes !== a.totalMinutes) {
            return b.totalMinutes - a.totalMinutes;
          }
          if (b.totalCycles !== a.totalCycles) {
            return b.totalCycles - a.totalCycles;
          }
        }
        // Keep B-LXS first when hours are tied
        if (a.registration === 'B-LXS' && b.registration !== 'B-LXS' && searchQuery === '') {
          return -1;
        }
        if (b.registration === 'B-LXS' && a.registration !== 'B-LXS' && searchQuery === '') {
          return 1;
        }
        return a.registration.localeCompare(b.registration);
      });
  }, [fleet, selectedType, locationFilter, sortBy, searchQuery, activeOrOutstationSet]);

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
      isCustom: true,
      notes: notesInput.trim() || undefined,
    });

    setShowAddModal(false);
    setRegInput('');
    setNotesInput('');
  };

  const a35kShare =
    stats.totalMinutes > 0
      ? Math.round((stats.a35kMinutes / stats.totalMinutes) * 100)
      : 50;
  const a359Share = stats.totalMinutes > 0 ? 100 - a35kShare : 50;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            {t.fleet.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            {t.fleet.subtitle}
          </p>
        </div>

        <button
          onClick={() => {
            setInitLocation(homeBase);
            setShowAddModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-100 transition self-start sm:self-auto"
        >
          <Plus className="w-4 h-4 text-[#38BDF8]" />
          <span>{t.fleet.addAircraftBtn}</span>
        </button>
      </div>

      {/* Top Instrument Dashboard */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Captain Total Flight Hours */}
        <div className="rounded-2xl bg-gradient-to-br from-[#006564]/35 via-[#111827] to-[#111827] border border-[#006564]/70 p-5">
          <div className="flex items-center justify-between text-xs text-emerald-300">
            <span>机长累计总飞行时长</span>
            <Clock className="w-4 h-4" />
          </div>
          <div className="mt-2 font-mono text-2xl sm:text-3xl font-bold text-white">
            {formatDurationMinutes(stats.totalMinutes)}
          </div>
          <div className="mt-1.5 font-mono text-xs text-slate-400">
            累计完成起降: <strong className="text-white">{stats.totalCycles}</strong> 架次
          </div>
        </div>

        {/* A35K Fleet */}
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs text-[#38BDF8]">
            <span className="font-mono font-bold">A350-1000 (A35K)</span>
            <span className="font-mono px-2 py-0.5 rounded bg-[#38BDF8]/15 border border-[#38BDF8]/30">
              {stats.a35kCount} 架
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white">
            {formatDurationMinutes(stats.a35kMinutes)}
          </div>
          <div className="mt-2 w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#38BDF8]"
              style={{ width: `${stats.totalMinutes > 0 ? a35kShare : 0}%` }}
            />
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono">
            含主力旗舰 B-LXS · 工时占比 {stats.totalMinutes > 0 ? `${a35kShare}%` : '0%'}
          </div>
        </div>

        {/* A359 Fleet */}
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs text-emerald-400">
            <span className="font-mono font-bold">A350-900 (A359)</span>
            <span className="font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30">
              {stats.a359Count} 架
            </span>
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-white">
            {formatDurationMinutes(stats.a359Minutes)}
          </div>
          <div className="mt-2 w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-400"
              style={{ width: `${stats.totalMinutes > 0 ? a359Share : 0}%` }}
            />
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono">
            B-LRA~LRX / LQA~LQF · 工时占比 {stats.totalMinutes > 0 ? `${a359Share}%` : '0%'}
          </div>
        </div>

        {/* Fleet Deployment */}
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-5">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>全球停场分布态势</span>
            <MapPin className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-3 font-mono">
            <div>
              <span className="text-2xl font-bold text-white">{stats.inBaseCount}</span>
              <span className="text-xs text-slate-400 ml-1">@VHHH</span>
            </div>
            <span className="text-slate-700">/</span>
            <div>
              <span className="text-2xl font-bold text-amber-300">
                {stats.outstationAircraft.length}
              </span>
              <span className="text-xs text-amber-300/80 ml-1">@外站</span>
            </div>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono truncate">
            {stats.outstationAircraft.length > 0
              ? stats.outstationAircraft
                  .map((a) => `${a.registration}@${a.currentLocation}`)
                  .join(', ')
              : '全机队当前均驻留香港 VHHH'}
          </div>
        </div>
      </div>

      {/* Leaderboard Strip (visible once flights are logged) */}
      {stats.leaderboard.length > 0 && (
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 mb-3">
            <Award className="w-4 h-4 text-amber-400" />
            <span>单机执飞工时排行榜 · Top Active Airframes</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {stats.leaderboard.map((ac, idx) => (
              <div
                key={ac.registration}
                className="rounded-xl bg-[#0B0F19] border border-slate-800 px-3.5 py-2.5 flex items-center justify-between"
              >
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-amber-400 font-bold">
                      #{idx + 1}
                    </span>
                    <span className="font-mono text-sm font-bold text-white">
                      {ac.registration}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {ac.type}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                    {ac.totalCycles} 架次 · @{ac.currentLocation}
                  </div>
                </div>
                <div className="font-mono text-xs font-bold text-[#38BDF8]">
                  {formatDurationMinutes(ac.totalMinutes)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#111827] p-3.5 rounded-2xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          {Object.keys(typeCounts).map((t) => {
            const active = selectedType === t;
            return (
              <button
                key={t}
                onClick={() => setSelectedType(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#006564] text-white border border-[#38BDF8]/40'
                    : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                <span>{t === 'ALL' ? '全部机队' : t}</span>
                <span className="text-[11px] px-1.5 rounded bg-black/30 text-[#38BDF8]">
                  {typeCounts[t]}
                </span>
              </button>
            );
          })}

          <div className="h-5 w-px bg-slate-800 mx-1 hidden sm:block" />

          {(
            [
              { id: 'ALL', label: `${t.fleet.filterAll} (${fleet.length})` },
              { id: 'ACTIVE_OR_OUTSTATION', label: `${t.fleet.filterActiveOrOut} (${activeOrOutstationSet.size})` },
              { id: 'VHHH', label: `${t.fleet.filterAtBase} ${homeBase} (${stats.inBaseCount})` },
            ] as const
          ).map((loc) => (
            <button
              key={loc.id}
              onClick={() => setLocationFilter(loc.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs transition ${
                locationFilter === loc.id
                  ? 'bg-slate-800 text-[#38BDF8] border border-[#38BDF8]/40 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {loc.label}
            </button>
          ))}

          <div className="h-5 w-px bg-slate-800 mx-1 hidden sm:block" />

          <button
            onClick={() => setSortBy((prev) => (prev === 'HOURS_DESC' ? 'REG_ASC' : 'HOURS_DESC'))}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-[#0B0F19] border border-slate-700 text-slate-200 hover:border-[#38BDF8]/50 transition font-mono"
            title="切换机队排序方式"
          >
            {sortBy === 'HOURS_DESC' ? t.fleet.sortHoursDesc : t.fleet.sortRegAsc}
          </button>
        </div>

        <div className="relative min-w-[230px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索注册号 B-LXS / 停场 ICAO..."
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

      {/* Aircraft Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
        {filteredFleet.map((ac) => {
          const isOutstation = ac.currentLocation !== homeBase;
          const isFlagship = ac.registration === 'B-LXS';
          const locMeta = resolveAirportMeta(ac.currentLocation, customAirports);

          return (
            <div
              key={ac.registration}
              className={`rounded-2xl bg-[#111827] border p-4 flex flex-col justify-between transition ${
                isOutstation
                  ? 'border-amber-500/60 shadow-lg shadow-amber-500/5'
                  : isFlagship
                  ? 'border-[#38BDF8]/50 shadow-lg shadow-[#38BDF8]/5'
                  : 'border-slate-800 hover:border-slate-700'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold text-white">
                      {ac.registration}
                    </span>
                    {ac.airlineIcao && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                        {ac.airlineIcao}
                      </span>
                    )}
                    {isFlagship && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#006564]/50 text-emerald-300 border border-[#006564]">
                        <Star className="w-2.5 h-2.5 fill-emerald-300" />
                        主力
                      </span>
                    )}
                  </div>

                  <span
                    className={`font-mono text-xs font-bold px-2 py-0.5 rounded ${
                      ac.type === 'A35K'
                        ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30'
                        : ac.type === 'A359'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-purple-500/15 text-purple-300 border border-purple-500/30'
                    }`}
                  >
                    {ac.type}
                  </span>
                </div>

                <div className="text-[11px] text-slate-400 mt-0.5">{ac.typeName}</div>

                {/* Parked Location & Stats Box */}
                <div className="mt-3 rounded-xl bg-[#0B0F19] border border-slate-800/90 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">当前停场</span>
                    <button
                      onClick={() => {
                        setRepositionTarget(ac);
                        setNewLocationInput(ac.currentLocation);
                      }}
                      title="点击手动调机/修改停场位置"
                      className={`inline-flex items-center gap-1 font-mono font-bold px-2 py-0.5 rounded transition ${
                        isOutstation
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      <span>{ac.currentLocation}</span>
                      <span className="font-sans font-normal text-[10px] opacity-80">
                        ({locMeta.city})
                      </span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">累计执飞时长</span>
                    <span className="font-mono font-semibold text-white">
                      {formatDurationMinutes(ac.totalMinutes)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">完成起降架次</span>
                    <span className="font-mono text-slate-300">{ac.totalCycles} 次</span>
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-1.5">
                <span className="text-[11px] text-slate-500 truncate min-w-0">
                  {ac.notes || 'CPA 现役机队'}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onViewAircraftLogs(ac.registration)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 border border-slate-700 transition"
                    title={t.fleet.viewAircraftLogs}
                  >
                    <BookOpen className="w-3 h-3 text-[#38BDF8]" />
                    <span>{t.fleet.viewAircraftLogs}</span>
                  </button>
                  <button
                    onClick={() => onDispatchWithAircraft(ac.registration)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#006564]/35 hover:bg-[#006564] text-[11px] font-medium text-emerald-200 hover:text-white border border-[#006564]/80 transition"
                  >
                    <Send className="w-3 h-3" />
                    <span>{t.fleet.assignFlight}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Aircraft Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-slate-700 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plane className="w-4 h-4 text-[#38BDF8]" />
                <h2 className="text-base font-bold text-white">新增机队飞机注册号</h2>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAircraft} className="p-5 space-y-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1">飞机注册号 (Registration)</label>
                <input
                  type="text"
                  required
                  value={regInput}
                  onChange={(e) => setRegInput(e.target.value.toUpperCase())}
                  placeholder="例如: B-KPA 或 B-LJA"
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-sm font-mono text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">机型代码 (ICAO)</label>
                  <select
                    value={typeCode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTypeCode(val);
                      const found = PRESET_TYPES.find((p) => p.code === val);
                      if (found) setCustomTypeName(found.name);
                    }}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-[#38BDF8]"
                  >
                    {PRESET_TYPES.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.code}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">初始停场 ICAO</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={initLocation}
                    onChange={(e) => setInitLocation(e.target.value.toUpperCase())}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">机型全称</label>
                <input
                  type="text"
                  value={customTypeName}
                  onChange={(e) => setCustomTypeName(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">涂装 / 备注</label>
                <input
                  type="text"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="可选，如寰宇一家涂装"
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
                />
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
                  加入机队
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Reposition Modal */}
      {repositionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-700 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                手动调整停场位置 · <span className="font-mono text-[#38BDF8]">{repositionTarget.registration}</span>
              </h3>
              <button
                onClick={() => setRepositionTarget(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">输入目标机场四字码 (ICAO)</label>
              <input
                type="text"
                maxLength={4}
                value={newLocationInput}
                onChange={(e) => setNewLocationInput(e.target.value.toUpperCase())}
                className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-sm font-mono text-white uppercase"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRepositionTarget(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  if (newLocationInput.trim()) {
                    onRepositionAircraft(
                      repositionTarget.registration,
                      newLocationInput.trim().toUpperCase()
                    );
                  }
                  setRepositionTarget(null);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white"
              >
                确认更新位置
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
