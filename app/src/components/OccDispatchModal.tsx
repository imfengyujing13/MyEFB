import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bot,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  Dices,
  ExternalLink,
  Info,
  MapPin,
  Package,
  Plane,
  Radio,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DispatchTask,
  FlightLogEntry,
  FlightNumberTier,
  PilotProfile,
  RoutePair,
  SimbriefUnits,
} from '../types/efb';
import { getAircraftMaxEteMinutes, isCargoAircraftType } from '../utils/aircraftSpecs';
import { formatUtcHhMmZ } from '../utils/flightOpsUtils';
import {
  buildDispatchFromMultiLegProposal,
  buildDispatchFromOccProposal,
  buildOccContextForAi,
  buildSimbriefDispatchUrl,
  buildTailHandoverSummary,
  computeLoadsheetForMission,
  DestinationTierFilter,
  DurationBucket,
  DutyModeFilter,
  formatLoadsheetSummary,
  FtlStandard,
  generateOccMissions,
  generateTimetableBiddingMissions,
  getDestinationTierMeta,
  getTierEconomicMeta,
  getQualifiedFleetPool,
  OCC_DESTINATION_TIERS,
  OCC_DURATION_BUCKETS,
  OCC_REGIONS,
  OccBiddingCategoryFilter,
  OccLoadsheet,
  OccMissionDutyMode,
  OccMissionProposal,
  OccRegion,
  parseAiMissionJson,
  ParsedAiMissionResult,
  RouteSourceFilter,
  TimeMetric,
} from '../utils/occScheduler';
import { OvernightReturnOption } from '../utils/scheduleTimetableEngine';
import {
  formatDurationMinutes,
  formatUtcZulu,
  getAirportLocalParts,
} from '../utils/timeUtils';

interface OccDispatchModalProps {
  profile: PilotProfile;
  routes: RoutePair[];
  fleet: Aircraft[];
  dispatches: DispatchTask[];
  logs: FlightLogEntry[];
  customAirports: Record<string, AirportMeta>;
  initialMultiLegOnly?: boolean;
  initialFocusDestIcao?: string;
  onClose: () => void;
  onAcceptMission: (
    task: DispatchTask,
    newRoute?: RoutePair,
    destAirportMeta?: AirportMeta
  ) => void;
}

const REGION_EN_LABELS: Record<OccRegion, string> = {
  中国大陆: 'Mainland CN',
  日韩港台: 'JP/KR/TW',
  东南亚: 'SE Asia',
  大洋洲: 'Oceania',
  欧洲: 'Europe',
  北美: 'N. America',
  '拉美/南美': 'Latin America',
  '中东/非洲': 'ME / Africa',
};

