import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CloudOff,
  Compass,
  Database,
  Download,
  Plane,
  Radio,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { DispatchTask, NavTab } from '../types/efb';
import { supabaseEnvConfig } from '../services/storageService';

interface HeaderBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  dispatches: DispatchTask[];
  routesCount: number;
  fleetCount: number;
  logsCount: number;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onResetSeed: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activeTab,
  onSelectTab,
  dispatches,
  routesCount,
  fleetCount,
  logsCount,
  onExportBackup,
  onImportBackup,
  onResetSeed,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [showDataMenu, setShowDataMenu] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const utcTimeStr = now.toISOString().slice(11, 19) + 'Z';
  const utcDateStr = now.toUTCString().slice(5, 16).toUpperCase();

  const hkgTimeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Hong_Kong',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  const activeDispatches = dispatches.filter((d) => d.status !== 'COMPLETED');
  const turnaroundTasks = activeDispatches.filter((d) => d.status === 'TURNAROUND');

  const navItems: { id: NavTab; label: string; sub: string; badge?: number; icon: React.ReactNode }[] = [
    {
      id: 'dispatch',
      label: '签派与过站看板',
      sub: 'DISPATCH',
      badge: activeDispatches.length || undefined,
      icon: <Radio className="w-4 h-4" />,
    },
    {
      id: 'routes',
      label: '国泰航线库',
      sub: 'ROUTES',
      badge: routesCount,
      icon: <Compass className="w-4 h-4" />,
    },
    {
      id: 'fleet',
      label: '国泰机队中心',
      sub: 'FLEET',
      badge: fleetCount,
      icon: <Plane className="w-4 h-4" />,
    },
    {
      id: 'logbook',
      label: '历史飞行日志',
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
        {/* Brand & Airline Identifier */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#006564] to-[#004B4A] border border-[#38BDF8]/30 flex items-center justify-center shadow-lg shadow-[#006564]/20">
            <Plane className="w-5 h-5 text-white -rotate-45" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-white text-base sm:text-lg">
                MyEFB
              </span>
              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-[#006564]/30 text-[#38BDF8] border border-[#006564]/60">
                CPA / CX · VHHH
              </span>
              <span className="hidden md:inline-flex items-center gap-1.5 font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/70">
                AIRAC 2612
              </span>
            </div>
            <p className="text-xs text-slate-400 hidden sm:block">
              Cathay Pacific A350 Electronic Flight Bag &amp; Turnaround Operations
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
            <span className="font-medium">外站过站停靠中:</span>
            <span className="font-mono font-bold text-amber-200">
              {turnaroundTasks
                .map((t) => `${t.aircraftReg}@${t.currentParkedIcao}`)
                .join(' · ')}
            </span>
          </button>
        )}

        {/* Right Clocks & Data Backup Controls */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Dual Aviation Clock */}
          <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-[#111827] border border-slate-800">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-mono">
                UTC / ZULU · {utcDateStr}
              </div>
              <div className="font-mono text-sm sm:text-base font-bold text-[#38BDF8] leading-tight">
                {utcTimeStr}
              </div>
            </div>
            <div className="h-7 w-px bg-slate-800 hidden sm:block" />
            <div className="text-right hidden sm:block">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-mono">
                VHHH BASE (UTC+8)
              </div>
              <div className="font-mono text-sm font-semibold text-emerald-400 leading-tight">
                {hkgTimeStr} LT
              </div>
            </div>
          </div>

          {/* Data Sync & Backup Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowDataMenu((prev) => !prev)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-xs text-slate-200 transition"
              title="数据备份与存储状态"
            >
              <Database className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span className="hidden md:inline font-medium">数据备份</span>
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
                      <span className="text-slate-400">当前存储引擎</span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        <CloudOff className="w-3 h-3" />
                        LOCAL STORAGE
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {supabaseEnvConfig.isConfigured
                        ? '已检测到 Supabase 环境变量，Phase 2 可一键启用云同步。'
                        : 'Phase 0 本地持久化模式（已预留 Supabase 云同步接口）。'}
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
                      <div className="font-medium">导出 JSON 完整备份</div>
                      <div className="text-[10px] text-slate-400">保存机队、航线、过站与飞行日志</div>
                    </div>
                  </button>

                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 transition"
                  >
                    <Upload className="w-4 h-4 text-amber-400" />
                    <div className="text-left">
                      <div className="font-medium">导入 JSON 备份恢复</div>
                      <div className="text-[10px] text-slate-400">从本地 JSON 文件恢复全部状态</div>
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
                      <span>重置为初始种子数据 (49机 + 33线)</span>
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
