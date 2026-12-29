import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileUp,
  Globe2,
  Plane,
  Plus,
  Radio,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AIRLINE_PRESETS, AirlinePreset } from '../data/airlinePresets';
import { useI18n } from '../i18n/I18nContext';
import { parseBulkAirframeBindings } from '../services/simbriefService';
import { pollTelemetrySnapshot } from '../services/telemetryService';
import {
  Aircraft,
  AirportMeta,
  LiveSimTelemetrySnapshot,
  PilotDivision,
  PilotProfile,
  RoutePair,
  SimbriefUnits,
  TelemetrySourceMode,
} from '../types/efb';
import { resolveAirportMeta } from '../utils/timeUtils';

interface AirlineHubModalProps {
  profile: PilotProfile;
  fleet: Aircraft[];
  routes: RoutePair[];
  customAirports: Record<string, AirportMeta>;
  onClose: () => void;
  onUpdateProfile: (next: PilotProfile) => void;
  onUpdateAircraftAirframes?: (updates: Record<string, string | undefined>) => void;
  onImportPreset: (preset: AirlinePreset) => void;
  onRemovePreset: (preset: AirlinePreset) => void;
  onResetFleetAndRoutes: () => void;
  onOpenOnboarding?: () => void;
  liveTelemetry?: LiveSimTelemetrySnapshot | null;
  onImportTelemetryReplay?: (rawJson: string) => { ok: boolean; message: string };
  onClearLiveTelemetry?: () => void;
}