const CARD_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const OccDispatchModal: React.FC<OccDispatchModalProps> = ({
  profile,
  routes,
  fleet,
  dispatches,
  logs,
  customAirports,
  initialMultiLegOnly,
  initialFocusDestIcao,
  onClose,
  onAcceptMission,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const simbriefUnits: SimbriefUnits = profile.simbriefUnits === 'LBS' ? 'LBS' : 'KGS';
  const livingEnabled = profile.livingFleetEnabled !== false;

  // Dual OCC Mode: Timetable Roster Bidding (default when Living Fleet ON) vs Dynamic Custom OCC
  const [occMode, setOccMode] = useState<'TIMETABLE' | 'DYNAMIC'>(() =>
    livingEnabled ? 'TIMETABLE' : 'DYNAMIC'
  );
  const effectiveOccMode: 'TIMETABLE' | 'DYNAMIC' = livingEnabled ? occMode : 'DYNAMIC';

  // Filters
  const [standard, setStandard] = useState<FtlStandard>('STRICT');
  const [durationBucket, setDurationBucket] = useState<DurationBucket>('ALL');
  const [timeMetric, setTimeMetric] = useState<TimeMetric>('FLIGHT');
  const [selectedRegions, setSelectedRegions] = useState<OccRegion[]>([]);
  const [sourceFilter, setSourceFilter] = useState<RouteSourceFilter>('ALL');
  const [destinationTier, setDestinationTier] = useState<DestinationTierFilter>('ALL');
  const [biddingCategory, setBiddingCategory] = useState<OccBiddingCategoryFilter>('ALL');
  const [multiLegOnly, setMultiLegOnly] = useState<boolean>(Boolean(initialMultiLegOnly));
  const [dutyFilter, setDutyFilter] = useState<DutyModeFilter>('SMART');
  const [ignoreQualification, setIgnoreQualification] = useState<boolean>(false);
  const [forceHomeBase, setForceHomeBase] = useState<boolean>(false);
  const [seedOffset, setSeedOffset] = useState<number>(0);
  // Keep last 3 shown destination batches to strongly suppress repeats when rerolling
  const [recentBatches, setRecentBatches] = useState<string[][]>([]);

  // Per-card user overrides & progressive disclosure collapse state (defaults collapsed so ~2 cards fit on iPhone 390px)
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [cardDutyOverrides, setCardDutyOverrides] = useState<Record<string, OccMissionDutyMode>>({});
  const [cardRegOverrides, setCardRegOverrides] = useState<Record<string, string>>({});
  const [cardReturnOverrides, setCardReturnOverrides] = useState<Record<string, number>>({});
  const [cardSaveRoute, setCardSaveRoute] = useState<Record<string, boolean>>({});
  const [cardIncludePrevRoute, setCardIncludePrevRoute] = useState<Record<string, boolean>>({});
  const [cardChainScope, setCardChainScope] = useState<Record<string, 'FULL_4' | 'OUTBOUND_2'>>({});
  const [cardChainRoles, setCardChainRoles] = useState<Record<string, CrewRole[]>>({});

  // Elevated Zero-cost AI bridge states (top toolbar 1-click access, paste panel toggled cleanly inline)
  const [aiPasteOpen, setAiPasteOpen] = useState<boolean>(false);
  const [copiedAiCtx, setCopiedAiCtx] = useState<boolean>(false);
  const [aiJsonInput, setAiJsonInput] = useState<string>('');
  const [aiParsedResult, setAiParsedResult] = useState<ParsedAiMissionResult | null>(null);
  const [aiSaveRoute, setAiSaveRoute] = useState<boolean>(true);

  const excludeDestIcaos = useMemo(() => {
    const flat = new Set<string>();
    for (const batch of recentBatches) {
      for (const icao of batch) flat.add(icao);
    }
    return Array.from(flat);
  }, [recentBatches]);

  const filterOptions = useMemo(
    () => ({
      standard,
      durationBucket,
      timeMetric,
      regions: selectedRegions,
      source: sourceFilter,
      destinationTier,
      category: biddingCategory,
      multiLegOnly: effectiveOccMode === 'TIMETABLE' ? multiLegOnly : false,
      dutyMode: dutyFilter,
      seedOffset,
      ignoreQualification,
      forceHomeBase,
      excludeDestIcaos,
      focusDestIcao: initialFocusDestIcao,
    }),
    [
      standard,
      durationBucket,
      timeMetric,
      selectedRegions,
      sourceFilter,
      destinationTier,
      biddingCategory,
      multiLegOnly,
      effectiveOccMode,
      dutyFilter,
      seedOffset,
      ignoreQualification,
      forceHomeBase,
      excludeDestIcaos,
    ]
  );

  const {
    ftl,
    pilotLocation,
    effectiveDepartureIcao,
    isOutstationMode,
    proposals,
    livingFleet,
    totalMatchingSlots,
  } = useMemo(() => {
    if (effectiveOccMode === 'TIMETABLE') {
      return generateTimetableBiddingMissions(
        profile,
        routes,
        fleet,
        dispatches,
        logs,
        customAirports,
        filterOptions,
        6
      );
    }
    const dyn = generateOccMissions(
      profile,
      routes,
      fleet,
      dispatches,
      logs,
      customAirports,
      filterOptions,
      4
    );
    return { ...dyn, totalMatchingSlots: dyn.proposals.length };
  }, [
    effectiveOccMode,
    profile,
    routes,
    fleet,
    dispatches,
    logs,
    customAirports,
    filterOptions,
  ]);

  const handleReroll = () => {
    const currentNonReturnIcaos = proposals
      .filter((p) => !p.isOutstationReturn)
      .map((p) => p.destIcao);
    setRecentBatches((prev) => [...prev.slice(-2), currentNonReturnIcaos]);
    setSeedOffset((prev) => prev + 1);
  };

  const selectableFleet = useMemo(() => {
    const basePool = getQualifiedFleetPool(fleet, profile, ignoreQualification);
    const pool = basePool.length > 0 ? basePool : fleet;
    const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
    return [...pool].sort((a, b) => {
      if (livingFleet) {
        const sa = livingFleet.byRegistration[a.registration.toUpperCase()];
        const sb = livingFleet.byRegistration[b.registration.toUpperCase()];
        const rank = (st?: string) =>
          st === 'IDLE_READY' ? 0 : st === 'AI_TURNAROUND' ? 1 : st === 'AI_IN_FLIGHT' ? 2 : 3;
        const ra = rank(sa?.liveState);
        const rb = rank(sb?.liveState);
        if (ra !== rb) return ra - rb;
      }
      const aHome = a.currentLocation.toUpperCase() === homeBase ? 0 : 1;
      const bHome = b.currentLocation.toUpperCase() === homeBase ? 0 : 1;
      if (aHome !== bHome) return aHome - bHome;
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      return a.registration.localeCompare(b.registration);
    });
  }, [fleet, profile, ignoreQualification, livingFleet]);

  const getTailGroupsForProposal = (
    p: OccMissionProposal,
    effectiveReg: string
  ): { readyTails: Aircraft[]; takeoverTails: Aircraft[] } => {
    const dep = p.originIcao.toUpperCase();
    const recType = p.recommendedAircraftType.toUpperCase();
    const effRegUpper = effectiveReg.toUpperCase();

    const rangeMatch = selectableFleet.filter(
      (ac) => getAircraftMaxEteMinutes(ac.type) >= p.eteMinutes
    );
    const cargoFiltered = rangeMatch.filter((ac) =>
      p.isCargo ? isCargoAircraftType(ac.type) : !isCargoAircraftType(ac.type)
    );
    const basePool =
      cargoFiltered.length > 0
        ? cargoFiltered
        : rangeMatch.length > 0
        ? rangeMatch
        : selectableFleet;

    const sortCandidate = (list: Aircraft[]) =>
      [...list].sort((a, b) => {
        const aEff = a.registration.toUpperCase() === effRegUpper ? 0 : 1;
        const bEff = b.registration.toUpperCase() === effRegUpper ? 0 : 1;
        if (aEff !== bEff) return aEff - bEff;
        const sa = livingFleet?.byRegistration[a.registration.toUpperCase()];
        const sb = livingFleet?.byRegistration[b.registration.toUpperCase()];
        const aAtDep = (sa?.currentAirportIcao || a.currentLocation).toUpperCase() === dep ? 0 : 1;
        const bAtDep = (sb?.currentAirportIcao || b.currentLocation).toUpperCase() === dep ? 0 : 1;
        if (aAtDep !== bAtDep) return aAtDep - bAtDep;
        const aType = a.type.toUpperCase() === recType ? 0 : 1;
        const bType = b.type.toUpperCase() === recType ? 0 : 1;
        if (aType !== bType) return aType - bType;
        if (a.type !== b.type) return a.type.localeCompare(b.type);
        return a.registration.localeCompare(b.registration);
      });

    const readyAll: Aircraft[] = [];
    const takeoverAll: Aircraft[] = [];
    for (const ac of basePool) {
      const snap = livingFleet?.byRegistration[ac.registration.toUpperCase()];
      if (!snap || snap.liveState === 'IDLE_READY') {
        readyAll.push(ac);
      } else {
        takeoverAll.push(ac);
      }
    }

    const readyTails = sortCandidate(readyAll).slice(0, 20);
    const takeoverTails = sortCandidate(takeoverAll).slice(0, 10);

    // Always ensure effectiveReg is included so the <select> never loses its selected value
    const hasEffective =
      readyTails.some((a) => a.registration.toUpperCase() === effRegUpper) ||
      takeoverTails.some((a) => a.registration.toUpperCase() === effRegUpper);
    if (!hasEffective) {
      const effAc = fleet.find((a) => a.registration.toUpperCase() === effRegUpper);
      if (effAc) {
        const snap = livingFleet?.byRegistration[effRegUpper];
        if (!snap || snap.liveState === 'IDLE_READY') {
          readyTails.unshift(effAc);
        } else {
          takeoverTails.unshift(effAc);
        }
      }
    }

    return { readyTails, takeoverTails };
  };

  const renderTailOption = (ac: Aircraft) => {
    const snap = livingFleet?.byRegistration[ac.registration.toUpperCase()];
    const liveTag = snap
      ? snap.liveState === 'IDLE_READY'
        ? t.occ.tailStateReady
        : snap.liveState === 'AI_IN_FLIGHT'
        ? t.occ.tailStateAiFlying
        : snap.liveState === 'AI_TURNAROUND'
        ? t.occ.tailStateAiTurn
        : t.occ.tailStateUserActive
      : null;
    const locDisplay = snap?.currentAirportIcao || ac.currentLocation;
    return (
      <option key={ac.registration} value={ac.registration}>
        {ac.registration} · {ac.type} ({liveTag ? `${liveTag} · ` : ''}
        {locDisplay})
      </option>
    );
  };

  const qualificationSummaryTag = useMemo(() => {
    const div = profile.pilotDivision || 'ALL';
    const ratings = profile.typeRatings || [];
    if (div === 'ALL' && ratings.length === 0) return null;
    const parts: string[] = [];
    if (div !== 'ALL') parts.push(div);
    if (ratings.length > 0) parts.push(ratings.slice(0, 3).join('/'));
    return parts.join(' · ');
  }, [profile.pilotDivision, profile.typeRatings]);

  const toggleRegion = (reg: OccRegion) => {
    setSelectedRegions((prev) =>
      prev.includes(reg) ? prev.filter((r) => r !== reg) : [...prev, reg]
    );
  };

  const handleCopyAiContext = async () => {
    const text = buildOccContextForAi(
      profile,
      fleet,
      dispatches,
      ftl,
      filterOptions,
      pilotLocation,
      livingFleet
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAiCtx(true);
      window.setTimeout(() => setCopiedAiCtx(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedAiCtx(true);
      window.setTimeout(() => setCopiedAiCtx(false), 2000);
    }
  };

  const handleParseAiJson = () => {
    const res = parseAiMissionJson(
      aiJsonInput,
      profile,
      routes,
      fleet,
      dispatches,
      logs,
      customAirports
    );
    setAiParsedResult(res);
  };

  const handleDispatchProposal = (
    proposal: OccMissionProposal,
    dutyMode: OccMissionDutyMode,
    aircraftReg: string,
    shouldSaveNewRoute: boolean,
    loadsheetOverride?: OccLoadsheet,
    selectedReturnOption?: OvernightReturnOption
  ) => {
    if (proposal.isMultiLeg && proposal.chainLegs && proposal.chainLegs.length > 0) {
      const scope = cardChainScope[proposal.id] || 'FULL_4';
      const legRoles = cardChainRoles[proposal.id];
      const builtMl = buildDispatchFromMultiLegProposal(proposal, {
        scope,
        legRoles,
        profile,
        fleet,
        customAirports,
      });
      onAcceptMission(builtMl.task);
      onClose();
      return;
    }

    const built = buildDispatchFromOccProposal(proposal, {
      dutyMode,
      aircraftReg,
      fleet,
      airlineIcao: profile.airlineIcao,
      units: simbriefUnits,
      customAirports,
      loadsheet: loadsheetOverride,
      selectedReturnOption,
    });
    onAcceptMission(
      built.task,
      shouldSaveNewRoute ? built.newRoute : undefined,
      shouldSaveNewRoute ? built.destAirportMeta : undefined
    );
    onClose();
  };

  const formatShort24hTime = (iso: string, icao: string) => {
    const utcStr = formatUtcZulu(iso);
    const local = getAirportLocalParts(new Date(iso), icao, customAirports);
    const offset =
      !local.offsetLabel || local.offsetLabel.toUpperCase() === 'UTC'
        ? 'UTC+0'
        : local.offsetLabel;
    return {
      utc: utcStr,
      local: `${local.dateStr} ${local.timeShort} LT`,
      offset,
    };
  };

  const getTierBadgeStyle = (tier: FlightNumberTier) => {
    const meta = getTierEconomicMeta(tier);
    const label = isZh ? meta.shortZh : meta.shortEn;
    const tooltip = isZh ? meta.econZh : meta.econEn;
    switch (tier) {
      case 'TIER1_FLAGSHIP':
        return {
          label,
          tooltip,
          cls: 'bg-[#006564]/35 text-emerald-200 border-[#008987]/60',
        };
      case 'TIER2_EXTRA':
        return {
          label,
          tooltip,
          cls: 'bg-[#38BDF8]/15 text-sky-200 border-[#38BDF8]/40',
        };
      case 'TIER3_REGIONAL':
        return {
          label,
          tooltip,
          cls: 'bg-slate-800 text-slate-300 border-slate-700',
        };
      case 'TIER4_CARGO':
        return {
          label,
          tooltip,
          cls: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        };
    }
  };

  const getSourceBadge = (src: OccMissionProposal['source']) => {
    switch (src) {
      case 'OUTSTATION_RETURN':
        return {
          label: t.occ.sourceBadgeOutstationReturn,
          cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/45',
        };
      case 'FIFTH_FREEDOM':
        return {
          label: t.occ.sourceBadgeFifthFreedom,
          cls: 'bg-cyan-500/15 text-cyan-200 border-cyan-500/40',
        };
      case 'STRANDED':
        return {
          label: t.occ.sourceBadgeStranded,
          cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
        };
      case 'TYPE_A':
        return {
          label: t.occ.sourceBadgeTypeA,
          cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        };
      case 'TYPE_B':
        return {
          label: t.occ.sourceBadgeTypeB,
          cls: 'bg-purple-500/15 text-purple-300 border-purple-500/35',
        };
      default:
        return {
          label: t.occ.sourceBadgeCatalog,
          cls: 'bg-[#006564]/30 text-emerald-300 border-[#006564]/60',
        };
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm">
      <div className="w-full max-w-5xl h-[92dvh] sm:h-auto sm:max-h-[90dvh] rounded-t-2xl sm:rounded-2xl bg-[#0F172A] border border-slate-700/90 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-gradient-to-r from-[#006564]/45 via-[#111827] to-[#111827] border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-[#006564]/40 border border-[#38BDF8]/35 text-[#38BDF8] shrink-0">
              <Briefcase className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                {t.occ.modalTitle}
              </h2>
              {livingEnabled && (
                <div className="inline-flex items-center rounded-lg bg-[#0B0F19] border border-slate-700/80 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setOccMode('TIMETABLE');
                      setSeedOffset(0);
                    }}
                    className={`px-2.5 py-0.5 rounded-md font-semibold transition whitespace-nowrap ${
                      effectiveOccMode === 'TIMETABLE'
                        ? 'bg-[#006564] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.occ.modeTimetable}
                    {effectiveOccMode === 'TIMETABLE' && totalMatchingSlots > 0 && (
                      <span className="ml-1 font-mono text-[10px] opacity-80">
                        ({totalMatchingSlots})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOccMode('DYNAMIC');
                      setSeedOffset(0);
                    }}
                    className={`px-2.5 py-0.5 rounded-md font-semibold transition whitespace-nowrap ${
                      effectiveOccMode === 'DYNAMIC'
                        ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.occ.modeDynamic}
                  </button>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {/* 1. Compact Active Duty / FTL Status Strip */}
          <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3 sm:p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs">
                {ftl.inDuty && ftl.activeDuty ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg font-mono font-bold border ${
                        ftl.activeDuty.status === 'TURNAROUND'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                          : ftl.activeDuty.crewRole === 'DEADHEAD'
                          ? 'bg-violet-500/15 text-violet-300 border-violet-500/40'
                          : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      }`}
                    >
                      <Radio className="w-3.5 h-3.5 animate-pulse" />
                      {ftl.activeDuty.status === 'TURNAROUND' ? (
                        <span>
                          {t.occ.inDutyTurnaround}: @{ftl.activeDuty.parkedIcao || ftl.activeDuty.depIcao} ·{' '}
                          {ftl.activeDuty.flightNo}
                        </span>
                      ) : (
                        <span>
                          {t.occ.inDutyAirborne}: {ftl.activeDuty.flightNo}
                          {ftl.activeDuty.crewRole === 'DEADHEAD' ? ' (DH)' : ''}{' '}
                          {ftl.activeDuty.depIcao}→{ftl.activeDuty.arrIcao}
                          {ftl.activeDuty.progressPct !== undefined
                            ? ` · ${ftl.activeDuty.progressPct}%`
                            : ''}
                          {ftl.activeDuty.etaUtc
                            ? ` · ${t.occ.inDutyEtaSuffix} ${formatUtcHhMmZ(ftl.activeDuty.etaUtc)}`
                            : ''}
                        </span>
                      )}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck
                        className={`w-4 h-4 ${
                          ftl.isRestedForLongHaul ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      />
                      <span className="text-slate-400">{t.occ.restElapsedLabel}:</span>
                      <span
                        className={`font-mono font-bold ${
                          ftl.isRestedForLongHaul ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {ftl.restMinutes !== null
                          ? formatDurationMinutes(ftl.restMinutes)
                          : t.occ.fullRest}
                      </span>
                      {ftl.clockBeforeLatestLog && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] text-amber-300 whitespace-nowrap">
                          {isZh ? '时钟早于最新日志' : 'Clock < Latest Log'}
                        </span>
                      )}
                    </div>

                    {ftl.lastPicLog && (
                      <div className="text-[11px] text-slate-400 font-mono">
                        {t.occ.lastPicLabel}:{' '}
                        <span className="text-slate-200">
                          {ftl.lastPicLog.flightNo} ({ftl.lastPicLog.depIcao}→{ftl.lastPicLog.arrIcao})
                        </span>
                      </div>
                    )}
                  </>
                )}

                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <span className="text-slate-400">
                    {t.occ.rolling7d}{' '}
                    <strong className="text-slate-200">
                      {formatDurationMinutes(ftl.rolling7dMinutes)}
                    </strong>
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-400">
                    {t.occ.rolling28d}{' '}
                    <strong className="text-[#38BDF8]">
                      {formatDurationMinutes(ftl.rolling28dMinutes)}
                    </strong>
                    <span className="text-slate-500"> / 100h ({ftl.monthlyQuotaPct}%)</span>
                  </span>
                </div>
              </div>

              {/* FTL Standard Toggle */}
              <div className="inline-flex rounded-lg bg-[#111827] border border-slate-700/80 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setStandard('STRICT')}
                  className={`px-2.5 py-1 rounded-md font-medium transition ${
                    standard === 'STRICT'
                      ? 'bg-[#006564] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.occ.ftlStrict}
                </button>
                <button
                  type="button"
                  onClick={() => setStandard('FLEXIBLE')}
                  className={`px-2.5 py-1 rounded-md font-medium transition ${
                    standard === 'FLEXIBLE'
                      ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.occ.ftlFlexible}
                </button>
              </div>
            </div>

            {ftl.inDuty && ftl.activeDuty && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                <span>• {t.occ.inDutyShiftedHint}</span>
                {ftl.activeDuty.isDeadheadOutbound && (
                  <span className="text-violet-300">• {t.occ.inDutyDhHint}</span>
                )}
              </div>
            )}

            {/* 28d Rolling Progress Bar */}
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  ftl.monthlyQuotaPct >= 85
                    ? 'bg-rose-400'
                    : ftl.monthlyQuotaPct >= 65
                    ? 'bg-amber-400'
                    : 'bg-[#38BDF8]'
                }`}
                style={{ width: `${Math.max(2, ftl.monthlyQuotaPct)}%` }}
              />
            </div>

            {/* Stranded Aircraft Notice */}
            {ftl.strandedAircraft.length > 0 && (
              <div className="flex items-center gap-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {t.occ.strandedAlertPrefix}:{' '}
                  <strong className="font-mono">
                    {ftl.strandedAircraft
                      .map((a) => `${a.registration}(${a.type})@${a.currentLocation}`)
                      .join(', ')}
                  </strong>{' '}
                  {t.occ.strandedAlertSuffix}
                </span>
              </div>
            )}
            {/* Outstation Pilot Location Banner & 1-Click Origin Mode Switch */}
            {pilotLocation.isAtOutstation && (
              <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-cyan-200 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                  <span className="leading-snug">
                    {pilotLocation.status === 'IN_FLIGHT_TO_OUTSTATION'
                      ? isZh
                        ? `执飞中 · 预计 ${
                            pilotLocation.availableAfterUtc
                              ? formatUtcHhMmZ(pilotLocation.availableAfterUtc)
                              : '--:--Z'
                          } 抵 ${pilotLocation.currentOrProjectedIcao} → 预排 ${
                            isOutstationMode
                              ? `${pilotLocation.currentOrProjectedIcao} 返港 / 第五航权`
                              : `基地 ${pilotLocation.homeBaseIcao}`
                          }`
                        : `Enroute · ETA ${
                            pilotLocation.availableAfterUtc
                              ? formatUtcHhMmZ(pilotLocation.availableAfterUtc)
                              : '--:--Z'
                          } @ ${pilotLocation.currentOrProjectedIcao} → Planning from ${effectiveDepartureIcao}`
                      : isZh
                      ? `当前位于外站 ${pilotLocation.currentOrProjectedIcao} → ${
                          isOutstationMode
                            ? '优先安排返港主线 / 第五航权延伸'
                            : `已切换为基地 ${pilotLocation.homeBaseIcao} 排班`
                        }`
                      : `Currently at Outstation ${pilotLocation.currentOrProjectedIcao} → ${
                          isOutstationMode
                            ? 'Return Home & 5th-Freedom Extensions'
                            : `Switched to Base ${pilotLocation.homeBaseIcao}`
                        }`}
                  </span>
                </div>

                <div className="inline-flex items-center rounded-lg bg-[#111827] border border-slate-700/80 p-0.5 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setForceHomeBase(false);
                      setRecentBatches([]);
                    }}
                    className={`px-2 py-0.5 rounded-md font-medium transition whitespace-nowrap ${
                      !forceHomeBase
                        ? 'bg-[#006564] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isZh
                      ? `从外站 ${pilotLocation.currentOrProjectedIcao} 出发`
                      : `From ${pilotLocation.currentOrProjectedIcao}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForceHomeBase(true);
                      setRecentBatches([]);
                    }}
                    className={`px-2 py-0.5 rounded-md font-medium transition whitespace-nowrap ${
                      forceHomeBase
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isZh
                      ? `忽略位置 · 基地 ${pilotLocation.homeBaseIcao}`
                      : `Force Base ${pilotLocation.homeBaseIcao}`}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 2. Top Elevated Action Toolbar (Reroll + AI Bridge 1-click access + Qualification Toggle) */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#111827] border border-slate-800 rounded-xl px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleReroll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#006564]/40 hover:bg-[#006564]/65 border border-[#38BDF8]/40 text-xs font-semibold text-white transition"
              >
                <Dices className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{t.occ.rerollBtn}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyAiContext}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-[#38BDF8] transition"
              >
                {copiedAiCtx ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedAiCtx ? t.occ.copiedContext : t.occ.copyContextBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => setAiPasteOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition ${
                  aiPasteOpen
                    ? 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/50'
                    : 'bg-[#0B0F19] hover:bg-slate-800 text-slate-200 border-slate-700'
                }`}
              >
                <Bot className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{t.occ.pasteAiBtnShort}</span>
              </button>
            </div>

            {/* 1-Click Pilot Qualification Override Toggle */}
            <div className="inline-flex items-center rounded-lg bg-[#0B0F19] border border-slate-700/80 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setIgnoreQualification(false)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition ${
                  !ignoreQualification
                    ? 'bg-[#006564] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Award className="w-3 h-3" />
                <span>{t.occ.qualStrictMode}</span>
                {qualificationSummaryTag && (
                  <span className="font-mono text-[10px] opacity-80">
                    ({qualificationSummaryTag})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setIgnoreQualification(true)}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  ignoreQualification
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.occ.qualUnlockAll}
              </button>
            </div>
          </div>

          {/* Inline AI JSON Paste Drawer (Opens right beneath top toolbar on click) */}
          {aiPasteOpen && (
            <div className="rounded-xl bg-[#0B0F19] border border-[#38BDF8]/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#38BDF8] flex items-center gap-1.5">
                  <Bot className="w-4 h-4" />
                  <span>{t.occ.pasteAiLabel}</span>
                </label>
                <button
                  type="button"
                  onClick={() => setAiPasteOpen(false)}
                  className="text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-[10px] font-mono text-slate-500 break-all">
                {t.occ.pasteAiHint}
              </div>
              <textarea
                rows={3}
                value={aiJsonInput}
                onChange={(e) => {
                  setAiJsonInput(e.target.value);
                  if (aiParsedResult) setAiParsedResult(null);
                }}
                placeholder='{"destIcao":"PHNL","city":"檀香山","outboundFlightNo":"CX809","inboundFlightNo":"CX808","aircraftReg":"B-LXS","dutyMode":"PIC_PIC"}'
                className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleParseAiJson}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-white transition"
                >
                  {t.occ.parseAiBtn}
                </button>
              </div>

              {aiParsedResult?.error && (
                <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-xs text-rose-300">
                  {aiParsedResult.error}
                </div>
              )}

              {aiParsedResult?.proposal && (
                <div className="rounded-xl bg-[#111827] border border-slate-700 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-white font-bold">
                      {aiParsedResult.proposal.originIcao} ↔ {aiParsedResult.proposal.destIcao} (
                      {aiParsedResult.proposal.cityZh})
                    </span>
                    <span className="text-[#38BDF8]">
                      {aiParsedResult.proposal.outboundFlightNo} /{' '}
                      {aiParsedResult.proposal.inboundFlightNo} ·{' '}
                      {aiParsedResult.proposal.recommendedAircraftReg} (
                      {aiParsedResult.proposal.recommendedAircraftType})
                    </span>
                  </div>

                  {aiParsedResult.warnings.length > 0 && (
                    <div className="space-y-1">
                      {aiParsedResult.warnings.map((w) => {
                        const isInfo = w.severity === 'same_route_info';
                        return (
                          <div
                            key={`${w.flightNo}-${w.kind}-${w.severity}`}
                            className={`rounded-lg px-2.5 py-2 flex items-start gap-1.5 text-[11px] border ${
                              isInfo
                                ? 'bg-[#38BDF8]/10 border-[#38BDF8]/30 text-sky-200'
                                : 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                            }`}
                          >
                            {isInfo ? (
                              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#38BDF8]" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                            )}
                            <span>
                              {w.kind === 'real_world' && w.realWorld
                                ? isInfo
                                  ? isZh
                                    ? `${w.flightNo} ${t.routes.sameRouteInfoLabel}（${w.realWorld.airlineZh}${w.realWorld.routeZh}）`
                                    : `${w.flightNo} ${t.routes.sameRouteInfoLabel} (${w.realWorld.airlineEn} ${w.realWorld.routeEn})`
                                  : isZh
                                  ? `${w.flightNo} 与现实${w.realWorld.airlineZh}${w.realWorld.routeZh}正班冲突${
                                      w.suggestedAlt ? `，建议改用 ${w.suggestedAlt}` : ''
                                    }`
                                  : `${w.flightNo} conflicts with real-world ${w.realWorld.airlineEn} ${w.realWorld.routeEn}${
                                      w.suggestedAlt ? `; consider ${w.suggestedAlt}` : ''
                                    }`
                                : isZh
                                ? `${w.flightNo} 与本地航线库已有航线（${w.duplicateRoute?.destIcao}）重号`
                                : `${w.flightNo} duplicates local route (${w.duplicateRoute?.destIcao})`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {aiParsedResult.proposal.isNewRoute && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={aiSaveRoute}
                          onChange={(e) => setAiSaveRoute(e.target.checked)}
                          className="rounded border-slate-600 bg-[#0B0F19]"
                        />
                        <span>{t.occ.saveToCatalogLabel}</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!aiParsedResult.proposal) return;
                        handleDispatchProposal(
                          aiParsedResult.proposal,
                          aiParsedResult.proposal.dutyMode,
                          aiParsedResult.proposal.recommendedAircraftReg,
                          aiParsedResult.proposal.isNewRoute && aiSaveRoute
                        );
                      }}
                      className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{t.occ.confirmAiImportBtn}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. Filters Section */}
          <div className="rounded-xl bg-[#111827] border border-slate-800 p-3 sm:p-3.5 space-y-2.5">
            {/* Row A: 6 Exact Duration Buckets + Flight/Block Metric Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">{t.occ.durationLabel}:</span>
                {OCC_DURATION_BUCKETS.map((b) => {
                  const active = durationBucket === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setDurationBucket(b.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-medium transition ${
                        active
                          ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/50'
                          : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                      }`}
                    >
                      {isZh ? b.labelZh : b.labelEn}
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex rounded-lg bg-[#0B0F19] border border-slate-800 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTimeMetric('FLIGHT')}
                  className={`px-2 py-1 rounded-md transition ${
                    timeMetric === 'FLIGHT'
                      ? 'bg-slate-700 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.occ.metricFlight}
                </button>
                <button
                  type="button"
                  onClick={() => setTimeMetric('BLOCK')}
                  className={`px-2 py-1 rounded-md transition ${
                    timeMetric === 'BLOCK'
                      ? 'bg-slate-700 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.occ.metricBlock}
                </button>
              </div>
            </div>

            {/* Row B: Multi-select Regions */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400 mr-1">{t.occ.regionLabel}:</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedRegions([]);
                  setRecentBatches([]);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                  selectedRegions.length === 0
                    ? 'bg-[#006564] text-white border border-[#38BDF8]/30'
                    : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {t.occ.allRegions}
              </button>
              {OCC_REGIONS.map((reg) => {
                const active = selectedRegions.includes(reg);
                return (
                  <button
                    key={reg}
                    type="button"
                    onClick={() => {
                      toggleRegion(reg);
                      setRecentBatches([]);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                      active
                        ? 'bg-[#006564]/70 text-emerald-200 border border-emerald-400/50'
                        : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                    }`}
                  >
                    {isZh ? reg : REGION_EN_LABELS[reg]}
                  </button>
                );
              })}
            </div>

            {/* Row B2: Destination Tier (Dynamic mode) OR PAX/Cargo Category (Timetable mode) */}
            {effectiveOccMode === 'DYNAMIC' ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">{t.occ.destTierLabel}:</span>
                {OCC_DESTINATION_TIERS.map((tierOpt) => {
                  const active = destinationTier === tierOpt.id;
                  return (
                    <button
                      key={tierOpt.id}
                      type="button"
                      onClick={() => {
                        setDestinationTier(tierOpt.id);
                        setRecentBatches([]);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] transition whitespace-nowrap ${
                        active
                          ? tierOpt.id === 'HIDDEN_GEM'
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/50'
                            : 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/50'
                          : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                      }`}
                    >
                      {isZh ? tierOpt.labelZh : tierOpt.labelEn}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center rounded-lg bg-[#0B0F19] border border-slate-800 p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'ALL', label: t.fleet.categoryAll },
                        { id: 'PAX', label: t.fleet.categoryPax },
                        { id: 'CARGO', label: t.fleet.categoryCargo },
                      ] as { id: OccBiddingCategoryFilter; label: string }[]
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setBiddingCategory(cat.id);
                          setSeedOffset(0);
                        }}
                        className={`px-2.5 py-0.5 rounded-md font-medium transition whitespace-nowrap ${
                          biddingCategory === cat.id
                            ? cat.id === 'CARGO'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-[#38BDF8]/20 text-[#38BDF8]'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMultiLegOnly((v) => !v);
                      setSeedOffset(0);
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition whitespace-nowrap ${
                      multiLegOnly
                        ? 'bg-violet-500/20 text-violet-200 border-violet-400/50'
                        : 'bg-[#0B0F19] text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {isZh ? '联程 / 第五航权' : 'Multi-Leg / 5th'}
                  </button>
                </div>

                {!multiLegOnly && (
                  <select
                    value={dutyFilter}
                    onChange={(e) => setDutyFilter(e.target.value as DutyModeFilter)}
                    className="h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-slate-200 font-sans"
                  >
                    <option value="SMART">{t.occ.dutySmart}</option>
                    <option value="PIC_PIC">{t.occ.dutyPicPic}</option>
                    <option value="DH_PIC">{t.occ.dutyDhPic}</option>
                    <option value="PIC_DH">{t.occ.dutyPicDh}</option>
                    <option value="ONE_WAY_PIC">{t.occ.dutyOneWay}</option>
                  </select>
                )}
              </div>
            )}

            {/* Row C: Source + Duty Mode (Dynamic Mode Only) */}
            {effectiveOccMode === 'DYNAMIC' && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800/80">
                <select
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value as RouteSourceFilter)}
                  className="h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-slate-200 font-sans"
                >
                  <option value="ALL">{t.occ.sourceAll}</option>
                  <option value="CATALOG">{t.occ.sourceCatalog}</option>
                  <option value="TYPE_A">{t.occ.sourceTypeA}</option>
                  <option value="TYPE_B">{t.occ.sourceTypeB}</option>
                </select>

                <select
                  value={dutyFilter}
                  onChange={(e) => setDutyFilter(e.target.value as DutyModeFilter)}
                  className="h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-slate-200 font-sans"
                >
                  <option value="SMART">{t.occ.dutySmart}</option>
                  <option value="PIC_PIC">{t.occ.dutyPicPic}</option>
                  <option value="DH_PIC">{t.occ.dutyDhPic}</option>
                  <option value="PIC_DH">{t.occ.dutyPicDh}</option>
                  <option value="ONE_WAY_PIC">{t.occ.dutyOneWay}</option>
                </select>
              </div>
            )}
          </div>

          {/* 4. Mission Proposal Cards (Default Compact + Progressive Disclosure Details) */}
          {proposals.length === 0 ? (
            <div className="rounded-xl bg-[#111827] border border-dashed border-slate-700 p-8 text-center text-xs text-slate-400">
              {effectiveOccMode === 'TIMETABLE' ? t.occ.timetableEmpty : t.occ.noProposals}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {proposals.map((p, idx) => {
                const isExpanded = Boolean(expandedCards[p.id]);
                const effectiveDuty: OccMissionDutyMode = cardDutyOverrides[p.id] || p.dutyMode;
                const effectiveReg: string = cardRegOverrides[p.id] || p.recommendedAircraftReg;
                const shouldSaveRoute = cardSaveRoute[p.id] ?? true;
                const includePrevRoute = cardIncludePrevRoute[p.id] ?? false;

                const selectedAc = fleet.find(
                  (a) => a.registration.toUpperCase() === effectiveReg.toUpperCase()
                );
                const effectiveType = selectedAc?.type || p.recommendedAircraftType;
                const effectiveLoadsheet =
                  effectiveType !== p.recommendedAircraftType
                    ? computeLoadsheetForMission(
                        effectiveType,
                        p.eteMinutes,
                        p.demandTag,
                        `${p.destIcao}-${p.outboundFlightNo}-${effectiveType}`
                      )
                    : p.loadsheet;

                const returnOptions = p.overnightReturnOptions || [];
                const defaultReturnIdx = returnOptions.findIndex(
                  (opt) =>
                    (p.scheduledInboundSlotId && opt.slotId === p.scheduledInboundSlotId) ||
                    opt.inboundEtdUtc === p.inboundEtdUtc
                );
                const selectedReturnIdx =
                  cardReturnOverrides[p.id] !== undefined
                    ? cardReturnOverrides[p.id]
                    : defaultReturnIdx >= 0
                    ? defaultReturnIdx
                    : -1;
                const activeReturnOption: OvernightReturnOption | undefined =
                  selectedReturnIdx >= 0 ? returnOptions[selectedReturnIdx] : undefined;
                const effectiveTurnaroundMinutes =
                  activeReturnOption?.turnaroundMinutes ?? p.turnaroundMinutes;
                const effectiveInboundEtdUtc =
                  activeReturnOption?.inboundEtdUtc ?? p.inboundEtdUtc;
                const effectiveInboundEtaUtc =
                  activeReturnOption?.inboundEtaUtc ?? p.inboundEtaUtc;

                const srcBadge = getSourceBadge(p.source);
                const tierBadge = getTierBadgeStyle(p.flightTier);
                const outEtdFmt = formatShort24hTime(p.outboundEtdUtc, p.originIcao);
                const outEtaFmt = formatShort24hTime(p.outboundEtaUtc, p.destIcao);
                const inEtdFmt = formatShort24hTime(effectiveInboundEtdUtc, p.destIcao);
                const inEtaFmt = formatShort24hTime(effectiveInboundEtaUtc, p.originIcao);
                const repFmt = formatUtcZulu(p.reportUtc);
                const isRoundTrip = effectiveDuty !== 'ONE_WAY_PIC';

                const liveSnap = livingFleet?.byRegistration[effectiveReg.toUpperCase()];
                const handoverNote = buildTailHandoverSummary(
                  liveSnap,
                  p.originIcao,
                  profile.homeBase || 'VHHH'
                );

                // Pick ONE concise primary pill (Timetable readiness badge in TIMETABLE mode, else mission source/tier)
                const primaryPill = p.readinessKind
                  ? {
                      label: isZh
                        ? p.readinessLabelZh || tierBadge.label
                        : p.readinessLabelEn || tierBadge.label,
                      cls:
                        p.readinessKind === 'READY_NOW'
                          ? 'bg-emerald-500/18 text-emerald-200 border-emerald-500/45'
                          : p.readinessKind === 'AI_INBOUND_HANDOVER'
                          ? 'bg-sky-500/18 text-sky-200 border-sky-400/45'
                          : 'bg-violet-500/18 text-violet-200 border-violet-400/45',
                      title: tierBadge.tooltip,
                    }
                  : p.source === 'OUTSTATION_RETURN' ||
                    p.source === 'FIFTH_FREEDOM' ||
                    p.source === 'STRANDED'
                  ? { label: srcBadge.label, cls: srcBadge.cls, title: tierBadge.tooltip }
                  : { label: tierBadge.label, cls: tierBadge.cls, title: tierBadge.tooltip };

                const simbriefDestIcao =
                  p.isMultiLeg && p.chainLegs?.[0] ? p.chainLegs[0].destIcao : p.destIcao;
                const simbriefRes = buildSimbriefDispatchUrl({
                  airlineIcao: profile.airlineIcao || 'CPA',
                  flightNo: p.outboundFlightNo,
                  origIcao: p.originIcao,
                  destIcao: simbriefDestIcao,
                  aircraftType: effectiveType,
                  aircraftReg: effectiveReg,
                  aircraftAirframeId: selectedAc?.simbriefAirframeId,
                  airframesByType: profile.simbriefAirframesByType,
                  units: simbriefUnits,
                  pax: effectiveLoadsheet.paxCount,
                  cargoKg: effectiveLoadsheet.cargoKg,
                  costIndex: effectiveLoadsheet.costIndex,
                  extraFuelMin: effectiveLoadsheet.extraFuelMin,
                  extraFuelLabel: effectiveLoadsheet.extraFuelSimbriefLabel,
                  etdUtc: p.outboundEtdUtc,
                  routeString:
                    includePrevRoute && p.previousLoggedRoute
                      ? p.previousLoggedRoute.routeString
                      : undefined,
                });

                const mlScope = cardChainScope[p.id] || 'FULL_4';
                const mlVisibleLegs =
                  p.isMultiLeg && p.chainLegs
                    ? mlScope === 'OUTBOUND_2'
                      ? p.chainLegs.slice(0, 2)
                      : p.chainLegs
                    : [];
                const mlRoles = cardChainRoles[p.id] || ['PIC', 'PIC', 'PIC', 'PIC'];

                return (
                  <div
                    key={p.id}
                    className="rounded-2xl bg-[#111827] border border-slate-800 hover:border-[#38BDF8]/45 transition p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-2">
                      {/* Zero-Overlap 2-Line Route Header */}
                      <div className="space-y-1.5">
                        {/* Line 1: [A] + ICAO ↔ ICAO (or Multi-Leg Chain) + shrink-0 mono Flight Numbers */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="w-5 h-5 rounded-md bg-[#38BDF8]/20 text-[#38BDF8] font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                              {CARD_LETTERS[idx] || idx + 1}
                            </span>
                            {p.isMultiLeg && p.viaIcao ? (
                              <div className="flex items-center gap-1 font-mono text-xs sm:text-sm font-bold text-white whitespace-nowrap truncate">
                                <span>{p.originIcao}</span>
                                <span className="text-slate-500">→</span>
                                <span className="text-violet-300">{p.viaIcao}</span>
                                <span className="text-slate-500">→</span>
                                <span className="text-[#38BDF8]">{p.destIcao}</span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 font-mono text-sm sm:text-base font-bold text-white whitespace-nowrap">
                                <span>{p.originIcao}</span>
                                <span className="text-slate-500">{isRoundTrip ? '↔' : '→'}</span>
                                <span className="text-[#38BDF8]">{p.destIcao}</span>
                              </div>
                            )}
                          </div>

                          <span className="font-mono text-xs font-bold text-[#38BDF8] whitespace-nowrap shrink-0">
                            {p.isMultiLeg && p.chainLegs ? (
                              <>
                                {p.outboundFlightNo}
                                <span className="text-violet-300 ml-1">
                                  · {mlVisibleLegs.length}
                                  {isZh ? '段' : 'L'}
                                </span>
                              </>
                            ) : (
                              <>
                                {p.outboundFlightNo}
                                {isRoundTrip && (
                                  <span className="text-slate-400">
                                    /{p.inboundFlightNo.replace(/^[A-Z]+/, '')}
                                  </span>
                                )}
                              </>
                            )}
                          </span>
                        </div>

                        {/* Line 2: City + Distance/Time + Single Refined Badge (flex-wrap, never overlaps) */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span className="font-medium text-slate-200 whitespace-nowrap">
                            {p.isMultiLeg && p.viaCity
                              ? `${p.viaCity} · ${isZh ? p.cityZh : p.cityEn}`
                              : isZh
                              ? p.cityZh
                              : p.cityEn}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
                            ~{p.distanceNm.toLocaleString()} NM ·{' '}
                            <strong className="text-slate-200">
                              {formatDurationMinutes(
                                timeMetric === 'BLOCK' ? p.blockMinutes : p.eteMinutes
                              )}
                            </strong>
                          </span>
                          {p.isMultiLeg ? (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border bg-violet-500/18 text-violet-200 border-violet-400/45 whitespace-nowrap">
                              {isZh
                                ? `${mlVisibleLegs.length}段 / 第五航权`
                                : `${mlVisibleLegs.length}-Leg · 5th`}
                            </span>
                          ) : (
                            <span
                              title={primaryPill.title}
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded border whitespace-nowrap ${primaryPill.cls}`}
                            >
                              {primaryPill.label}
                            </span>
                          )}
                          {(p.corridorLabelZh || p.corridorLabelEn) && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border bg-sky-500/15 text-sky-300 border-sky-500/35 whitespace-nowrap">
                              {isZh ? p.corridorLabelZh : p.corridorLabelEn}
                            </span>
                          )}
                          {p.destinationTier === 'HIDDEN_GEM' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded border bg-emerald-500/12 text-emerald-300 border-emerald-500/30 whitespace-nowrap">
                              {isZh
                                ? getDestinationTierMeta(p.destinationTier).labelZh
                                : getDestinationTierMeta(p.destinationTier).labelEn}
                            </span>
                          )}
                          {p.ftlRecommendedDhReason && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border bg-sky-500/15 text-sky-300 border-sky-500/35 whitespace-nowrap">
                              {isZh ? '推荐 DH→PIC' : 'Rec. DH→PIC'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Compact Key Summary Row (Tail + ETD + Wrap-Safe Loadsheet) */}
                      <div className="rounded-xl bg-[#0B0F19] border border-slate-800/90 px-3 py-2 space-y-1.5 text-[11px] font-mono">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1.5 text-slate-200 whitespace-nowrap">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                handoverNote?.isTakeover ? 'bg-amber-400' : 'bg-emerald-400'
                              }`}
                            />
                            <strong className="text-white">{effectiveType}</strong>
                            <span className="text-slate-500">·</span>
                            <span className="text-[#38BDF8]">{effectiveReg}</span>
                          </span>
                          <span className="text-slate-300 whitespace-nowrap">
                            ETD <strong className="text-white">{outEtdFmt.utc}</strong>
                            {p.prevLegSummary && (
                              <span className="text-sky-300/90 ml-1.5">
                                · {t.occ.handoverFromPrefix} {p.prevLegSummary}
                              </span>
                            )}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-emerald-200/95 leading-snug pt-1 border-t border-slate-800/70">
                          <Package className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span>
                            {formatLoadsheetSummary(effectiveLoadsheet, simbriefUnits, isZh)}
                          </span>
                        </div>
                      </div>

                      {/* Progressive Disclosure Details (Collapsed by Default) */}
                      {isExpanded && p.isMultiLeg && p.chainLegs && (
                        <div className="space-y-2.5 pt-1">
                          {/* Scope Selector: Full 4 Legs vs Outbound 2 Legs */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-400">
                              {isZh ? '执勤范围' : 'Duty Scope'}
                            </span>
                            <div className="inline-flex rounded-lg bg-[#0B0F19] border border-slate-800 p-0.5 text-[11px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setCardChainScope((prev) => ({ ...prev, [p.id]: 'FULL_4' }))
                                }
                                className={`px-2.5 py-0.5 rounded-md font-medium transition whitespace-nowrap ${
                                  mlScope === 'FULL_4'
                                    ? 'bg-violet-500/25 text-violet-200'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {isZh ? '全程 4 段' : 'Full 4 Legs'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCardChainScope((prev) => ({ ...prev, [p.id]: 'OUTBOUND_2' }))
                                }
                                className={`px-2.5 py-0.5 rounded-md font-medium transition whitespace-nowrap ${
                                  mlScope === 'OUTBOUND_2'
                                    ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                                    : 'text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {isZh ? '去程 2 段' : 'Outbound 2 Legs'}
                              </button>
                            </div>
                          </div>

                          {/* Per-Leg Schedule, Tail Swap & PIC/DH Toggle */}
                          <div className="rounded-xl bg-[#0B0F19]/90 border border-slate-800 divide-y divide-slate-800/80 text-[11px]">
                            {mlVisibleLegs.map((leg, lIdx) => {
                              const etdF = formatShort24hTime(leg.scheduledEtdUtc, leg.originIcao);
                              const etaF = formatShort24hTime(leg.scheduledEtaUtc, leg.destIcao);
                              const role = mlRoles[lIdx] || 'PIC';
                              const hasNext = lIdx < mlVisibleLegs.length - 1;
                              return (
                                <div key={leg.scheduledSlotId || lIdx} className="p-2.5 space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono">
                                    <div className="flex items-center gap-1.5">
                                      <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                                        #{lIdx + 1}
                                      </span>
                                      <strong className="text-[#38BDF8]">{leg.flightNumber}</strong>
                                      <span className="text-white">
                                        {leg.originIcao}→{leg.destIcao}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-slate-400">
                                        {leg.aircraftType} ·{' '}
                                        <span className="text-slate-200">{leg.aircraftReg}</span>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCardChainRoles((prev) => {
                                            const base = [...(prev[p.id] || ['PIC', 'PIC', 'PIC', 'PIC'])];
                                            base[lIdx] = base[lIdx] === 'DEADHEAD' ? 'PIC' : 'DEADHEAD';
                                            return { ...prev, [p.id]: base };
                                          })
                                        }
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold transition whitespace-nowrap ${
                                          role === 'DEADHEAD'
                                            ? 'bg-purple-500/20 text-purple-300 border-purple-400/45'
                                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                        }`}
                                      >
                                        {role === 'DEADHEAD' ? 'DH' : 'PIC'}
                                      </button>
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-slate-400">
                                    <span>
                                      {etdF.utc} → {etaF.utc} ({formatDurationMinutes(leg.durationMin)})
                                    </span>
                                    {hasNext && leg.turnaroundMinAfter && (
                                      <span
                                        className={
                                          leg.isOvernightSwap
                                            ? 'text-amber-300'
                                            : 'text-sky-300/90'
                                        }
                                      >
                                        {leg.isOvernightSwap
                                          ? isZh
                                            ? `终点换机 · 过站 ${formatDurationMinutes(leg.turnaroundMinAfter)}`
                                            : `Tail Swap · ${formatDurationMinutes(leg.turnaroundMinAfter)}`
                                          : isZh
                                          ? `同机快停 ${formatDurationMinutes(leg.turnaroundMinAfter)}`
                                          : `Quick Stop ${formatDurationMinutes(leg.turnaroundMinAfter)}`}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {isExpanded && !p.isMultiLeg && (
                        <div className="space-y-2.5 pt-1">
                          {/* Full 24h Schedule Strip */}
                          <div className="rounded-lg bg-[#0B0F19]/80 border border-slate-800/80 px-3 py-2 space-y-1 text-[11px] font-mono">
                            <div className="flex items-center justify-between text-slate-400">
                              <span>
                                {t.occ.reportLabel}:{' '}
                                <strong className="text-slate-200">{repFmt}</strong>
                              </span>
                              <span>
                                {t.occ.fdpLabel}:{' '}
                                <strong className="text-slate-200">
                                  {formatDurationMinutes(p.fdpMinutes)}
                                </strong>
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-1 text-slate-300">
                              <span>
                                <span className="text-slate-500 mr-1">{t.occ.outboundLabel}</span>
                                {outEtdFmt.utc} → {outEtaFmt.utc}
                              </span>
                              <span className="text-slate-400 whitespace-nowrap">
                                ({outEtaFmt.local} · {outEtaFmt.offset})
                              </span>
                            </div>
                            {isRoundTrip && (
                              <>
                                <div className="flex items-center justify-between text-amber-300/90">
                                  <span>
                                    {t.occ.turnaroundLabel} @ {p.destIcao}:{' '}
                                    <strong>
                                      {formatDurationMinutes(effectiveTurnaroundMinutes)}
                                    </strong>
                                  </span>
                                  {activeReturnOption?.recommendedAircraftReg &&
                                    activeReturnOption.swappedTail && (
                                      <span className="text-[10px] text-sky-300 whitespace-nowrap">
                                        {isZh ? '换机' : 'Swap'}{' '}
                                        {activeReturnOption.recommendedAircraftReg}
                                      </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-1 text-slate-300">
                                  <span>
                                    <span className="text-slate-500 mr-1">
                                      {t.occ.inboundLabel}
                                    </span>
                                    {inEtdFmt.utc} → {inEtaFmt.utc}
                                  </span>
                                  <span className="text-slate-400 whitespace-nowrap">
                                    ({inEtdFmt.local} · {inEtdFmt.offset})
                                  </span>
                                </div>
                                {returnOptions.length > 1 && (
                                  <div className="pt-1.5 mt-1 border-t border-slate-800/80 space-y-1 font-sans">
                                    <div className="text-[10px] text-slate-400">
                                      {t.occ.returnWaveSelectLabel}
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {returnOptions.map((opt, optIdx) => {
                                        const isPicked = optIdx === selectedReturnIdx;
                                        return (
                                          <button
                                            key={opt.slotId || opt.inboundEtdUtc}
                                            type="button"
                                            onClick={() =>
                                              setCardReturnOverrides((prev) => ({
                                                ...prev,
                                                [p.id]: optIdx,
                                              }))
                                            }
                                            className={`px-2 py-0.5 rounded-md border text-[10px] font-mono transition whitespace-nowrap ${
                                              isPicked
                                                ? 'bg-[#006564]/50 border-[#38BDF8]/60 text-white font-semibold'
                                                : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                                            }`}
                                          >
                                            {opt.flightNumber || p.inboundFlightNo} ·{' '}
                                            {formatDurationMinutes(opt.turnaroundMinutes)}{' '}
                                            <span
                                              className={
                                                opt.isEarlierOption
                                                  ? 'text-amber-300'
                                                  : 'text-emerald-300'
                                              }
                                            >
                                              {opt.isEarlierOption
                                                ? t.occ.returnWaveEarlyTag
                                                : t.occ.returnWaveRestedTag}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          {/* Duty Mode + Tail Selector (Zero Icon-Over-Select Overlap on iOS Safari) */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <label className="block text-[10px] text-slate-400">
                                {t.occ.dutyModeLabel}
                              </label>
                              <select
                                value={effectiveDuty}
                                onChange={(e) =>
                                  setCardDutyOverrides((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value as OccMissionDutyMode,
                                  }))
                                }
                                className="w-full h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-slate-200 font-sans"
                              >
                                <option value="PIC_PIC">{t.occ.dutyPicPic}</option>
                                <option value="DH_PIC">{t.occ.dutyDhPic}</option>
                                <option value="PIC_DH">{t.occ.dutyPicDh}</option>
                                <option value="ONE_WAY_PIC">{t.occ.dutyOneWay}</option>
                              </select>
                            </div>

                            <div className="space-y-1">
                              <label className="flex items-center gap-1 text-[10px] text-slate-400">
                                <Plane className="w-3 h-3 text-[#38BDF8] shrink-0" />
                                <span>{t.occ.aircraftLabel}</span>
                              </label>
                              <select
                                value={effectiveReg}
                                onChange={(e) =>
                                  setCardRegOverrides((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value,
                                  }))
                                }
                                className="w-full h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs font-mono text-slate-100"
                              >
                                {(() => {
                                  const { readyTails, takeoverTails } = getTailGroupsForProposal(
                                    p,
                                    effectiveReg
                                  );
                                  return (
                                    <>
                                      {readyTails.length > 0 && (
                                        <optgroup label={t.occ.tailGroupReady}>
                                          {readyTails.map(renderTailOption)}
                                        </optgroup>
                                      )}
                                      {takeoverTails.length > 0 && (
                                        <optgroup label={t.occ.tailGroupTakeover}>
                                          {takeoverTails.map(renderTailOption)}
                                        </optgroup>
                                      )}
                                    </>
                                  );
                                })()}
                              </select>
                            </div>
                          </div>

                          {/* 1-Line Living Fleet Handover Status Note */}
                          {handoverNote && (
                            <div
                              className={`text-[11px] px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                                handoverNote.isTakeover
                                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                                  : 'bg-sky-500/8 border-sky-500/25 text-sky-200'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  handoverNote.isTakeover ? 'bg-amber-400' : 'bg-emerald-400'
                                }`}
                              />
                              <span className="leading-snug">
                                {isZh ? handoverNote.zh : handoverNote.en}
                              </span>
                            </div>
                          )}

                          {/* Corridor Advisory & Operational Tags */}
                          <div className="flex items-start gap-1.5 text-[11px] text-slate-400 px-0.5">
                            <Compass className="w-3.5 h-3.5 text-[#38BDF8] shrink-0 mt-0.5" />
                            <span>{isZh ? p.corridorGuidanceZh : p.corridorGuidanceEn}</span>
                          </div>

                          {(p.fifthFreedomStop || p.curfewAdjusted || p.opsRestriction) && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {p.fifthFreedomStop && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/35 font-mono">
                                  {t.occ.fifthFreedomVia} {p.fifthFreedomStop}
                                </span>
                              )}
                              {p.curfewAdjusted && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>{t.occ.curfewAvoided}</span>
                                </span>
                              )}
                              {p.opsRestriction && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/30">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  <span>{p.opsRestriction}</span>
                                </span>
                              )}
                            </div>
                          )}

                          {/* Save Route / Previous Flown Route Checkboxes + Generic Airframe Note */}
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pt-0.5">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                              {p.isNewRoute && (
                                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={shouldSaveRoute}
                                    onChange={(e) =>
                                      setCardSaveRoute((prev) => ({
                                        ...prev,
                                        [p.id]: e.target.checked,
                                      }))
                                    }
                                    className="rounded border-slate-600 bg-[#0B0F19] text-[#006564] focus:ring-0"
                                  />
                                  <span>{t.occ.saveToCatalogLabel}</span>
                                </label>
                              )}
                              {p.previousLoggedRoute && (
                                <label className="inline-flex items-center gap-1.5 text-[11px] text-sky-300 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={includePrevRoute}
                                    onChange={(e) =>
                                      setCardIncludePrevRoute((prev) => ({
                                        ...prev,
                                        [p.id]: e.target.checked,
                                      }))
                                    }
                                    className="rounded border-slate-600 bg-[#0B0F19] text-[#38BDF8] focus:ring-0"
                                  />
                                  <span>
                                    {t.occ.includePrevRouteLabel} ({p.previousLoggedRoute.flightNo})
                                  </span>
                                </label>
                              )}
                            </div>

                            <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                              {simbriefRes.airframeSource === 'TAIL'
                                ? isZh
                                  ? `子机模 ${effectiveReg}`
                                  : `Tail ${effectiveReg}`
                                : simbriefRes.airframeSource === 'TYPE'
                                ? isZh
                                  ? `机型 ${effectiveType}`
                                  : `Type ${effectiveType}`
                                : t.occ.airframeFallbackHint}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Compact Action Row: Accept + SimBrief + Details Toggle */}
                    <div className="pt-2 border-t border-slate-800/80 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleDispatchProposal(
                            p,
                            effectiveDuty,
                            effectiveReg,
                            p.isNewRoute && shouldSaveRoute,
                            effectiveLoadsheet,
                            cardReturnOverrides[p.id] !== undefined
                              ? activeReturnOption
                              : undefined
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/35 text-xs font-semibold text-white transition whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {p.scheduledSlotId ? t.occ.claimSlotBtn : t.occ.acceptDispatchBtn}
                        </span>
                      </button>
                      <a
                        href={simbriefRes.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          simbriefRes.airframeSource === 'TAIL'
                            ? isZh
                              ? `子机模 ${effectiveReg} · ${simbriefRes.dateParam || ''}`
                              : `Tail Airframe ${effectiveReg} · ${simbriefRes.dateParam || ''}`
                            : simbriefRes.airframeSource === 'TYPE'
                            ? isZh
                              ? `机型模板 ${effectiveType} · ${simbriefRes.dateParam || ''}`
                              : `Type Airframe ${effectiveType} · ${simbriefRes.dateParam || ''}`
                            : isZh
                            ? `通用机型 ${effectiveType} · ${simbriefRes.dateParam || ''}`
                            : `Generic ${effectiveType} · ${simbriefRes.dateParam || ''}`
                        }
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        <span>{t.occ.openSimbriefBtn}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCards((prev) => ({
                            ...prev,
                            [p.id]: !prev[p.id],
                          }))
                        }
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 transition whitespace-nowrap"
                      >
                        <span>
                          {isExpanded
                            ? isZh
                              ? '收起'
                              : 'Less'
                            : isZh
                            ? '详情'
                            : 'Details'}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
