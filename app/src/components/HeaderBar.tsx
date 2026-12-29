import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Building2,
  ChevronDown,
  Cloud,
  CloudOff,
  Compass,
  Database,
  Download,
  FileSpreadsheet,
  Globe2,
  Languages,
  Menu,
  Pause,
  Plane,
  Play,
  Radio,
  RotateCcw,
  Search,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { CloudSyncStatus } from './SyncModal';
import { UtcDatetimePicker } from './UtcDatetimePicker';
import { searchGlobalAirports } from '../data/airportDb';
import { useI18n } from '../i18n/I18nContext';
import { supabaseEnvConfig } from '../services/storageService';
import {
  AirportMeta,
  DispatchTask,
  LiveSimTelemetrySnapshot,
  NavTab,
  PilotProfile,
} from '../types/efb';
import {
  getActiveClockDate,
  getAirportLocalParts,
  resolveAirportMeta,
  utcInputToIso,
} from '../utils/timeUtils';

interface HeaderBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  profile: PilotProfile;
  customAirports: Record<string, AirportMeta>;
  dispatches: DispatchTask[];
  routesCount: number;
  fleetCount: number;
  logsCount: number;
  onSelectClockAirport: (icao: string) => void;
  onUpdateProfile: (next: PilotProfile) => void;
  onOpenHubModal: () => void;
  syncStatus: CloudSyncStatus;
  cloudEmail: string | null;
  onOpenSyncModal: () => void;
  onExportBackup: () => void;
  onExportLogsCsv: () => void;
  onImportBackup: (file: File) => void;
  onResetSeed: () => void;
  liveTelemetry?: LiveSimTelemetrySnapshot | null;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activeTab,
  onSelectTab,
  profile,
  customAirports,
  dispatches,
  routesCount,
  fleetCount,
  logsCount,
  onSelectClockAirport,
  onUpdateProfile,
  onOpenHubModal,
  syncStatus,
  cloudEmail,
  onOpenSyncModal,
  onExportBackup,
  onExportLogsCsv,
  onImportBackup,
  onResetSeed,
  liveTelemetry,
}) => {
  const { locale, t, toggleZhEn } = useI18n();
  const [now, setNow] = useState<Date>(() => new Date());
  const [showDataMenu, setShowDataMenu] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showClockSearch, setShowClockSearch] = useState(false);
  const [showSimClockMenu, setShowSimClockMenu] = useState(false);
  const [showTelemetryPopover, setShowTelemetryPopover] = useState(false);
  const [clockQuery, setClockQuery] = useState('');
  const [simCalibrateInput, setSimCalibrateInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeClockDate = getActiveClockDate(profile, now.getTime());
  const utcTimeStr = activeClockDate.toISOString().slice(11, 19) + 'Z';
  const utcDateStr = activeClockDate.toUTCString().slice(5, 16).toUpperCase();

  const clockIcao = profile.clockAirportIcao || profile.homeBase || 'VHHH';
  const clockMeta = resolveAirportMeta(clockIcao, customAirports);
  const clockLocal = getAirportLocalParts(activeClockDate, clockIcao, customAirports);

  const openSimClockPopover = () => {
    setSimCalibrateInput(activeClockDate.toISOString().slice(0, 19));
    setShowSimClockMenu((prev) => !prev);
  };

  const handleTogglePause = () => {
    const currentSimIso = getActiveClockDate(profile, Date.now()).toISOString();
    onUpdateProfile({
      ...profile,
      clockMode: 'SIM',
      simAnchorUtc: currentSimIso,
      realAnchorMs: Date.now(),
      simPaused: !profile.simPaused,
    });
  };

  const handleChangeSimRate = (rate: number) => {
    const currentSimIso = getActiveClockDate(profile, Date.now()).toISOString();
    onUpdateProfile({
      ...profile,
      clockMode: 'SIM',
      simAnchorUtc: currentSimIso,
      realAnchorMs: Date.now(),
      simRate: rate,
    });
  };

  const handleApplyCalibrate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!simCalibrateInput) return;
    onUpdateProfile({
      ...profile,
      clockMode: 'SIM',
      simAnchorUtc: utcInputToIso(simCalibrateInput),
      realAnchorMs: Date.now(),
    });
    setShowSimClockMenu(false);
  };

  const airportSearchResults = useMemo(
    () => searchGlobalAirports(clockQuery, customAirports, 10),
    [clockQuery, customAirports]
  );

  const activeDispatches = dispatches.filter((d) => d.status !== 'COMPLETED');
  const turnaroundTasks = activeDispatches.filter((d) => d.status === 'TURNAROUND');
  const isZh = locale === 'zh-CN';

  const telemetryBadge = useMemo(() => {
    if (!profile.telemetryEnabled || !liveTelemetry) return null;
    const warns = liveTelemetry.warnings || [];
    if (warns.includes('CRASHED')) {
      return {
        label: 'CRASH',
        cls: 'bg-rose-500/20 text-rose-200 border-rose-500/60',
        dot: 'bg-rose-400 animate-ping',
      };
    }
    if (warns.includes('DISCONNECTED') || warns.includes('STALE_HEARTBEAT')) {
      return {
        label: isZh ? '失联' : 'LOST',
        cls: 'bg-rose-500/20 text-rose-200 border-rose-500/55',
        dot: 'bg-rose-400',
      };
    }
    if (warns.includes('PAUSED')) {
      return {
        label: 'PAUSED',
        cls: 'bg-amber-500/20 text-amber-200 border-amber-500/55',
        dot: 'bg-amber-400',
      };
    }
    if (liveTelemetry.source === 'MOCK_REPLAY') {
      return {
        label: 'REPLAY',
        cls: 'bg-sky-500/20 text-sky-200 border-sky-400/50',
        dot: 'bg-sky-400',
      };
    }
    return {
      label: 'MSFS',
      cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50',
      dot: 'bg-emerald-400 animate-pulse',
    };
  }, [profile.telemetryEnabled, liveTelemetry, isZh]);

  const navItems: {
    id: NavTab;
    label: string;
    mobileLabel: string;
    sub: string;
    badge?: number;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'dispatch',
      label: t.nav.dispatch,
      mobileLabel: t.nav.mobileDispatch,
      sub: 'DISPATCH',
      badge: activeDispatches.length || undefined,
      icon: <Radio className="w-4 h-4" />,
    },
    {
      id: 'routes',
      label: t.nav.routes,
      mobileLabel: t.nav.mobileRoutes,
      sub: 'ROUTES',
      badge: routesCount,
      icon: <Compass className="w-4 h-4" />,
    },
    {
      id: 'fleet',
      label: t.nav.fleet,
      mobileLabel: t.nav.mobileFleet,
      sub: 'FLEET',
      badge: fleetCount,
      icon: <Plane className="w-4 h-4" />,
    },
    {
      id: 'logbook',
      label: t.nav.logbook,
      mobileLabel: t.nav.mobileLogbook,
      sub: 'LOGBOOK',
      badge: logsCount || undefined,
      icon: <BookOpen className="w-4 h-4" />,
    },
  ];

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportBackup(file);
      e.target.value = '';
      setShowDataMenu(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#0B0F19]/95 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        {/* Top Instrument Strip */}
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-3">
          {/* Row 1 (Mobile) / Left (Desktop): Brand + Hub Badge + Mobile Menu */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl border border-[#38BDF8]/30 flex items-center justify-center shadow-lg shrink-0"
                style={{
                  background: `linear-gradient(135deg, ${profile.themeAccent || '#006564'}, #0B0F19)`,
                }}
              >
                <Plane className="w-4 h-4 sm:w-5 sm:h-5 text-white -rotate-45" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold tracking-tight text-white text-base sm:text-lg shrink-0">
                    MyEFB
                  </span>
                  <button
                    onClick={onOpenHubModal}
                    title={t.hubModal.title}
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded bg-[#006564]/30 hover:bg-[#006564]/50 text-[#38BDF8] border border-[#006564]/70 transition whitespace-nowrap shrink-0"
                  >
                    <Building2 className="w-3 h-3 hidden sm:inline shrink-0" />
                    <span>
                      {profile.callsignPrefix} · {profile.homeBase}
                    </span>
                    <ChevronDown className="w-3 h-3 opacity-80 shrink-0" />
                  </button>

                  {telemetryBadge && liveTelemetry && (
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowTelemetryPopover((v) => !v)}
                        className={`inline-flex items-center gap-1.5 font-mono text-[10px] font-bold px-2 py-0.5 rounded border transition whitespace-nowrap ${telemetryBadge.cls}`}
                        title={t.telemetry.headerBadgeTitle}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${telemetryBadge.dot}`} />
                        <span>{telemetryBadge.label}</span>
                      </button>

                      {showTelemetryPopover && (
                        <>
                          <div
                            className="fixed inset-0 z-40"
                            onClick={() => setShowTelemetryPopover(false)}
                          />
                          <div className="absolute left-0 mt-2 w-64 rounded-xl bg-[#111827] border border-slate-700 shadow-2xl p-3 z-50 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white flex items-center gap-1.5">
                                <Radio className="w-3.5 h-3.5 text-[#38BDF8]" />
                                {t.telemetry.headerBadgeTitle}
                              </span>
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                                {liveTelemetry.phase}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] bg-[#0B0F19] rounded-lg border border-slate-800 p-2 text-slate-200">
                              <span>
                                ALT{' '}
                                <strong className="text-white">
                                  {liveTelemetry.altitudeFt >= 10000
                                    ? `FL${Math.round(liveTelemetry.altitudeFt / 100)}`
                                    : `${liveTelemetry.altitudeFt}ft`}
                                </strong>
                              </span>
                              <span>
                                GS <strong className="text-white">{liveTelemetry.groundSpeedKt}kt</strong>
                              </span>
                              <span>
                                FOB{' '}
                                <strong className="text-[#38BDF8]">
                                  {(liveTelemetry.fuelRemKg / 1000).toFixed(1)}T
                                </strong>
                              </span>
                              <span>
                                UTC{' '}
                                <strong className="text-emerald-300">
                                  {liveTelemetry.simTimeUtc.slice(11, 16)}Z
                                </strong>
                              </span>
                            </div>
                            {liveTelemetry.warnings.length > 0 && (
                              <div className="text-[11px] font-mono text-rose-300 bg-rose-500/15 border border-rose-500/40 rounded-lg px-2 py-1">
                                {liveTelemetry.warnings.join(' · ')}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setShowTelemetryPopover(false);
                                onOpenHubModal();
                              }}
                              className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition"
                            >
                              {t.telemetry.openSettingsBtn}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-slate-400 hidden sm:block truncate">
                  {profile.airlineName}
                </p>
              </div>
            </div>

            {/* Mobile Compact Menu Button (< 768px) */}
            <button
              type="button"
              onClick={() => setShowMobileMenu(true)}
              className="md:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111827] border border-slate-700/80 text-xs text-slate-200 shrink-0"
              aria-label={t.header.menuLabel}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  syncStatus === 'synced'
                    ? 'bg-emerald-400'
                    : syncStatus === 'syncing'
                    ? 'bg-[#38BDF8] animate-pulse'
                    : syncStatus === 'error'
                    ? 'bg-red-400'
                    : 'bg-slate-500'
                }`}
              />
              <Menu className="w-4 h-4 text-[#38BDF8]" />
            </button>
          </div>

          {/* Center Alert: Outstation Turnaround Pill (Desktop/Tablet) */}
          {turnaroundTasks.length > 0 && (
            <button
              onClick={() => onSelectTab('dispatch')}
              className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 transition text-xs"
            >
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
              </span>
              <span className="font-medium">{t.header.outstationAlert}:</span>
              <span className="font-mono font-bold text-amber-200">
                {turnaroundTasks
                  .map((task) => `${task.inbound?.aircraftReg || task.aircraftReg}@${task.currentParkedIcao}`)
                  .join(' · ')}
              </span>
            </button>
          )}

          {/* Row 2 (Mobile) / Right (Desktop): Dual Aviation Clock & Desktop Controls */}
          <div className="flex items-center justify-between md:justify-end gap-2 shrink-0">
            {/* Dual Aviation Clock */}
            <div className="relative w-full md:w-auto flex items-center justify-between md:justify-start gap-2.5 px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-800">
              <button
                type="button"
                onClick={openSimClockPopover}
                title={locale === 'zh-CN' ? '点击校准/暂停/切换模拟时钟' : 'Click to calibrate / pause / switch Sim Clock'}
                className="text-left md:text-right hover:bg-slate-800/70 rounded px-1.5 py-0.5 -my-0.5 transition group"
              >
                <div className="text-[10px] uppercase tracking-wider font-mono flex items-center md:justify-end gap-1">
                  <span
                    className={`px-1 rounded text-[9px] font-bold ${
                      profile.clockMode === 'SIM'
                        ? profile.simPaused
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    }`}
                  >
                    {profile.clockMode === 'SIM'
                      ? profile.simPaused
                        ? 'SIM PAUSED'
                        : profile.simRate !== 1
                        ? `SIM ${profile.simRate}x`
                        : 'SIM'
                      : 'REAL'}
                  </span>
                  <span className="text-slate-400">UTC</span>
                  <span className="hidden sm:inline text-slate-400">· {utcDateStr}</span>
                  <ChevronDown className="w-2.5 h-2.5 text-slate-500 group-hover:text-slate-300" />
                </div>
                <div className="font-mono tabular-nums text-xs sm:text-base font-bold text-[#38BDF8] leading-tight">
                  {utcTimeStr}
                </div>
              </button>

              {/* Sim Clock Engine Popover */}
              {showSimClockMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowSimClockMenu(false)}
                  />
                  <div className="absolute left-0 md:right-0 md:left-auto top-full mt-2 w-[340px] max-w-[92vw] rounded-xl bg-[#111827] border border-slate-700 shadow-2xl z-50 p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white flex items-center gap-1.5">
                        <Timer className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>{locale === 'zh-CN' ? '模拟时钟引擎 (Sim Clock)' : 'Sim Clock Engine'}</span>
                      </span>
                      <div className="flex rounded-lg bg-[#0B0F19] p-0.5 border border-slate-800 text-[10px] font-mono">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProfile({
                              ...profile,
                              clockMode: 'SIM',
                              realAnchorMs: Date.now(),
                            })
                          }
                          className={`px-2 py-0.5 rounded ${
                            profile.clockMode === 'SIM'
                              ? 'bg-[#38BDF8] text-slate-950 font-bold'
                              : 'text-slate-400'
                          }`}
                        >
                          SIM
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProfile({ ...profile, clockMode: 'REAL' })
                          }
                          className={`px-2 py-0.5 rounded ${
                            profile.clockMode === 'REAL'
                              ? 'bg-emerald-400 text-slate-950 font-bold'
                              : 'text-slate-400'
                          }`}
                        >
                          REAL
                        </button>
                      </div>
                    </div>

                    <form onSubmit={handleApplyCalibrate} className="space-y-2">
                      <label className="block text-[11px] text-slate-400">
                        {locale === 'zh-CN'
                          ? '校准游戏内 UTC 时刻（严格 24 小时制）：'
                          : 'Calibrate Sim UTC (Strict 24h):'}
                      </label>
                      <div className="space-y-2">
                        <UtcDatetimePicker
                          value={simCalibrateInput}
                          onChange={setSimCalibrateInput}
                          showSeconds
                          accent="sky"
                          ariaLabel="Sim Clock UTC"
                          className="w-full justify-between"
                        />
                        <button
                          type="submit"
                          className="w-full py-1.5 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white transition"
                        >
                          {locale === 'zh-CN' ? '应用校准时刻' : 'Apply Calibrated UTC'}
                        </button>
                      </div>
                    </form>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={handleTogglePause}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                          profile.simPaused
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        }`}
                      >
                        {profile.simPaused ? (
                          <>
                            <Play className="w-3 h-3" />
                            <span>{locale === 'zh-CN' ? '恢复' : 'Resume'}</span>
                          </>
                        ) : (
                          <>
                            <Pause className="w-3 h-3" />
                            <span>{locale === 'zh-CN' ? '暂停' : 'Pause'}</span>
                          </>
                        )}
                      </button>

                      <div className="flex items-center gap-1">
                        {[0.5, 1, 2, 4].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => handleChangeSimRate(r)}
                            className={`px-1.5 py-1 rounded text-[10px] font-mono border transition ${
                              profile.simRate === r && profile.clockMode === 'SIM'
                                ? 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/50 font-bold'
                                : 'bg-[#0B0F19] text-slate-400 border-slate-800'
                            }`}
                          >
                            {r}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const realIso = new Date().toISOString();
                        setSimCalibrateInput(realIso.slice(0, 19));
                        onUpdateProfile({
                          ...profile,
                          clockMode: 'SIM',
                          simAnchorUtc: realIso,
                          realAnchorMs: Date.now(),
                          simRate: 1,
                          simPaused: false,
                        });
                      }}
                      className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-200 transition"
                    >
                      {locale === 'zh-CN' ? '重置并同步至当前现实 UTC' : 'Sync to Real UTC Now'}
                    </button>
                  </div>
                </>
              )}

              <div className="h-6 sm:h-7 w-px bg-slate-800" />

              {/* Clickable Global Airport Local Clock */}
              <button
                type="button"
                onClick={() => setShowClockSearch((prev) => !prev)}
                title={t.header.localClockHint}
                className="text-right hover:bg-slate-800/70 rounded px-1.5 py-0.5 -my-0.5 transition group"
              >
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-mono flex items-center justify-end gap-1">
                  <Globe2 className="w-2.5 h-2.5 text-emerald-400" />
                  <span className="text-slate-200 font-semibold">{clockIcao}</span>
                  <span className="hidden sm:inline">({clockLocal.offsetLabel})</span>
                  <ChevronDown className="w-2.5 h-2.5 text-slate-500 group-hover:text-slate-300" />
                </div>
                <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-emerald-400 leading-tight">
                  {clockLocal.timeShort} LT
                </div>
              </button>

              {/* Airport Clock Search Popover */}
              {showClockSearch && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowClockSearch(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 w-72 sm:w-80 rounded-xl bg-[#111827] border border-slate-700 shadow-2xl z-50 p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-semibold">
                        {clockMeta.icao} ({clockMeta.iata}) · {clockMeta.city}
                      </span>
                      {clockIcao !== profile.homeBase && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectClockAirport(profile.homeBase);
                            setShowClockSearch(false);
                          }}
                          className="text-[11px] font-mono text-[#38BDF8] hover:underline"
                        >
                          Reset → {profile.homeBase}
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        autoFocus
                        value={clockQuery}
                        onChange={(e) => setClockQuery(e.target.value)}
                        placeholder={t.header.searchAirportPlaceholder}
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-base sm:text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                      />
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-1">
                      {airportSearchResults.map((ap) => {
                        const apLocal = getAirportLocalParts(activeClockDate, ap.icao, customAirports);
                        return (
                          <button
                            key={ap.icao}
                            type="button"
                            onClick={() => {
                              onSelectClockAirport(ap.icao);
                              setShowClockSearch(false);
                              setClockQuery('');
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs transition ${
                              ap.icao === clockIcao
                                ? 'bg-[#006564]/40 border border-[#38BDF8]/50 text-white'
                                : 'hover:bg-slate-800/80 text-slate-300'
                            }`}
                          >
                            <div className="min-w-0 pr-2">
                              <div className="font-mono font-bold text-white">
                                {ap.icao}{' '}
                                <span className="text-slate-400 font-normal">({ap.iata})</span>
                              </div>
                              <div className="text-[11px] text-slate-400 truncate">
                                {ap.city} {ap.country ? `· ${ap.country}` : ''}
                              </div>
                            </div>
                            <div className="text-right font-mono shrink-0">
                              <div className="text-emerald-400 font-semibold">
                                {apLocal.timeShort} LT
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {apLocal.offsetLabel}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Desktop Controls (>= 768px) */}
            <div className="hidden md:flex items-center gap-2">
              <button
                type="button"
                onClick={toggleZhEn}
                className="flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs font-mono font-semibold text-slate-200 transition"
                title="Switch Language (中文 / English)"
              >
                <Languages className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{locale === 'zh-CN' ? '中文' : 'EN'}</span>
              </button>

              <button
                type="button"
                onClick={onOpenHubModal}
                className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 transition"
              >
                <Building2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden lg:inline font-medium">{t.header.hubSettings}</span>
              </button>

              <button
                type="button"
                onClick={onOpenSyncModal}
                title={cloudEmail || t.sync.statusOffline}
                className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 transition"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    syncStatus === 'synced'
                      ? 'bg-emerald-400'
                      : syncStatus === 'syncing'
                      ? 'bg-[#38BDF8] animate-pulse'
                      : syncStatus === 'error'
                      ? 'bg-red-400'
                      : 'bg-slate-500'
                  }`}
                />
                <Cloud className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span className="hidden lg:inline font-medium">{t.sync.buttonLabel}</span>
              </button>

              {/* Data Sync & Backup Dropdown */}
              <div className="relative">
                <button
                  onClick={() => setShowDataMenu((prev) => !prev)}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 transition"
                  title={t.header.dataBackup}
                >
                  <Database className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span className="hidden lg:inline font-medium">{t.header.dataBackup}</span>
                </button>

                {showDataMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setShowDataMenu(false)}
                    />
                    <div className="absolute right-0 mt-2 w-72 rounded-xl bg-[#111827] border border-slate-700 shadow-2xl z-50 p-3 space-y-2.5">
                      <div className="pb-2 border-b border-slate-800">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400">{t.header.storageEngine}</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            <CloudOff className="w-3 h-3" />
                            LOCAL STORAGE
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {supabaseEnvConfig.isConfigured
                            ? t.header.supabaseReadyNote
                            : t.header.localStorageNote}
                        </p>
                      </div>

                      <button
                        onClick={() => {
                          onExportBackup();
                          setShowDataMenu(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#006564]/30 hover:bg-[#006564]/50 border border-[#006564]/60 text-xs text-slate-100 transition"
                      >
                        <Download className="w-4 h-4 text-[#38BDF8]" />
                        <div className="text-left">
                          <div className="font-medium">{t.header.exportJson}</div>
                          <div className="text-[10px] text-slate-400">{t.header.exportJsonSub}</div>
                        </div>
                      </button>

                      <button
                        onClick={() => {
                          onExportLogsCsv();
                          setShowDataMenu(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs text-slate-100 transition"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                        <div className="text-left">
                          <div className="font-medium">{t.header.exportCsv}</div>
                          <div className="text-[10px] text-slate-400">{t.header.exportCsvSub}</div>
                        </div>
                      </button>

                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 transition"
                      >
                        <Upload className="w-4 h-4 text-amber-400" />
                        <div className="text-left">
                          <div className="font-medium">{t.header.importJson}</div>
                          <div className="text-[10px] text-slate-400">{t.header.importJsonSub}</div>
                        </div>
                      </button>

                      <div className="pt-1 border-t border-slate-800">
                        <button
                          onClick={() => {
                            setShowDataMenu(false);
                            onResetSeed();
                          }}
                          className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-red-500/10 text-[11px] text-red-400 transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{t.header.resetSeed}</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </div>

        {/* Desktop Navigation Tabs (>= 768px) */}
        <div className="hidden md:block max-w-7xl mx-auto px-4 sm:px-6">
          <nav className="flex items-center gap-2 overflow-x-auto no-scrollbar -mb-px">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  className={`group flex items-center gap-2 px-3.5 py-2.5 border-b-2 text-sm font-medium whitespace-nowrap transition ${
                    isActive
                      ? 'border-[#38BDF8] text-white bg-[#111827]/70'
                      : 'border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  <span className={isActive ? 'text-[#38BDF8]' : 'text-slate-500 group-hover:text-slate-300'}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                  <span className="hidden lg:inline font-mono text-[10px] text-slate-500">
                    {item.sub}
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`font-mono text-[11px] px-1.5 py-0.2 rounded-full ${
                        isActive
                          ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar (< 768px) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B0F19]/95 backdrop-blur-md border-t border-slate-800 pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-4 h-14">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                  isActive ? 'text-[#38BDF8]' : 'text-slate-400'
                }`}
              >
                <div className="relative">
                  {item.icon}
                  {item.badge !== undefined && (
                    <span className="absolute -top-1.5 -right-3 font-mono text-[9px] px-1 rounded-full bg-[#006564] text-white border border-[#38BDF8]/40">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span className="truncate max-w-[76px]">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile Settings / Menu Drawer (< 768px) */}
      {showMobileMenu && (
        <div className="md:hidden fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="w-80 max-w-[85vw] h-full bg-[#111827] border-l border-slate-800 p-5 flex flex-col justify-between pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <span className="font-bold text-white text-base">
                  MyEFB · {t.header.menuLabel}
                </span>
                <button
                  onClick={() => setShowMobileMenu(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white bg-slate-800/70"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Cloud Sync */}
              <button
                onClick={() => {
                  setShowMobileMenu(false);
                  onOpenSyncModal();
                }}
                className="w-full flex items-center justify-between p-3 rounded-xl bg-[#0B0F19] border border-slate-800 text-xs text-white"
              >
                <div className="flex items-center gap-2.5">
                  <Cloud className="w-4 h-4 text-[#38BDF8]" />
                  <div className="text-left">
                    <div className="font-semibold">{t.sync.buttonLabel}</div>
                    <div className="text-[11px] text-slate-400 truncate max-w-[160px]">
                      {cloudEmail || t.sync.statusOffline}
                    </div>
                  </div>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    syncStatus === 'synced'
                      ? 'bg-emerald-400'
                      : syncStatus === 'syncing'
                      ? 'bg-[#38BDF8] animate-pulse'
                      : syncStatus === 'error'
                      ? 'bg-red-400'
                      : 'bg-slate-500'
                  }`}
                />
              </button>

              {/* Airline & Hub */}
              <button
                onClick={() => {
                  setShowMobileMenu(false);
                  onOpenHubModal();
                }}
                className="w-full flex items-center gap-2.5 p-3 rounded-xl bg-[#0B0F19] border border-slate-800 text-xs text-white"
              >
                <Building2 className="w-4 h-4 text-emerald-400" />
                <div className="text-left">
                  <div className="font-semibold">{t.header.hubSettings}</div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {profile.airlineIcao} · {profile.homeBase}
                  </div>
                </div>
              </button>

              {/* Language Switch */}
              <button
                onClick={toggleZhEn}
                className="w-full flex items-center justify-between p-3 rounded-xl bg-[#0B0F19] border border-slate-800 text-xs text-white"
              >
                <div className="flex items-center gap-2.5">
                  <Languages className="w-4 h-4 text-[#38BDF8]" />
                  <span className="font-semibold">{t.header.languageLabel}</span>
                </div>
                <span className="font-mono text-[#38BDF8] font-bold">
                  {locale === 'zh-CN' ? '中文 → EN' : 'EN → 中文'}
                </span>
              </button>

              {/* Backup Actions */}
              <div className="pt-2 border-t border-slate-800 space-y-2">
                <button
                  onClick={() => {
                    onExportBackup();
                    setShowMobileMenu(false);
                  }}
                  className="w-full flex items-center gap-2.5 p-3 rounded-xl bg-[#006564]/30 border border-[#006564]/60 text-xs text-white"
                >
                  <Download className="w-4 h-4 text-[#38BDF8]" />
                  <span>{t.header.exportJson}</span>
                </button>
                <button
                  onClick={() => {
                    onExportLogsCsv();
                    setShowMobileMenu(false);
                  }}
                  className="w-full flex items-center gap-2.5 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs text-white"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>{t.header.exportCsv}</span>
                </button>
                <button
                  onClick={() => {
                    setShowMobileMenu(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-2.5 p-3 rounded-xl bg-[#0B0F19] border border-slate-800 text-xs text-slate-200"
                >
                  <Upload className="w-4 h-4 text-amber-400" />
                  <span>{t.header.importJson}</span>
                </button>
                <button
                  onClick={() => {
                    setShowMobileMenu(false);
                    onResetSeed();
                  }}
                  className="w-full flex items-center gap-2.5 p-3 rounded-xl hover:bg-red-500/10 text-xs text-red-400"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t.header.resetSeed}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
