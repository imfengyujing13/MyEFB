import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Globe2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AIRLINE_PRESETS, AirlinePreset } from '../data/airlinePresets';
import { useI18n } from '../i18n/I18nContext';
import { Aircraft, AirportMeta, PilotProfile, RoutePair } from '../types/efb';
import { resolveAirportMeta } from '../utils/timeUtils';

interface AirlineHubModalProps {
  profile: PilotProfile;
  fleet: Aircraft[];
  routes: RoutePair[];
  customAirports: Record<string, AirportMeta>;
  onClose: () => void;
  onUpdateProfile: (next: PilotProfile) => void;
  onImportPreset: (preset: AirlinePreset) => void;
  onRemovePreset: (preset: AirlinePreset) => void;
  onResetFleetAndRoutes: () => void;
}

export const AirlineHubModal: React.FC<AirlineHubModalProps> = ({
  profile,
  fleet,
  routes,
  customAirports,
  onClose,
  onUpdateProfile,
  onImportPreset,
  onRemovePreset,
  onResetFleetAndRoutes,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const [showDangerZone, setShowDangerZone] = useState<boolean>(false);

  // Editable current base & profile fields
  const [homeBase, setHomeBase] = useState<string>(profile.homeBase);
  const [airlineName, setAirlineName] = useState<string>(profile.airlineName);
  const [airlineIcao, setAirlineIcao] = useState<string>(profile.airlineIcao);
  const [callsignPrefix, setCallsignPrefix] = useState<string>(profile.callsignPrefix);
  const [simbriefUsername, setSimbriefUsername] = useState<string>(
    profile.simbriefUsername || ''
  );

  const resolvedBase = resolveAirportMeta(homeBase || 'VHHH', customAirports);

  // Detect loaded counts per airline ICAO
  const loadedStatsByAirline = useMemo(() => {
    const map: Record<string, { fleetCount: number; routeCount: number }> = {};
    for (const ac of fleet) {
      const code = (ac.airlineIcao || 'CPA').toUpperCase();
      if (!map[code]) map[code] = { fleetCount: 0, routeCount: 0 };
      map[code].fleetCount += 1;
    }
    for (const r of routes) {
      const code = (r.airlineIcao || 'CPA').toUpperCase();
      if (!map[code]) map[code] = { fleetCount: 0, routeCount: 0 };
      map[code].routeCount += 1;
    }
    return map;
  }, [fleet, routes]);

  const handleSaveProfileOnly = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBase = homeBase.trim().toUpperCase() || 'VHHH';
    onUpdateProfile({
      ...profile,
      homeBase: cleanBase,
      clockAirportIcao: cleanBase,
      airlineName: airlineName.trim() || 'Custom Airline',
      airlineIcao: airlineIcao.trim().toUpperCase() || 'MYE',
      callsignPrefix: callsignPrefix.trim().toUpperCase() || 'MY',
      simbriefUsername: simbriefUsername.trim(),
      activeAirlineId:
        airlineIcao.trim().toUpperCase() === profile.airlineIcao
          ? profile.activeAirlineId
          : 'custom',
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl bg-[#111827] border border-slate-700/90 shadow-2xl overflow-hidden my-6">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#006564]/40 via-[#111827] to-[#111827] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#006564]/40 border border-[#38BDF8]/30 text-[#38BDF8]">
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">{t.hubModal.title}</h2>
              <p className="text-xs text-slate-400">{t.hubModal.subtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6 max-h-[82vh] overflow-y-auto">
          {/* Section 1: Current Base & Basic Profile */}
          <form
            onSubmit={handleSaveProfileOnly}
            className="rounded-xl bg-[#0B0F19] border border-slate-800 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#38BDF8] flex items-center gap-1.5">
                <Globe2 className="w-4 h-4" />
                <span>{t.hubModal.currentProfile}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {resolvedBase.icao} ({resolvedBase.iata}) · {resolvedBase.city} ·{' '}
                {resolvedBase.timezone}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.homeBaseLabel}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={homeBase}
                  onChange={(e) => setHomeBase(e.target.value.toUpperCase())}
                  placeholder="VHHH"
                  className="w-full h-9 rounded-lg bg-[#111827] border border-slate-700 px-3 text-xs font-mono text-[#38BDF8] font-bold uppercase focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.airlineNameLabel}
                </label>
                <input
                  type="text"
                  value={airlineName}
                  onChange={(e) => setAirlineName(e.target.value)}
                  className="w-full h-9 rounded-lg bg-[#111827] border border-slate-700 px-3 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.airlineIcaoLabel}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={airlineIcao}
                  onChange={(e) => setAirlineIcao(e.target.value.toUpperCase())}
                  className="w-full h-9 rounded-lg bg-[#111827] border border-slate-700 px-3 text-xs font-mono text-white uppercase focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.callsignPrefixLabel}
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={callsignPrefix}
                  onChange={(e) => setCallsignPrefix(e.target.value.toUpperCase())}
                  className="w-full h-9 rounded-lg bg-[#111827] border border-slate-700 px-3 text-xs font-mono text-white uppercase focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                {isZh
                  ? 'SimBrief Pilot ID / Username（用于一键在线拉取最新 OFP 计划）'
                  : 'SimBrief Pilot ID / Username (for one-click online OFP fetch)'}
              </label>
              <input
                type="text"
                value={simbriefUsername}
                onChange={(e) => setSimbriefUsername(e.target.value)}
                placeholder={
                  isZh ? '如: 123456 或 your_simbrief_username' : 'e.g. 123456 or your_username'
                }
                className="w-full h-9 rounded-lg bg-[#111827] border border-slate-700 px-3 text-xs font-mono text-[#38BDF8] focus:outline-none focus:border-[#38BDF8]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">{t.hubModal.customDesc}</span>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white transition"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{t.hubModal.saveProfileBtn}</span>
              </button>
            </div>
          </form>

          {/* Section 2: Global Airline Presets (Reversible Per-Airline Import / Remove) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#38BDF8]" />
                <span>{t.hubModal.presetsTitle}</span>
              </span>
              <span className="text-[11px] text-slate-400">
                {t.hubModal.safePresetNote}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {AIRLINE_PRESETS.map((preset) => {
                const loaded = loadedStatsByAirline[preset.airlineIcao.toUpperCase()];
                const isLoaded = Boolean(loaded && (loaded.fleetCount > 0 || loaded.routeCount > 0));
                const isPrimary = profile.airlineIcao.toUpperCase() === preset.airlineIcao.toUpperCase();

                return (
                  <div
                    key={preset.id}
                    className={`rounded-xl bg-[#0B0F19] border p-3.5 flex flex-col justify-between transition ${
                      isLoaded
                        ? 'border-emerald-500/40'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: preset.themeAccent }}
                          />
                          <span className="text-xs font-bold text-white truncate">
                            {isZh ? preset.airlineNameZh : preset.airlineName}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-[#38BDF8] shrink-0">
                          {preset.airlineIcao} / {preset.callsignPrefix}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          Base{' '}
                          <span className="font-mono text-slate-200 font-semibold">
                            {preset.homeBase} ({preset.homeBaseIata})
                          </span>
                        </span>
                        {isLoaded && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono text-[10px]">
                            <Check className="w-2.5 h-2.5" />
                            <span>{t.hubModal.loadedBadge}</span>
                          </span>
                        )}
                        {isPrimary && (
                          <span className="text-[10px] font-mono text-[#38BDF8]">
                            ({isZh ? '主基地' : 'Primary'})
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-slate-500 mt-1.5 line-clamp-2">
                        {preset.description}
                      </p>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {preset.fleet.length} {t.hubModal.aircraftCountUnit} · {preset.routes.length}{' '}
                        {t.hubModal.routeCountUnit}
                      </span>

                      {isLoaded ? (
                        <button
                          type="button"
                          onClick={() => {
                            const ok = window.confirm(
                              isZh
                                ? `确定移除【${preset.airlineNameZh}】的机队与航线预设吗？\n\n安全保障：\n• 正在执飞或过站中的飞机不会被移除；\n• 您的全部历史飞行日志与累计工时完全保留。`
                                : `Remove ${preset.airlineName} preset fleet & routes?\n\nSafety:\n• Aircraft with active tasks will be kept;\n• All flight logs and cumulative hours remain untouched.`
                            );
                            if (ok) onRemovePreset(preset);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-red-500/20 text-slate-300 hover:text-red-300 border border-slate-700 hover:border-red-500/40 transition whitespace-nowrap"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{t.hubModal.removePresetBtn}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onImportPreset(preset)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#006564]/45 hover:bg-[#006564] text-white border border-[#006564] transition whitespace-nowrap"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{t.hubModal.importPresetBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 3: Collapsed Danger Zone (Isolated at Bottom) */}
          <div className="pt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => setShowDangerZone((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-red-300 transition"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{t.hubModal.dangerZoneToggle}</span>
              {showDangerZone ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>

            {showDangerZone && (
              <div className="mt-2.5 rounded-xl bg-red-500/[0.06] border border-red-500/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-slate-300 max-w-xl">
                  {t.hubModal.dangerResetDesc}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const ok = window.confirm(
                      isZh
                        ? '确定重置全部机队与航线为默认国泰预设吗？您的历史飞行日志将完整保留，且重置后会立刻从日志自动恢复累计工时。'
                        : 'Reset all fleet & routes back to default CPA preset? Your flight logbook is preserved and hours will auto-reconcile immediately.'
                    );
                    if (ok) {
                      onResetFleetAndRoutes();
                      onClose();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs font-semibold text-red-200 transition whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t.hubModal.dangerResetBtn}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