export const AirlineHubModal: React.FC<AirlineHubModalProps> = ({
  profile,
  fleet,
  routes,
  customAirports,
  onClose,
  onUpdateProfile,
  onUpdateAircraftAirframes,
  onImportPreset,
  onRemovePreset,
  onResetFleetAndRoutes,
  onOpenOnboarding,
  liveTelemetry,
  onImportTelemetryReplay,
  onClearLiveTelemetry,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const [showDangerZone, setShowDangerZone] = useState<boolean>(false);
  const [showAirframeDrawer, setShowAirframeDrawer] = useState<boolean>(false);
  const [showBulkPaste, setShowBulkPaste] = useState<boolean>(false);
  const [childRegInput, setChildRegInput] = useState<string>('');
  const [childIdInput, setChildIdInput] = useState<string>('');
  const [bulkPasteText, setBulkPasteText] = useState<string>('');
  const [bulkAppliedMsg, setBulkAppliedMsg] = useState<string | null>(null);

  // Editable current base & profile fields
  const [homeBase, setHomeBase] = useState<string>(profile.homeBase);
  const [airlineName, setAirlineName] = useState<string>(profile.airlineName);
  const [airlineIcao, setAirlineIcao] = useState<string>(profile.airlineIcao);
  const [callsignPrefix, setCallsignPrefix] = useState<string>(profile.callsignPrefix);
  const [simbriefUsername, setSimbriefUsername] = useState<string>(
    profile.simbriefUsername || ''
  );
  const [simbriefUnits, setSimbriefUnits] = useState<SimbriefUnits>(
    profile.simbriefUnits === 'LBS' ? 'LBS' : 'KGS'
  );
  const [pilotDivision, setPilotDivision] = useState<PilotDivision>(
    profile.pilotDivision || 'ALL'
  );
  const [typeRatings, setTypeRatings] = useState<string[]>(profile.typeRatings || []);
  const [avoidRussianAirspace, setAvoidRussianAirspace] = useState<boolean>(
    profile.avoidRussianAirspace !== false
  );
  const [telemetryEnabled, setTelemetryEnabled] = useState<boolean>(
    Boolean(profile.telemetryEnabled)
  );
  const [telemetryAutoSyncSimTime, setTelemetryAutoSyncSimTime] = useState<boolean>(
    Boolean(profile.telemetryAutoSyncSimTime)
  );
  const [telemetryMode, setTelemetryMode] = useState<TelemetrySourceMode>(
    profile.telemetryMode || (profile.telemetryEnabled ? 'LOCAL_POLL' : 'OFF')
  );
  const [telemetryLocalPort, setTelemetryLocalPort] = useState<number>(
    profile.telemetryLocalPort || 18765
  );
  const [showTelemetryDrawer, setShowTelemetryDrawer] = useState<boolean>(false);
  const [telemetryTestMsg, setTelemetryTestMsg] = useState<string | null>(null);
  const [telemetryTesting, setTelemetryTesting] = useState<boolean>(false);
  const replayFileInputRef = React.useRef<HTMLInputElement>(null);
  const [airframesByType, setAirframesByType] = useState<Record<string, string>>(
    profile.simbriefAirframesByType || {}
  );

  const fleetTypes = useMemo(
    () => Array.from(new Set(fleet.map((a) => a.type.toUpperCase()))).sort(),
    [fleet]
  );
  const boundChildAircraft = useMemo(
    () =>
      fleet
        .filter((a) => Boolean(a.simbriefAirframeId && a.simbriefAirframeId.trim()))
        .sort((a, b) => a.registration.localeCompare(b.registration)),
    [fleet]
  );
  const fleetRegSet = useMemo(
    () => new Set(fleet.map((a) => a.registration.toUpperCase())),
    [fleet]
  );
  const parsedBulk = useMemo(
    () => parseBulkAirframeBindings(bulkPasteText, fleetRegSet),
    [bulkPasteText, fleetRegSet]
  );
  const buildVersionTag =
    typeof __APP_VERSION__ !== 'undefined' && typeof __GIT_SHA__ !== 'undefined'
      ? `${__APP_VERSION__} · ${__GIT_SHA__}`
      : 'v20.0 · dev';

  const toggleTypeRating = (code: string) => {
    setTypeRatings((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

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
    const cleanedAirframes: Record<string, string> = {};
    for (const [k, v] of Object.entries(airframesByType)) {
      const trimmed = v.trim();
      if (trimmed) cleanedAirframes[k.toUpperCase()] = trimmed;
    }
    onUpdateProfile({
      ...profile,
      homeBase: cleanBase,
      clockAirportIcao: cleanBase,
      airlineName: airlineName.trim() || 'Custom Airline',
      airlineIcao: airlineIcao.trim().toUpperCase() || 'MYE',
      callsignPrefix: callsignPrefix.trim().toUpperCase() || 'MY',
      simbriefUsername: simbriefUsername.trim(),
      simbriefUnits,
      simbriefAirframesByType: cleanedAirframes,
      pilotDivision,
      typeRatings,
      avoidRussianAirspace,
      telemetryEnabled,
      telemetryAutoSyncSimTime,
      telemetryMode: telemetryEnabled
        ? telemetryMode === 'OFF'
          ? 'LOCAL_POLL'
          : telemetryMode
        : 'OFF',
      telemetryLocalPort:
        Number.isFinite(telemetryLocalPort) &&
        telemetryLocalPort >= 1024 &&
        telemetryLocalPort <= 65535
          ? Math.round(telemetryLocalPort)
          : 18765,
      activeAirlineId:
        airlineIcao.trim().toUpperCase() === profile.airlineIcao
          ? profile.activeAirlineId
          : 'custom',
    });
    onClose();
  };

  const handleTestTelemetryConnection = async () => {
    const modeToTest: TelemetrySourceMode =
      telemetryMode === 'OFF' ? 'LOCAL_POLL' : telemetryMode;
    if (modeToTest === 'REPLAY') {
      setTelemetryTestMsg(
        liveTelemetry
          ? isZh
            ? `回放就绪 · ${liveTelemetry.phase} · ${liveTelemetry.simTimeUtc.slice(11, 16)}Z`
            : `Replay loaded · ${liveTelemetry.phase} · ${liveTelemetry.simTimeUtc.slice(11, 16)}Z`
          : isZh
          ? '请先导入模拟回放 JSON 文件'
          : 'Import a replay JSON file first'
      );
      return;
    }
    setTelemetryTesting(true);
    setTelemetryTestMsg(null);
    const res = await pollTelemetrySnapshot(modeToTest, {
      localPort: telemetryLocalPort,
    });
    setTelemetryTesting(false);
    if (res.tableMissing) {
      setTelemetryTestMsg(
        isZh
          ? '未检测到可选 sim_telemetry 表（不影响既有功能；如需云端遥测请执行 bridge/supabase_telemetry_optional.sql）'
          : 'Optional sim_telemetry table not installed (run bridge/supabase_telemetry_optional.sql if needed)'
      );
    } else if (res.snapshot) {
      setTelemetryTestMsg(
        isZh
          ? `连接成功 · ${res.snapshot.phase} · FL${Math.round(res.snapshot.altitudeFt / 100)} · ${res.snapshot.simTimeUtc.slice(11, 16)}Z`
          : `Connected · ${res.snapshot.phase} · FL${Math.round(res.snapshot.altitudeFt / 100)} · ${res.snapshot.simTimeUtc.slice(11, 16)}Z`
      );
    } else {
      setTelemetryTestMsg(
        isZh
          ? `未收到遥测帧（${res.error || '暂无实时数据'}）`
          : `No live frame (${res.error || 'idle'})`
      );
    }
  };

  const handleReplayFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportTelemetryReplay) return;
    try {
      const text = await file.text();
      const res = onImportTelemetryReplay(text);
      if (res.ok) {
        setTelemetryEnabled(true);
        setTelemetryMode('REPLAY');
      }
      setTelemetryTestMsg(res.message);
    } catch {
      setTelemetryTestMsg(isZh ? '读取回放 JSON 失败' : 'Failed to read replay JSON');
    }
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
              {t.hubModal.subtitle && (
                <p className="text-xs text-slate-400">{t.hubModal.subtitle}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenOnboarding && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOnboarding();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-[#38BDF8]/35 text-[11px] font-medium text-[#38BDF8] transition whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t.hubModal.reopenOnboardingBtn}</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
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

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div className="sm:col-span-3">
                <label className="block text-[11px] text-slate-400 mb-1">
                  {isZh
                    ? 'SimBrief Pilot ID / 用户名'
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
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {t.hubModal.simbriefUnitsLabel}
                </label>
                <div className="grid grid-cols-2 h-9 rounded-lg bg-[#111827] border border-slate-700 p-0.5 text-xs font-mono">
                  <button
                    type="button"
                    onClick={() => setSimbriefUnits('KGS')}
                    className={`rounded-md font-semibold transition ${
                      simbriefUnits === 'KGS'
                        ? 'bg-[#006564] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    KG
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimbriefUnits('LBS')}
                    className={`rounded-md font-semibold transition ${
                      simbriefUnits === 'LBS'
                        ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    LB
                  </button>
                </div>
              </div>
            </div>

            {/* Pilot Qualification Profile (Division + Type Ratings) */}
            <div className="rounded-xl bg-[#111827]/90 border border-slate-800 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5" />
                  <span>{t.hubModal.qualificationTitle}</span>
                </div>
                <div className="inline-flex rounded-lg bg-[#0B0F19] border border-slate-700/80 p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'PAX' as PilotDivision, label: t.hubModal.divisionPax },
                      { id: 'CARGO' as PilotDivision, label: t.hubModal.divisionCargo },
                      { id: 'ALL' as PilotDivision, label: t.hubModal.divisionAll },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPilotDivision(opt.id)}
                      className={`px-2 py-1 rounded-md font-medium transition ${
                        pilotDivision === opt.id
                          ? 'bg-[#006564] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>{t.hubModal.typeRatingsLabel}</span>
                  <button
                    type="button"
                    onClick={() => setTypeRatings([])}
                    className={`text-[11px] px-2 py-0.5 rounded border transition ${
                      typeRatings.length === 0
                        ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40 font-medium'
                        : 'bg-[#0B0F19] text-slate-400 border-slate-700 hover:text-white'
                    }`}
                  >
                    {t.hubModal.typeRatingsUnrestricted}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {fleetTypes.map((code) => {
                    const selected = typeRatings.includes(code);
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => toggleTypeRating(code)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition ${
                          selected
                            ? 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/50 font-semibold'
                            : 'bg-[#0B0F19] text-slate-400 border-slate-800 hover:border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Airspace Corridor Policy Toggle (P19) */}
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-200">
                    {isZh ? '避开俄罗斯领空' : 'Avoid Russian Airspace'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {isZh
                      ? '欧线经中亚/土耳其 · 美东经北太平洋绕飞'
                      : 'Central Asia bypass (EU) & North Pacific bypass (US East)'}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={avoidRussianAirspace}
                  onClick={() => setAvoidRussianAirspace((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
                    avoidRussianAirspace
                      ? 'bg-[#006564] border-[#38BDF8]/60'
                      : 'bg-slate-800 border-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                      avoidRussianAirspace ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Collapsible SimBrief Saved Airframe Bindings (By Aircraft Type) */}
            <div className="rounded-xl bg-[#111827]/70 border border-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAirframeDrawer((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between text-xs text-slate-300 hover:bg-slate-800/40 transition"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {showAirframeDrawer ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#38BDF8]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <Plane className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>{t.hubModal.airframeBindingToggle}</span>
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {isZh
                    ? `子机 ${boundChildAircraft.length} · 机型 ${
                        Object.values(airframesByType).filter((v) => v.trim()).length
                      }/${fleetTypes.length}`
                    : `Tails ${boundChildAircraft.length} · Types ${
                        Object.values(airframesByType).filter((v) => v.trim()).length
                      }/${fleetTypes.length}`}
                </span>
              </button>
              {showAirframeDrawer && (
                <div className="px-3 pb-3 pt-2.5 border-t border-slate-800/80 space-y-3.5">
                  {/* Child Layer: Per-Registration Direct Binding (Highest Priority) */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-emerald-300">
                        {isZh
                          ? '1. 子层注册号直绑（优先级最高）'
                          : '1. Child Tail Bindings (Highest Priority)'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowBulkPaste((v) => !v)}
                        className="text-[11px] text-[#38BDF8] hover:underline"
                      >
                        {showBulkPaste
                          ? isZh
                            ? '收起批量导入'
                            : 'Hide Bulk Paste'
                          : isZh
                          ? '批量粘贴导入'
                          : 'Bulk Paste Import'}
                      </button>
                    </div>

                    {/* Quick Single Tail Add */}
                    <div className="flex flex-col sm:flex-row gap-1.5">
                      <input
                        type="text"
                        list="hub-child-reg-list"
                        value={childRegInput}
                        onChange={(e) => setChildRegInput(e.target.value.toUpperCase())}
                        placeholder={isZh ? '注册号 (如 B-LQA)' : 'Reg (e.g. B-LQA)'}
                        className="sm:w-32 h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-[11px] font-mono text-white uppercase focus:outline-none focus:border-[#38BDF8]"
                      />
                      <datalist id="hub-child-reg-list">
                        {fleet.map((a) => (
                          <option key={a.registration} value={a.registration}>
                            {a.registration} ({a.type})
                          </option>
                        ))}
                      </datalist>
                      <input
                        type="text"
                        value={childIdInput}
                        onChange={(e) => setChildIdInput(e.target.value)}
                        placeholder={
                          isZh ? 'SimBrief Internal ID (如 1307641_...)' : 'SimBrief Internal ID'
                        }
                        className="flex-1 h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-[11px] font-mono text-[#38BDF8] placeholder:font-sans placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const reg = childRegInput.trim().toUpperCase();
                          const id = childIdInput.trim();
                          if (!reg || !id || !onUpdateAircraftAirframes) return;
                          onUpdateAircraftAirframes({ [reg]: id });
                          setChildRegInput('');
                          setChildIdInput('');
                        }}
                        className="h-8 px-3 rounded-lg bg-[#006564] hover:bg-[#008987] text-[11px] font-semibold text-white transition whitespace-nowrap"
                      >
                        {isZh ? '绑定' : 'Bind'}
                      </button>
                    </div>

                    {/* Bulk Paste Drawer */}
                    {showBulkPaste && (
                      <div className="rounded-lg bg-[#0B0F19] border border-slate-800 p-2.5 space-y-2">
                        <textarea
                          rows={3}
                          value={bulkPasteText}
                          onChange={(e) => {
                            setBulkPasteText(e.target.value);
                            setBulkAppliedMsg(null);
                          }}
                          placeholder={'B-LQA=1307641_1712345678\nB-LRJ 1307641_1712349999'}
                          className="w-full rounded-lg bg-[#111827] border border-slate-700 px-2.5 py-1.5 text-[11px] font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono text-slate-400">
                            {isZh
                              ? `已识别 ${parsedBulk.entries.length} 条${
                                  parsedBulk.invalidLines.length > 0
                                    ? ` · 无效 ${parsedBulk.invalidLines.length} 行`
                                    : ''
                                }`
                              : `Parsed ${parsedBulk.entries.length}${
                                  parsedBulk.invalidLines.length > 0
                                    ? ` · ${parsedBulk.invalidLines.length} invalid`
                                    : ''
                                }`}
                          </span>
                          <button
                            type="button"
                            disabled={parsedBulk.entries.length === 0 || !onUpdateAircraftAirframes}
                            onClick={() => {
                              if (!onUpdateAircraftAirframes || parsedBulk.entries.length === 0) return;
                              const map: Record<string, string> = {};
                              let matchedCount = 0;
                              for (const item of parsedBulk.entries) {
                                if (item.inFleet) {
                                  map[item.registration] = item.airframeId;
                                  matchedCount += 1;
                                }
                              }
                              onUpdateAircraftAirframes(map);
                              setBulkAppliedMsg(
                                isZh
                                  ? `已绑定 ${matchedCount} 架子机模`
                                  : `Bound ${matchedCount} child airframes`
                              );
                              setBulkPasteText('');
                            }}
                            className="px-2.5 py-1 rounded-md bg-[#38BDF8]/20 hover:bg-[#38BDF8]/30 disabled:opacity-40 border border-[#38BDF8]/40 text-[#38BDF8] font-semibold transition"
                          >
                            {isZh ? '应用批量绑定' : 'Apply Bulk'}
                          </button>
                        </div>
                        {bulkAppliedMsg && (
                          <div className="text-[11px] text-emerald-300 font-mono">{bulkAppliedMsg}</div>
                        )}
                      </div>
                    )}

                    {/* Bound Child Tails List */}
                    {boundChildAircraft.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {boundChildAircraft.map((ac) => (
                          <span
                            key={ac.registration}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#0B0F19] border border-emerald-500/35 text-[11px] font-mono"
                          >
                            <strong className="text-white">{ac.registration}</strong>
                            <span className="text-slate-500">{ac.type}</span>
                            <span className="text-emerald-300 max-w-[130px] truncate">
                              {ac.simbriefAirframeId}
                            </span>
                            {onUpdateAircraftAirframes && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateAircraftAirframes({ [ac.registration.toUpperCase()]: undefined })
                                }
                                title={isZh ? '移除绑定' : 'Remove binding'}
                                className="text-slate-500 hover:text-rose-300"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Parent Layer: Per-Type Fallback Defaults */}
                  <div className="space-y-2 pt-2 border-t border-slate-800/70">
                    <div className="text-[11px] font-semibold text-slate-300">
                      {isZh
                        ? '2. 父层机型默认（无子机模时兜底）'
                        : '2. Parent Type Defaults (Fallback)'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {fleetTypes.map((code) => (
                        <div key={code} className="flex items-center gap-2">
                          <span className="w-14 shrink-0 font-mono text-[11px] font-bold text-[#38BDF8]">
                            {code}
                          </span>
                          <input
                            type="text"
                            value={airframesByType[code] || ''}
                            onChange={(e) =>
                              setAirframesByType((prev) => ({
                                ...prev,
                                [code]: e.target.value,
                              }))
                            }
                            placeholder={isZh ? '留空回退通用机型' : 'Leave blank for generic'}
                            className="flex-1 h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-[11px] font-mono text-white placeholder:font-sans placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Optional MSFS Light Bridge Telemetry (P20) */}
            <div className="rounded-xl bg-[#111827]/70 border border-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowTelemetryDrawer((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between text-xs text-slate-300 hover:bg-slate-800/40 transition"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {showTelemetryDrawer ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#38BDF8]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <Radio className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>{t.telemetry.settingsTitle}</span>
                </span>
                <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                  {telemetryEnabled
                    ? telemetryMode === 'LOCAL_POLL'
                      ? `LOCAL :${telemetryLocalPort}`
                      : telemetryMode
                    : 'OFF'}
                </span>
              </button>

              {showTelemetryDrawer && (
                <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-3 text-xs">
                  {/* Master Switch */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-200">{t.telemetry.enableLabel}</div>
                      <div className="text-[11px] text-slate-400">{t.telemetry.enableHint}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={telemetryEnabled}
                      onClick={() => {
                        setTelemetryEnabled((prev) => {
                          const next = !prev;
                          if (next && telemetryMode === 'OFF') setTelemetryMode('LOCAL_POLL');
                          return next;
                        });
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
                        telemetryEnabled
                          ? 'bg-[#006564] border-[#38BDF8]/60'
                          : 'bg-slate-800 border-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                          telemetryEnabled ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Source Mode Buttons */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-slate-400">{t.telemetry.modeLabel}</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'LOCAL_POLL' as const, label: t.telemetry.modeLocal },
                          { id: 'SUPABASE' as const, label: t.telemetry.modeSupabase },
                          { id: 'REPLAY' as const, label: t.telemetry.modeReplay },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setTelemetryMode(m.id);
                            setTelemetryEnabled(true);
                          }}
                          className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition whitespace-nowrap ${
                            telemetryMode === m.id && telemetryEnabled
                              ? 'bg-[#006564] text-white border-[#38BDF8]/50'
                              : 'bg-[#0B0F19] text-slate-400 border-slate-700/80 hover:text-slate-200'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Local Port + Auto-Sync Sim Time */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {telemetryMode === 'LOCAL_POLL' && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400 block">
                          {t.telemetry.localPortLabel}
                        </label>
                        <input
                          type="number"
                          min={1024}
                          max={65535}
                          value={telemetryLocalPort}
                          onChange={(e) => setTelemetryLocalPort(Number(e.target.value) || 18765)}
                          className="w-full h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs font-mono text-[#38BDF8] focus:outline-none focus:border-[#38BDF8]"
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#0B0F19] border border-slate-800 px-2.5 py-1.5">
                      <span className="text-[11px] text-slate-200">
                        {t.telemetry.autoSyncSimTimeLabel}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={telemetryAutoSyncSimTime}
                        onClick={() => setTelemetryAutoSyncSimTime((v) => !v)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition ${
                          telemetryAutoSyncSimTime
                            ? 'bg-[#006564] border-[#38BDF8]/60'
                            : 'bg-slate-800 border-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                            telemetryAutoSyncSimTime ? 'translate-x-4' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Replay Import & Connection Test */}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={replayFileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleReplayFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => replayFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-sky-300 transition whitespace-nowrap"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      <span>{t.telemetry.importReplayBtn}</span>
                    </button>
                    <button
                      type="button"
                      disabled={telemetryTesting}
                      onClick={handleTestTelemetryConnection}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#006564]/50 hover:bg-[#006564]/75 border border-[#38BDF8]/40 text-[11px] font-medium text-white transition whitespace-nowrap disabled:opacity-50"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>
                        {telemetryTesting ? t.telemetry.testingBtn : t.telemetry.testConnBtn}
                      </span>
                    </button>
                    {liveTelemetry && onClearLiveTelemetry && (
                      <button
                        type="button"
                        onClick={() => {
                          onClearLiveTelemetry();
                          setTelemetryTestMsg(isZh ? '已清除当前遥测预览' : 'Cleared telemetry preview');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[11px] text-slate-300 transition whitespace-nowrap"
                      >
                        <X className="w-3 h-3" />
                        <span>{t.telemetry.clearPreviewBtn}</span>
                      </button>
                    )}
                  </div>

                  {telemetryTestMsg && (
                    <div className="rounded-lg bg-[#0B0F19] border border-slate-700/80 px-2.5 py-1.5 text-[11px] font-mono text-slate-300">
                      {telemetryTestMsg}
                    </div>
                  )}
                </div>
              )}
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

          {/* Section 3: Collapsed Danger Zone + Build Version Watermark */}
          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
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
            <span className="font-mono text-[10px] text-slate-500 select-all">
              MyEFB {buildVersionTag} · {fleet.length} {t.hubModal.aircraftCountUnit}
            </span>
          </div>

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
  );
};
