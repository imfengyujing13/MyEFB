import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Globe2,
  Plane,
  Radio,
  Sparkles,
  X,
} from 'lucide-react';
import { AIRLINE_PRESETS, AirlinePreset } from '../data/airlinePresets';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  PilotDivision,
  PilotMode,
  PilotProfile,
  RoutePair,
  SimbriefUnits,
} from '../types/efb';
import { buildCuratedStarterRoutes } from '../utils/routeBookUtils';
import { resolveAirportMeta } from '../utils/timeUtils';

export type StarterRoutePack = 'BLANK' | 'CURATED' | 'FULL';

export interface OnboardingResult {
  profile: PilotProfile;
  selectedPreset: AirlinePreset;
  routePack: StarterRoutePack;
  starterRoutes: RoutePair[];
  starterFleet: Aircraft[];
  purgedSeedRoutes: boolean;
}

interface OnboardingModalProps {
  currentProfile: PilotProfile;
  customAirports: Record<string, AirportMeta>;
  isReopen?: boolean;
  onSkip: () => void;
  onComplete: (result: OnboardingResult) => void;
}

const FREELANCE_AIRCRAFT_POOL: Array<{
  registration: string;
  type: string;
  typeName: string;
}> = [
  { registration: 'N350MY', type: 'A35K', typeName: 'Airbus A350-1000' },
  { registration: 'N359MY', type: 'A359', typeName: 'Airbus A350-900' },
  { registration: 'N777MY', type: 'B77W', typeName: 'Boeing 777-300ER' },
  { registration: 'N789MY', type: 'B789', typeName: 'Boeing 787-9 Dreamliner' },
  { registration: 'N333MY', type: 'A333', typeName: 'Airbus A330-300' },
  { registration: 'N321MY', type: 'A21N', typeName: 'Airbus A321neo' },
  { registration: 'N748MY', type: 'B748F', typeName: 'Boeing 747-8F Freighter' },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  currentProfile,
  customAirports,
  isReopen = false,
  onSkip,
  onComplete,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pilotMode, setPilotMode] = useState<PilotMode>(currentProfile.pilotMode || 'CAREER');
  const [selectedAirlineId, setSelectedAirlineId] = useState<string>(
    currentProfile.activeAirlineId &&
      AIRLINE_PRESETS.some((p) => p.id === currentProfile.activeAirlineId)
      ? currentProfile.activeAirlineId
      : 'cpa'
  );
  const [freelanceBase, setFreelanceBase] = useState<string>(currentProfile.homeBase || 'VHHH');
  const [pilotDivision, setPilotDivision] = useState<PilotDivision>(
    currentProfile.pilotDivision || 'ALL'
  );
  const [typeRatings, setTypeRatings] = useState<string[]>(currentProfile.typeRatings || []);
  const [routePack, setRoutePack] = useState<StarterRoutePack>('BLANK');
  const [units, setUnits] = useState<SimbriefUnits>(
    currentProfile.simbriefUnits === 'LBS' ? 'LBS' : 'KGS'
  );
  const [simbriefUsername, setSimbriefUsername] = useState<string>(
    currentProfile.simbriefUsername || ''
  );
  const [livingFleetEnabled, setLivingFleetEnabled] = useState<boolean>(
    currentProfile.livingFleetEnabled !== false
  );

  const selectedPreset = useMemo(
    () => AIRLINE_PRESETS.find((p) => p.id === selectedAirlineId) || AIRLINE_PRESETS[0],
    [selectedAirlineId]
  );

  const availableTypes = useMemo(() => {
    const sourceFleet = pilotMode === 'FREELANCE' ? FREELANCE_AIRCRAFT_POOL : selectedPreset.fleet;
    return Array.from(new Set(sourceFleet.map((a) => a.type.toUpperCase()))).sort();
  }, [pilotMode, selectedPreset]);

  const curatedPreviewCount = useMemo(
    () => buildCuratedStarterRoutes(selectedPreset).length,
    [selectedPreset]
  );

  const resolvedFreelanceBase = resolveAirportMeta(freelanceBase || 'VHHH', customAirports);

  const toggleTypeRating = (code: string) => {
    setTypeRatings((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleFinish = () => {
    const cleanBase =
      pilotMode === 'FREELANCE'
        ? freelanceBase.trim().toUpperCase().slice(0, 4) || 'VHHH'
        : selectedPreset.homeBase;

    const starterRoutes: RoutePair[] =
      routePack === 'BLANK'
        ? []
        : routePack === 'CURATED'
        ? buildCuratedStarterRoutes(selectedPreset)
        : selectedPreset.routes.map((r) => ({ ...r, source: 'SEED' as const }));

    const starterFleet: Aircraft[] =
      pilotMode === 'FREELANCE'
        ? FREELANCE_AIRCRAFT_POOL.map((f) => ({
            registration: f.registration,
            type: f.type,
            typeName: f.typeName,
            airlineIcao: 'MYE',
            airlineName: isZh ? '自由机长' : 'Freelance',
            currentLocation: cleanBase,
            totalMinutes: 0,
            totalCycles: 0,
            isCustom: true,
          }))
        : selectedPreset.fleet.map((a) => ({ ...a }));

    const nextProfile: PilotProfile = {
      ...currentProfile,
      pilotMode,
      onboardingCompleted: true,
      homeBase: cleanBase,
      clockAirportIcao: cleanBase,
      activeAirlineId: pilotMode === 'FREELANCE' ? 'custom' : selectedPreset.id,
      airlineIcao: pilotMode === 'FREELANCE' ? 'MYE' : selectedPreset.airlineIcao,
      airlineName:
        pilotMode === 'FREELANCE'
          ? isZh
            ? '自由机长'
            : 'Freelance Captain'
          : selectedPreset.airlineName,
      callsignPrefix: pilotMode === 'FREELANCE' ? 'MY' : selectedPreset.callsignPrefix,
      themeAccent: pilotMode === 'FREELANCE' ? '#006564' : selectedPreset.themeAccent,
      pilotDivision,
      typeRatings: typeRatings.filter((tr) => availableTypes.includes(tr)),
      simbriefUnits: units,
      simbriefUsername: simbriefUsername.trim(),
      livingFleetEnabled,
    };

    onComplete({
      profile: nextProfile,
      selectedPreset,
      routePack,
      starterRoutes,
      starterFleet,
      purgedSeedRoutes: routePack === 'BLANK',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[92dvh] rounded-t-2xl sm:rounded-2xl bg-[#0F172A] border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#0B0F19] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#006564]/40 border border-[#38BDF8]/40 flex items-center justify-center shrink-0">
              <Plane className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                {t.onboarding.title}
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono text-slate-400">
                <span className={step === 1 ? 'text-[#38BDF8] font-bold' : ''}>
                  1. {t.onboarding.step1Short}
                </span>
                <span>→</span>
                <span className={step === 2 ? 'text-[#38BDF8] font-bold' : ''}>
                  2. {t.onboarding.step2Short}
                </span>
                <span>→</span>
                <span className={step === 3 ? 'text-[#38BDF8] font-bold' : ''}>
                  3. {t.onboarding.step3Short}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onSkip}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-300 hover:text-white transition shrink-0"
          >
            <span>{isReopen ? (isZh ? '关闭' : 'Close') : t.onboarding.skipBtn}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* STEP 1: Pilot Mode + Airline/Base + Qualification */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPilotMode('CAREER')}
                  className={`rounded-xl p-3.5 text-left border transition ${
                    pilotMode === 'CAREER'
                      ? 'bg-[#006564]/25 border-[#38BDF8]/60 shadow-lg'
                      : 'bg-[#111827] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                      <Briefcase className="w-4 h-4 text-[#38BDF8]" />
                      <span>{t.onboarding.modeCareerTitle}</span>
                    </span>
                    {pilotMode === 'CAREER' && <Check className="w-4 h-4 text-[#38BDF8]" />}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                    {t.onboarding.modeCareerDesc}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPilotMode('FREELANCE')}
                  className={`rounded-xl p-3.5 text-left border transition ${
                    pilotMode === 'FREELANCE'
                      ? 'bg-sky-500/15 border-sky-400/60 shadow-lg'
                      : 'bg-[#111827] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                      <Globe2 className="w-4 h-4 text-emerald-400" />
                      <span>{t.onboarding.modeFreelanceTitle}</span>
                    </span>
                    {pilotMode === 'FREELANCE' && <Check className="w-4 h-4 text-sky-300" />}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                    {t.onboarding.modeFreelanceDesc}
                  </p>
                </button>
              </div>

              {pilotMode === 'CAREER' ? (
                <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">
                      {t.onboarding.selectAirlineLabel}
                    </span>
                    <span className="font-mono text-[11px] text-[#38BDF8]">
                      {selectedPreset.callsignPrefix} · {selectedPreset.homeBase}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-1">
                    {AIRLINE_PRESETS.map((preset) => {
                      const active = preset.id === selectedPreset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setSelectedAirlineId(preset.id);
                            setTypeRatings([]);
                          }}
                          className={`px-2.5 py-2 rounded-lg border text-left transition ${
                            active
                              ? 'bg-[#006564]/35 border-[#38BDF8]/60 text-white'
                              : 'bg-[#0B0F19] border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                            <strong className="text-[#38BDF8]">{preset.callsignPrefix}</strong>
                            <span className="text-slate-400">{preset.homeBase}</span>
                          </div>
                          <div className="text-[11px] truncate mt-0.5">
                            {isZh ? preset.airlineNameZh : preset.airlineName}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 space-y-2">
                  <label className="block text-xs font-semibold text-slate-200">
                    {t.onboarding.freelanceStartAirport}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={4}
                      value={freelanceBase}
                      onChange={(e) => setFreelanceBase(e.target.value.toUpperCase())}
                      placeholder="VHHH / EGLL / KJFK"
                      className="w-28 h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono font-bold text-[#38BDF8] uppercase focus:outline-none focus:border-[#38BDF8]"
                    />
                    <span className="text-xs text-slate-300 font-mono truncate">
                      {resolvedFreelanceBase.city} · {resolvedFreelanceBase.timezone}
                    </span>
                  </div>
                </div>
              )}

              {/* Division + Type Ratings */}
              <div className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-200">
                    {t.hubModal.qualificationTitle}
                  </span>
                  <div className="inline-flex rounded-lg bg-[#0B0F19] border border-slate-700 p-0.5 text-[11px]">
                    {(['ALL', 'PAX', 'CARGO'] as PilotDivision[]).map((div) => (
                      <button
                        key={div}
                        type="button"
                        onClick={() => setPilotDivision(div)}
                        className={`px-2.5 py-1 rounded-md font-medium transition ${
                          pilotDivision === div
                            ? 'bg-[#006564] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {div === 'ALL'
                          ? t.hubModal.divisionAll
                          : div === 'PAX'
                          ? t.hubModal.divisionPax
                          : t.hubModal.divisionCargo}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTypeRatings([])}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                      typeRatings.length === 0
                        ? 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/50'
                        : 'bg-[#0B0F19] text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {t.hubModal.typeRatingsUnrestricted}
                  </button>
                  {availableTypes.map((tp) => {
                    const checked = typeRatings.includes(tp);
                    return (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => toggleTypeRating(tp)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition ${
                          checked
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 font-semibold'
                            : 'bg-[#0B0F19] text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {tp}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Starter Route Book Choice */}
          {step === 2 && (
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-200">
                {t.onboarding.step2Title}
              </div>

              {(
                [
                  {
                    id: 'BLANK' as const,
                    title: t.onboarding.packBlankTitle,
                    badge: isZh ? '推荐' : 'Recommended',
                    desc: t.onboarding.packBlankDesc,
                    count: '0',
                  },
                  {
                    id: 'CURATED' as const,
                    title: t.onboarding.packCuratedTitle,
                    badge: `${curatedPreviewCount} ${t.routes.pairsLabel}`,
                    desc: t.onboarding.packCuratedDesc,
                    count: String(curatedPreviewCount),
                  },
                  {
                    id: 'FULL' as const,
                    title: t.onboarding.packFullTitle,
                    badge: `${selectedPreset.routes.length} ${t.routes.pairsLabel}`,
                    desc: t.onboarding.packFullDesc,
                    count: String(selectedPreset.routes.length),
                  },
                ] as const
              ).map((opt) => {
                const active = routePack === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRoutePack(opt.id)}
                    className={`w-full rounded-xl p-3.5 text-left border transition flex items-start justify-between gap-3 ${
                      active
                        ? 'bg-[#006564]/25 border-[#38BDF8]/60 shadow-lg'
                        : 'bg-[#111827] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs sm:text-sm font-bold text-white">
                          {opt.title}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/35">
                          {opt.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{opt.desc}</p>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                        active
                          ? 'bg-[#38BDF8] border-[#38BDF8] text-slate-950'
                          : 'border-slate-600'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* STEP 3: Operational Preferences */}
          {step === 3 && (
            <div className="space-y-3.5">
              <div className="rounded-xl bg-[#111827] border border-slate-800 p-4 space-y-3.5">
                {/* Weight Units */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-200">
                    {t.hubModal.simbriefUnitsLabel}
                  </span>
                  <div className="grid grid-cols-2 w-32 h-8 rounded-lg bg-[#0B0F19] border border-slate-700 p-0.5 text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setUnits('KGS')}
                      className={`rounded-md font-semibold transition ${
                        units === 'KGS'
                          ? 'bg-[#006564] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      KG
                    </button>
                    <button
                      type="button"
                      onClick={() => setUnits('LBS')}
                      className={`rounded-md font-semibold transition ${
                        units === 'LBS'
                          ? 'bg-[#006564] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      LB
                    </button>
                  </div>
                </div>

                {/* Optional SimBrief Pilot ID */}
                <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                  <label className="block text-xs font-semibold text-slate-200">
                    SimBrief Pilot ID ({isZh ? '可选' : 'Optional'})
                  </label>
                  <input
                    type="text"
                    value={simbriefUsername}
                    onChange={(e) => setSimbriefUsername(e.target.value)}
                    placeholder={isZh ? '留空稍后在设置填写' : 'Optional — can set later'}
                    className="w-full h-9 rounded-lg bg-[#0B0F19] border border-slate-700 px-3 text-xs font-mono text-[#38BDF8] placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>

                {/* Living Fleet Toggle */}
                <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 text-sky-400" />
                      <span>{t.fleet.livingFleetToggleLabel}</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {t.fleet.livingFleetActiveHint}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLivingFleetEnabled((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold border transition shrink-0 ${
                      livingFleetEnabled
                        ? 'bg-sky-500/20 text-sky-300 border-sky-400/50'
                        : 'bg-[#0B0F19] text-slate-500 border-slate-700'
                    }`}
                  >
                    {livingFleetEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Compact Summary Strip */}
              <div className="rounded-xl bg-[#0B0F19] border border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-300">
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {pilotMode === 'CAREER'
                      ? `${selectedPreset.callsignPrefix} · ${selectedPreset.homeBase}`
                      : `FREELANCE · ${freelanceBase || 'VHHH'}`}
                  </span>
                </span>
                <span>·</span>
                <span>
                  <Compass className="w-3 h-3 inline mr-1 text-[#38BDF8]" />
                  {routePack === 'BLANK'
                    ? t.onboarding.packBlankTitle
                    : routePack === 'CURATED'
                    ? `${curatedPreviewCount} ${t.routes.pairsLabel}`
                    : `${selectedPreset.routes.length} ${t.routes.pairsLabel}`}
                </span>
                <span>·</span>
                <span>{units === 'LBS' ? 'LB' : 'KG'}</span>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-4 sm:px-5 py-3 bg-[#0B0F19] border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{t.onboarding.prevBtn}</span>
            </button>
          ) : (
            <div />
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/40 text-xs font-semibold text-white transition"
            >
              <span>{t.onboarding.nextBtn}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition"
            >
              <Plane className="w-4 h-4" />
              <span>{t.onboarding.enterCockpitBtn}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
