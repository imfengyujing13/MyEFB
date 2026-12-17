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
  Globe2,
  Languages,
  Plane,
  Radio,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import { CloudSyncStatus } from './SyncModal';
import { searchGlobalAirports } from '../data/airportDb';
import { useI18n } from '../i18n/I18nContext';
import { supabaseEnvConfig } from '../services/storageService';
import { AirportMeta, DispatchTask, NavTab, PilotProfile } from '../types/efb';
import { getAirportLocalParts, resolveAirportMeta } from '../utils/timeUtils';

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
  onOpenHubModal: () => void;
  syncStatus: CloudSyncStatus;
  cloudEmail: string | null;
  onOpenSyncModal: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onResetSeed: () => void;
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
  onOpenHubModal,
  syncStatus,
  cloudEmail,
  onOpenSyncModal,
  onExportBackup,
  onImportBackup,
  onResetSeed,
}) => {
  const { locale, t, toggleZhEn } = useI18n();
  const [now, setNow] = useState<Date>(() => new Date());
  const [showDataMenu, setShowDataMenu] = useState(false);
  const [showClockSearch, setShowClockSearch] = useState(false);
  const [clockQuery, setClockQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const utcTimeStr = now.toISOString().slice(11, 19) + 'Z';
  const utcDateStr = now.toUTCString().slice(5, 16).toUpperCase();

  const clockIcao = profile.clockAirportIcao || profile.homeBase || 'VHHH';
  const clockMeta = resolveAirportMeta(clockIcao, customAirports);
  const clockLocal = getAirportLocalParts(now, clockIcao, customAirports);

  const airportSearchResults = useMemo(
    () => searchGlobalAirports(clockQuery, customAirports, 10),
    [clockQuery, customAirports]
  );

  const activeDispatches = dispatches.filter((d) => d.status !== 'COMPLETED');
  const turnaroundTasks = activeDispatches.filter((d) => d.status === 'TURNAROUND');

  const navItems: { id: NavTab; label: string; sub: string; badge?: number; icon: React.ReactNode }[] = [
    {
      id: 'dispatch',
      label: t.nav.dispatch,
      sub: 'DISPATCH',
      badge: activeDispatches.length || undefined,
      icon: <Radio className="w-4 h-4" />,
    },
    {
      id: 'routes',
      label: t.nav.routes,
      sub: 'ROUTES',
      badge: routesCount,
      icon: <Compass className="w-4 h-4" />,
    },
    {
      id: 'fleet',
      label: t.nav.fleet,
      sub: 'FLEET',
      badge: fleetCount,
      icon: <Plane className="w-4 h-4" />,
    },
    {
      id: 'logbook',
      label: t.nav.logbook,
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
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#0B0F19]/95 backdrop-blur-md">
      {/* Top Instrument Strip */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        {/* Brand & Active Airline / Hub */}
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl border border-[#38BDF8]/30 flex items-center justify-center shadow-lg"
            style={{
              background: `linear-gradient(135deg, ${profile.themeAccent || '#006564'}, #0B0F19)`,
            }}
          >
            <Plane className="w-5 h-5 text-white -rotate-45" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold tracking-tight text-white text-base sm:text-lg">
                MyEFB
              </span>
              <button
                onClick={onOpenHubModal}
                title={t.hubModal.title}
                className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded bg-[#006564]/30 hover:bg-[#006564]/50 text-[#38BDF8] border border-[#006564]/70 transition"
              >
                <Building2 className="w-3 h-3" />
                <span>
                  {profile.airlineIcao} / {profile.callsignPrefix} · {profile.homeBase}
                </span>
                <ChevronDown className="w-3 h-3 opacity-80" />
              </button>
              <span className="hidden lg:inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/70">
                AIRAC 2612
              </span>
            </div>
            <p className="text-xs text-slate-400 hidden sm:block">
              {profile.airlineName} · {t.app.subtitle}
            </p>
          </div>
        </div>

        {/* Center Alert: Outstation Turnaround Pill */}
        {turnaroundTasks.length > 0 && (
          <button
            onClick={() => onSelectTab('dispatch')}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 transition text-xs"
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
            </span>
            <span className="font-medium">{t.header.outstationAlert}:</span>
            <span className="font-mono font-bold text-amber-200">
              {turnaroundTasks
                .map((task) => `${task.aircraftReg}@${task.currentParkedIcao}`)
                .join(' · ')}
            </span>
          </button>
        )}

        {/* Right Clocks, Language Toggle & Backup */}
        <div className="flex items-center gap-2">
          {/* Dual Aviation Clock */}
          <div className="relative flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-800">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-mono">
                {t.header.utcLabel} · {utcDateStr}
              </div>
              <div className="font-mono text-sm sm:text-base font-bold text-[#38BDF8] leading-tight">
                {utcTimeStr}
              </div>
            </div>

            <div className="h-7 w-px bg-slate-800" />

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
                <span>({clockLocal.offsetLabel})</span>
                <ChevronDown className="w-2.5 h-2.5 text-slate-500 group-hover:text-slate-300" />
              </div>
              <div className="font-mono text-sm font-semibold text-emerald-400 leading-tight">
                {clockLocal.time24} LT
              </div>
            </button>

            {/* Airport Clock Search Popover */}
            {showClockSearch && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setShowClockSearch(false)}
                />
                <div className="absolute right-0 top-full mt-2 w-80 rounded-xl bg-[#111827] border border-slate-700 shadow-2xl z-50 p-3 space-y-2.5">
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
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                    />
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-1">
                    {airportSearchResults.map((ap) => {
                      const apLocal = getAirportLocalParts(now, ap.icao, customAirports);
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

          {/* Language Toggle (中文 / EN) */}
          <button
            type="button"
            onClick={toggleZhEn}
            className="flex items-center gap-1 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs font-mono font-semibold text-slate-200 transition"
            title="Switch Language (中文 / English)"
          >
            <Languages className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>{locale === 'zh-CN' ? '中文' : 'EN'}</span>
          </button>

          {/* Airline & Hub Quick Button */}
          <button
            type="button"
            onClick={onOpenHubModal}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 transition"
          >
            <Building2 className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden md:inline font-medium">{t.header.hubSettings}</span>
          </button>

          {/* Cloud Sync Button with Status Dot */}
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
            <span className="hidden lg:inline font-medium">
              {cloudEmail ? t.sync.buttonLabel : t.sync.buttonLabel}
            </span>
          </button>

          {/* Data Sync & Backup Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowDataMenu((prev) => !prev)}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 transition"
              title={t.header.dataBackup}
            >
              <Database className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span className="hidden md:inline font-medium">{t.header.dataBackup}</span>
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
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 transition"
                  >
                    <Upload className="w-4 h-4 text-amber-400" />
                    <div className="text-left">
                      <div className="font-medium">{t.header.importJson}</div>
                      <div className="text-[10px] text-slate-400">{t.header.importJsonSub}</div>
                    </div>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFileChange}
                    className="hidden"
                  />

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
      </div>

      {/* Navigation Tabs */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar -mb-px">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`group flex items-center gap-2 px-3.5 py-2.5 border-b-2 text-xs sm:text-sm font-medium whitespace-nowrap transition ${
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
  );
};
