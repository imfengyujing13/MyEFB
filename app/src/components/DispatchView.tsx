import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  FileText,
  FileUp,
  Info,
  MapPin,
  Navigation2,
  Pencil,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Radio,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Tv,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DispatchLegPlan,
  DispatchStatus,
  DispatchTask,
  FlightLogEntry,
  FlightTelemetryEventLog,
  LiveSimTelemetrySnapshot,
  PilotProfile,
  RoutePair,
} from '../types/efb';
import {
  hasAnyOoooIData,
  mergeOoooIEvents,
  recomputeOoooIDurations,
} from '../services/telemetryService';
import { ParsedFlightPlan } from '../utils/flightPlanParser';
import {
  checkFlightNumberConflicts,
  FlightNumberGuardResult,
} from '../utils/flightNumberGuard';
import {
  computeTopOfDescentUtc,
  formatUtcHhMmZ,
  isPolarRoute,
  sanitizeLegacyAiracText,
} from '../utils/flightOpsUtils';
import { buildSimbriefDispatchUrl } from '../services/simbriefService';
import { isMultiLegTask } from '../utils/multiLegOps';
import {
  computeFtlSummary,
  computeLoadsheetForMission,
  shouldShowScheduleReturnLeg,
} from '../utils/occScheduler';
import {
  AirlineTimetableSnapshot,
  getUpcomingReturnFlightOptions,
  roundUpToScheduleStep,
  UpcomingReturnFlightOption,
} from '../utils/scheduleTimetableEngine';
import {
  addMinutesUtc,
  diffMinutesUtc,
  formatDurationMinutes,
  formatUtcZulu,
  getActiveClockDate,
  getActiveClockIso,
  getAirportLocalParts,
  isEndBeforeStartUtc,
  isoToUtcInput,
  resolveAirportMeta,
  utcInputToIso,
} from '../utils/timeUtils';
import { FlightPlanDropzone } from './FlightPlanDropzone';
import { GlobalRouteMap } from './GlobalRouteMap';
import { RouteTokenDisplay } from './RouteTokenDisplay';
import { UtcDatetimePicker } from './UtcDatetimePicker';

interface DispatchViewProps {
  profile: PilotProfile;
  fleet: Aircraft[];
  dispatches: DispatchTask[];
  logs: FlightLogEntry[];
  routes: RoutePair[];
  timetable?: AirlineTimetableSnapshot;
  liveTelemetry?: LiveSimTelemetrySnapshot | null;
  customAirports: Record<string, AirportMeta>;
  onOpenNewDispatch: () => void;
  onOpenOccModal: () => void;
  onOpenFidsModal?: () => void;
  onScheduleReturnLeg: (completedTask: DispatchTask) => void;
  onGoToRoutes: () => void;
  onSaveSimbriefUsername: (username: string) => void;
  onMapSelectRouteForLogbook: (icaoA: string, icaoB: string) => void;
  onMapSelectBlueprintRoute: (destIcao: string) => void;
  onMapSelectAirportDepartures: (icao: string) => void;
  onMapSelectAirportArrivals: (icao: string) => void;
  onMapSelectAirportInRoutes: (icao: string) => void;
  onInspectAircraft?: (registration: string) => void;
  onDepartOutbound: (
    taskId: string,
    atdIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    crewRole: CrewRole,
    outboundAircraftReg?: string
  ) => void;
  onLandOutbound: (
    taskId: string,
    ataIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    crewRole: CrewRole,
    outboundAircraftReg?: string
  ) => void;
  onUpdateActiveLeg: (
    taskId: string,
    legSide: 'outbound' | 'inbound',
    patch: Partial<DispatchLegPlan>
  ) => void;
  onUpdateTurnaround: (
    taskId: string,
    turnaroundMinutes: number,
    inboundRouteStr: string,
    inboundAirac: string,
    inboundRemarks: string,
    inboundAircraftReg?: string,
    inboundCrewRole?: CrewRole
  ) => void;
  onSelectReturnFlight?: (
    taskId: string,
    option: UpcomingReturnFlightOption,
    crewRole: CrewRole
  ) => void;
  onDepartInbound: (
    taskId: string,
    atdIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    inboundAircraftReg?: string,
    inboundCrewRole?: CrewRole
  ) => void;
  onLandInbound: (
    taskId: string,
    ataIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    inboundAircraftReg?: string,
    inboundCrewRole?: CrewRole
  ) => void;
  onRevertStep: (taskId: string) => void;
  onTerminateAtOutstation: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
}

const ETA_NUDGE_OPTIONS = [-15, -5, 5, 15];

const STATUS_META: Record<
  DispatchStatus,
  { labelZh: string; labelEn: string; code: string; badgeClass: string; dotClass: string }
> = {
  SCHEDULED: {
    labelZh: '待执飞',
    labelEn: 'SCHEDULED',
    code: 'SCHEDULED',
    badgeClass: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40',
    dotClass: 'bg-[#38BDF8]',
  },
  OUTBOUND: {
    labelZh: '去程执飞中',
    labelEn: 'OUTBOUND',
    code: 'OUTBOUND',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    dotClass: 'bg-emerald-400 animate-pulse',
  },
  TURNAROUND: {
    labelZh: '外站过站中',
    labelEn: 'TURNAROUND',
    code: 'TURNAROUND',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
    dotClass: 'bg-amber-400 animate-ping',
  },
  INBOUND: {
    labelZh: '回程执飞中',
    labelEn: 'INBOUND',
    code: 'INBOUND',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    dotClass: 'bg-emerald-400 animate-pulse',
  },
  COMPLETED: {
    labelZh: '已完成',
    labelEn: 'COMPLETED',
    code: 'COMPLETED',
    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
    dotClass: 'bg-slate-400',
  },
};

function isValidDatetimeLocal(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val);
}

/**
 * Renders airport local time with non-breaking `(UTC±X)` offset so it never splits mid-offset.
 */
const AirportLocalInline: React.FC<{
  isoUtc?: string;
  icao: string;
  customAirports: Record<string, AirportMeta>;
  className?: string;
}> = ({ isoUtc, icao, customAirports, className }) => {
  if (!isoUtc) return <span className={className}>--:-- LT</span>;
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return <span className={className}>--:-- LT</span>;
  const { dateStr, timeShort, offsetLabel } = getAirportLocalParts(d, icao, customAirports);
  return (
    <span className={className}>
      <span className="whitespace-nowrap">
        {dateStr} {timeShort} LT
      </span>{' '}
      <span className="whitespace-nowrap">({offsetLabel})</span>
    </span>
  );
};

interface TaskCardProps {
  task: DispatchTask;
  allTasks: DispatchTask[];
  logs: FlightLogEntry[];
  timetable?: AirlineTimetableSnapshot;
  liveTelemetry?: LiveSimTelemetrySnapshot | null;
  isHero: boolean;
  profile: PilotProfile;
  fleet: Aircraft[];
  routes: RoutePair[];
  estMinutes: number;
  customAirports: Record<string, AirportMeta>;
  onSaveSimbriefUsername: (username: string) => void;
  onScheduleReturnLeg: (completedTask: DispatchTask) => void;
  onDepartOutbound: DispatchViewProps['onDepartOutbound'];
  onLandOutbound: DispatchViewProps['onLandOutbound'];
  onUpdateActiveLeg: DispatchViewProps['onUpdateActiveLeg'];
  onUpdateTurnaround: DispatchViewProps['onUpdateTurnaround'];
  onSelectReturnFlight?: DispatchViewProps['onSelectReturnFlight'];
  onDepartInbound: DispatchViewProps['onDepartInbound'];
  onLandInbound: DispatchViewProps['onLandInbound'];
  onRevertStep: DispatchViewProps['onRevertStep'];
  onTerminateAtOutstation: DispatchViewProps['onTerminateAtOutstation'];
  onDeleteTask: DispatchViewProps['onDeleteTask'];
}

const DispatchTaskCard: React.FC<TaskCardProps> = ({
  task,
  allTasks,
  logs,
  timetable,
  liveTelemetry,
  isHero,
  profile,
  fleet,
  routes,
  estMinutes,
  customAirports,
  onSaveSimbriefUsername,
  onScheduleReturnLeg,
  onDepartOutbound,
  onLandOutbound,
  onUpdateActiveLeg,
  onUpdateTurnaround,
  onSelectReturnFlight,
  onDepartInbound,
  onLandInbound,
  onRevertStep,
  onTerminateAtOutstation,
  onDeleteTask,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const isMultiLeg = isMultiLegTask(task);
  const isSingleInbound = task.tripType === 'ONE_WAY_IN';
  const isReturnPhase =
    !isMultiLeg &&
    (task.status === 'TURNAROUND' || task.status === 'INBOUND' || isSingleInbound);
  const activeLegSide: 'outbound' | 'inbound' = isReturnPhase ? 'inbound' : 'outbound';
  const activeLeg: DispatchLegPlan | undefined = isReturnPhase ? task.inbound : task.outbound;
  const isAirborne = task.status === 'OUTBOUND' || task.status === 'INBOUND';

  // Progressive disclosure states
  const [expandedDetails, setExpandedDetails] = useState<boolean>(false);
  const [showInflightImporter, setShowInflightImporter] = useState<boolean>(false);
  const [showAtdEditor, setShowAtdEditor] = useState<boolean>(false);
  const [editingRoute, setEditingRoute] = useState<boolean>(false);
  const [showPriorOutbound, setShowPriorOutbound] = useState<boolean>(false);
  const [showOfpBriefing, setShowOfpBriefing] = useState<boolean>(false);
  const [showOoooIDrawer, setShowOoooIDrawer] = useState<boolean>(false);
  const [editingOoooI, setEditingOoooI] = useState<boolean>(false);
  const [oooiBackfilledTip, setOoooIBackfilledTip] = useState<boolean>(false);
  const [manualOutUtc, setManualOutUtc] = useState<string>('');
  const [manualOffUtc, setManualOffUtc] = useState<string>('');
  const [manualOnUtc, setManualOnUtc] = useState<string>('');
  const [manualInUtc, setManualInUtc] = useState<string>('');
  const [copiedMetarKey, setCopiedMetarKey] = useState<string | null>(null);
  const [copiedFlight, setCopiedFlight] = useState<boolean>(false);
  const [copiedRoute, setCopiedRoute] = useState<boolean>(false);
  const [ataUserEdited, setAtaUserEdited] = useState<boolean>(false);
  const landingSectionRef = useRef<HTMLDivElement>(null);

  // Soft ~1.2s warm-red/rose pulse feedback on Hero badges
  const [regPulse, setRegPulse] = useState<boolean>(false);
  const [flightNoPulse, setFlightNoPulse] = useState<boolean>(false);
  const [etaPulse, setEtaPulse] = useState<boolean>(false);
  const [atdPulse, setAtdPulse] = useState<boolean>(false);
  const regPulseTimerRef = useRef<number | null>(null);
  const flightNoPulseTimerRef = useRef<number | null>(null);
  const etaPulseTimerRef = useRef<number | null>(null);
  const atdPulseTimerRef = useRef<number | null>(null);

  const triggerPulse = (
    setter: React.Dispatch<React.SetStateAction<boolean>>,
    timerRef: React.MutableRefObject<number | null>
  ) => {
    setter(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setter(false), 1200);
  };

  React.useEffect(() => {
    return () => {
      if (regPulseTimerRef.current) window.clearTimeout(regPulseTimerRef.current);
      if (flightNoPulseTimerRef.current) window.clearTimeout(flightNoPulseTimerRef.current);
      if (etaPulseTimerRef.current) window.clearTimeout(etaPulseTimerRef.current);
      if (atdPulseTimerRef.current) window.clearTimeout(atdPulseTimerRef.current);
    };
  }, []);

  // Block 1 live ETA & ATD inputs
  const [etaInputUtc, setEtaInputUtc] = useState<string>(() =>
    isoToUtcInput(
      activeLeg?.etaUtc ||
        addMinutesUtc(
          activeLeg?.atdUtc || activeLeg?.etdUtc || getActiveClockIso(profile),
          estMinutes
        )
    )
  );
  const [atdInputUtc, setAtdInputUtc] = useState<string>(() =>
    isoToUtcInput(activeLeg?.atdUtc || activeLeg?.etdUtc || getActiveClockIso(profile))
  );

  // Block 2 action timestamp input (ATD for departure / ATA for landing)
  const [timeInputUtc, setTimeInputUtc] = useState<string>(() => {
    if (task.status === 'SCHEDULED') {
      const etd = isSingleInbound ? task.inbound?.etdUtc : task.outbound?.etdUtc;
      return isoToUtcInput(etd || getActiveClockIso(profile));
    }
    if (task.status === 'OUTBOUND') {
      return isoToUtcInput(
        task.outbound?.etaUtc ||
          addMinutesUtc(task.outbound?.atdUtc || getActiveClockIso(profile), estMinutes)
      );
    }
    if (task.status === 'TURNAROUND') {
      const targetEtd =
        task.inbound?.etdUtc ||
        (task.outbound?.ataUtc
          ? new Date(
              roundUpToScheduleStep(
                Date.parse(task.outbound.ataUtc) + task.turnaroundMinutes * 60_000,
                15
              )
            ).toISOString()
          : getActiveClockIso(profile));
      return isoToUtcInput(targetEtd);
    }
    if (task.status === 'INBOUND') {
      return isoToUtcInput(
        task.inbound?.etaUtc ||
          addMinutesUtc(task.inbound?.atdUtc || getActiveClockIso(profile), estMinutes)
      );
    }
    return isoToUtcInput(getActiveClockIso(profile));
  });

  const [legFlightNo, setLegFlightNo] = useState<string>(activeLeg?.flightNo || '');
  const [routeStr, setRouteStr] = useState<string>(activeLeg?.routeString || '');
  const [airac, setAirac] = useState<string>(activeLeg?.airacCycle || '2612');
  const [remarks, setRemarks] = useState<string>(sanitizeLegacyAiracText(activeLeg?.remarks));
  const [showAllReturnSlots, setShowAllReturnSlots] = useState<boolean>(false);
  const [showCustomTurnaround, setShowCustomTurnaround] = useState<boolean>(false);
  const [customTurnEtdInput, setCustomTurnEtdInput] = useState<string>(() =>
    isoToUtcInput(task.inbound?.etdUtc || getActiveClockIso(profile))
  );
  const [legAircraftReg, setLegAircraftReg] = useState<string>(
    activeLeg?.aircraftReg || task.aircraftReg
  );
  const [crewRole, setCrewRole] = useState<CrewRole>(
    activeLeg?.crewRole ||
      (isReturnPhase ? task.inboundCrewRole : task.outboundCrewRole) ||
      'PIC'
  );
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  // Instant refresh when Sim Clock changes
  React.useEffect(() => {
    setNowTickMs(Date.now());
  }, [
    profile.clockMode,
    profile.simAnchorUtc,
    profile.realAnchorMs,
    profile.simRate,
    profile.simPaused,
  ]);

  React.useEffect(() => {
    if (task.status !== 'TURNAROUND' && task.status !== 'OUTBOUND' && task.status !== 'INBOUND') {
      return;
    }
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [task.status]);

  // Sync leg text/meta fields when persisted leg changes
  React.useEffect(() => {
    const leg = isReturnPhase ? task.inbound : task.outbound;
    setLegFlightNo(leg?.flightNo || '');
    setRouteStr(leg?.routeString || '');
    setAirac(leg?.airacCycle || '2612');
    setRemarks(sanitizeLegacyAiracText(leg?.remarks));
    setLegAircraftReg(leg?.aircraftReg || task.aircraftReg);
    setCrewRole(
      leg?.crewRole ||
        (isReturnPhase ? task.inboundCrewRole : task.outboundCrewRole) ||
        'PIC'
    );
    if (leg?.etaUtc) setEtaInputUtc(isoToUtcInput(leg.etaUtc));
    if (leg?.atdUtc || leg?.etdUtc) {
      setAtdInputUtc(isoToUtcInput(leg.atdUtc || leg.etdUtc));
    }
  }, [
    task.status,
    task.currentLegIndex,
    task.outbound?.flightNo,
    task.outbound?.routeString,
    task.outbound?.airacCycle,
    task.outbound?.remarks,
    task.outbound?.aircraftReg,
    task.outbound?.crewRole,
    task.outbound?.etaUtc,
    task.outbound?.atdUtc,
    task.inbound?.flightNo,
    task.inbound?.routeString,
    task.inbound?.airacCycle,
    task.inbound?.remarks,
    task.inbound?.aircraftReg,
    task.inbound?.crewRole,
    task.inbound?.etaUtc,
    task.inbound?.atdUtc,
    task.aircraftReg,
    isReturnPhase,
  ]);

  // Reset per-phase UI toggles when status changes
  React.useEffect(() => {
    setAtaUserEdited(false);
    setShowInflightImporter(false);
    setShowAtdEditor(false);
    setEditingRoute(false);
    setShowPriorOutbound(false);
    setShowOfpBriefing(false);
    setShowOoooIDrawer(false);
    setEditingOoooI(false);
    setShowAllReturnSlots(false);
    setShowCustomTurnaround(false);
  }, [task.id, task.status]);

  const effectiveOoooI: FlightTelemetryEventLog = useMemo(() => {
    const saved = activeLeg?.oooi || task.oooi;
    const incoming = isHero && liveTelemetry ? liveTelemetry.events : undefined;
    return recomputeOoooIDurations(mergeOoooIEvents(saved, incoming, false));
  }, [activeLeg?.oooi, task.oooi, isHero, liveTelemetry]);

  const hasOoooIData = useMemo(() => hasAnyOoooIData(effectiveOoooI), [effectiveOoooI]);

  const handleOpenManualOoooI = () => {
    setManualOutUtc(effectiveOoooI.outUtc ? isoToUtcInput(effectiveOoooI.outUtc) : '');
    setManualOffUtc(effectiveOoooI.offUtc ? isoToUtcInput(effectiveOoooI.offUtc) : '');
    setManualOnUtc(effectiveOoooI.onUtc ? isoToUtcInput(effectiveOoooI.onUtc) : '');
    setManualInUtc(effectiveOoooI.inUtc ? isoToUtcInput(effectiveOoooI.inUtc) : '');
    setEditingOoooI(true);
  };

  const handleSaveManualOoooI = () => {
    const nextOoooI = recomputeOoooIDurations({
      ...effectiveOoooI,
      outUtc: manualOutUtc ? utcInputToIso(manualOutUtc) : undefined,
      offUtc: manualOffUtc ? utcInputToIso(manualOffUtc) : undefined,
      onUtc: manualOnUtc ? utcInputToIso(manualOnUtc) : undefined,
      inUtc: manualInUtc ? utcInputToIso(manualInUtc) : undefined,
    });
    onUpdateActiveLeg(task.id, activeLegSide, { oooi: nextOoooI });
    setEditingOoooI(false);
  };

  const handleBackfillFromOoooI = () => {
    const merged = recomputeOoooIDurations(effectiveOoooI);
    const patch: Partial<DispatchLegPlan> = { oooi: merged };
    const startUtc = merged.offUtc || merged.outUtc;
    const endUtc = merged.onUtc || merged.inUtc;
    if (startUtc) {
      patch.atdUtc = startUtc;
      setAtdInputUtc(isoToUtcInput(startUtc));
      triggerPulse(setAtdPulse, atdPulseTimerRef);
    }
    if (endUtc) {
      setAtaUserEdited(true);
      setTimeInputUtc(isoToUtcInput(endUtc));
    }
    onUpdateActiveLeg(task.id, activeLegSide, patch);
    setOoooIBackfilledTip(true);
    window.setTimeout(() => setOoooIBackfilledTip(false), 1800);
  };

  // Keep Block 2 timestamp prefill strictly consistent with live ETA / Turnaround official ETD unless user manually edited ATA
  React.useEffect(() => {
    if (task.status === 'OUTBOUND') {
      if (!ataUserEdited) {
        const targetEta =
          task.outbound?.etaUtc ||
          (task.outbound?.atdUtc ? addMinutesUtc(task.outbound.atdUtc, estMinutes) : undefined);
        if (targetEta) setTimeInputUtc(isoToUtcInput(targetEta));
      }
    } else if (task.status === 'TURNAROUND') {
      const targetEtd =
        task.inbound?.etdUtc ||
        (task.outbound?.ataUtc
          ? new Date(
              roundUpToScheduleStep(
                Date.parse(task.outbound.ataUtc) + task.turnaroundMinutes * 60_000,
                15
              )
            ).toISOString()
          : undefined);
      if (targetEtd) {
        const fmt = isoToUtcInput(targetEtd);
        setTimeInputUtc(fmt);
        setCustomTurnEtdInput(fmt);
      }
    } else if (task.status === 'INBOUND') {
      if (!ataUserEdited) {
        const targetEta =
          task.inbound?.etaUtc ||
          (task.inbound?.atdUtc ? addMinutesUtc(task.inbound.atdUtc, estMinutes) : undefined);
        if (targetEta) setTimeInputUtc(isoToUtcInput(targetEta));
      }
    } else if (task.status === 'SCHEDULED') {
      const etd = isSingleInbound ? task.inbound?.etdUtc : task.outbound?.etdUtc;
      if (etd) setTimeInputUtc(isoToUtcInput(etd));
    }
  }, [
    task.status,
    task.turnaroundMinutes,
    task.outbound?.atdUtc,
    task.outbound?.ataUtc,
    task.outbound?.etaUtc,
    task.outbound?.etdUtc,
    task.inbound?.atdUtc,
    task.inbound?.etaUtc,
    task.inbound?.etdUtc,
    estMinutes,
    ataUserEdited,
    isSingleInbound,
  ]);

  const activeClockIso = getActiveClockIso(profile, nowTickMs);
  const activeClockMs = getActiveClockDate(profile, nowTickMs).getTime();

  const formatSimCountdown = (targetIso?: string) => {
    if (!targetIso) return null;
    const targetMs = new Date(targetIso).getTime();
    if (Number.isNaN(targetMs)) return null;
    const diffMin = Math.round((targetMs - activeClockMs) / 60_000);
    if (diffMin >= 0) {
      return { overdue: false, text: formatDurationMinutes(diffMin) };
    }
    return { overdue: true, text: formatDurationMinutes(Math.abs(diffMin)) };
  };

  // --- Live In-Flight Update Handlers ---
  const handleParsedPlanForLeg = (parsed: ParsedFlightPlan) => {
    const patch: Partial<DispatchLegPlan> = {};
    if (parsed.routeString) {
      setRouteStr(parsed.routeString);
      patch.routeString = parsed.routeString;
    }
    if (parsed.airacCycle) {
      setAirac(parsed.airacCycle);
      patch.airacCycle = parsed.airacCycle;
    }
    if (parsed.remarksSummary) {
      setRemarks(parsed.remarksSummary);
      patch.remarks = parsed.remarksSummary;
    }
    if (parsed.altnIcao) {
      patch.altnIcao = parsed.altnIcao;
    }
    if (parsed.trackPoints) {
      patch.trackPoints = parsed.trackPoints;
    }
    if (parsed.ofpBriefing) {
      patch.ofpBriefing = parsed.ofpBriefing;
    }
    if (Object.keys(patch).length > 0) {
      onUpdateActiveLeg(task.id, activeLegSide, patch);
      triggerPulse(setRegPulse, regPulseTimerRef);
    }
  };

  const handleCommitFlightNo = () => {
    if (!activeLeg) return;
    const clean = legFlightNo.trim().toUpperCase().replace(/\s+/g, '');
    if (!clean) {
      setLegFlightNo(activeLeg.flightNo || '');
      return;
    }
    setLegFlightNo(clean);
    if (clean !== (activeLeg.flightNo || '').trim().toUpperCase()) {
      onUpdateActiveLeg(task.id, activeLegSide, { flightNo: clean });
      triggerPulse(setFlightNoPulse, flightNoPulseTimerRef);
    }
  };

  const legGuardDestIcao = React.useMemo(() => {
    if (!activeLeg) return undefined;
    const home = (profile.homeBase || 'VHHH').toUpperCase();
    return activeLeg.depIcao.toUpperCase() === home ? activeLeg.arrIcao : activeLeg.depIcao;
  }, [activeLeg, profile.homeBase]);

  const activeFlightNoWarnings = React.useMemo(
    () => checkFlightNumberConflicts(legFlightNo, routes, task.routeId, legGuardDestIcao),
    [legFlightNo, routes, task.routeId, legGuardDestIcao]
  );

  const formatActiveGuardText = (w: FlightNumberGuardResult): string => {
    if (w.kind === 'real_world' && w.realWorld) {
      const routeLabel = isZh
        ? `${w.realWorld.airlineZh}${w.realWorld.routeZh}`
        : `${w.realWorld.airlineEn} ${w.realWorld.routeEn}`;
      if (w.severity === 'same_route_info') {
        return isZh
          ? `${w.flightNo} ${t.routes.sameRouteInfoLabel}（${routeLabel}）`
          : `${w.flightNo} ${t.routes.sameRouteInfoLabel} (${routeLabel})`;
      }
      const base = isZh
        ? `${w.flightNo} ${t.routes.conflictRealWorldPrefix}${routeLabel}${t.routes.conflictRealWorldSuffix}`
        : `${w.flightNo} ${t.routes.conflictRealWorldPrefix} ${routeLabel} ${t.routes.conflictRealWorldSuffix}`;
      return w.suggestedAlt ? `${base}${t.routes.conflictSuggestAlt} ${w.suggestedAlt}` : base;
    }
    if (w.kind === 'local_duplicate' && w.duplicateRoute) {
      const target = isZh
        ? `（${w.duplicateRoute.city} ${w.duplicateRoute.destIcao}）`
        : ` (${w.duplicateRoute.destIcao})`;
      return `${w.flightNo} ${t.routes.conflictLocalDupPrefix}${target}${t.routes.conflictLocalDupSuffix}`;
    }
    return w.flightNo;
  };

  const handleChangeLegAircraftReg = (nextReg: string) => {
    setLegAircraftReg(nextReg);
    onUpdateActiveLeg(task.id, activeLegSide, {
      aircraftReg: nextReg,
      routeString: routeStr,
      airacCycle: airac,
      remarks,
    });
    triggerPulse(setRegPulse, regPulseTimerRef);
  };

  const handleChangeCrewRole = (nextRole: CrewRole) => {
    setCrewRole(nextRole);
    onUpdateActiveLeg(task.id, activeLegSide, {
      crewRole: nextRole,
      routeString: routeStr,
      airacCycle: airac,
      remarks,
    });
    triggerPulse(setRegPulse, regPulseTimerRef);
  };

  const commitLiveEtaIso = (nextEtaIso: string) => {
    setEtaInputUtc(isoToUtcInput(nextEtaIso));
    onUpdateActiveLeg(task.id, activeLegSide, { etaUtc: nextEtaIso });
    triggerPulse(setEtaPulse, etaPulseTimerRef);
    if (!ataUserEdited) {
      setTimeInputUtc(isoToUtcInput(nextEtaIso));
    }
  };

  const handleEtaInputChange = (val: string) => {
    setEtaInputUtc(val);
    if (!isValidDatetimeLocal(val)) return;
    commitLiveEtaIso(utcInputToIso(val));
  };

  const handleNudgeEta = (deltaMinutes: number) => {
    const baseIso =
      activeLeg?.etaUtc ||
      (isValidDatetimeLocal(etaInputUtc)
        ? utcInputToIso(etaInputUtc)
        : addMinutesUtc(activeClockIso, 60));
    commitLiveEtaIso(addMinutesUtc(baseIso, deltaMinutes));
  };

  const commitLiveAtdIso = (nextAtdIso: string) => {
    setAtdInputUtc(isoToUtcInput(nextAtdIso));
    onUpdateActiveLeg(task.id, activeLegSide, { atdUtc: nextAtdIso });
    triggerPulse(setAtdPulse, atdPulseTimerRef);
  };

  const handleAtdInputChange = (val: string) => {
    setAtdInputUtc(val);
    if (!isValidDatetimeLocal(val)) return;
    commitLiveAtdIso(utcInputToIso(val));
  };

  const persistTextEditsOnBlur = () => {
    if (!activeLeg) return;
    const cleanRoute = routeStr.trim().toUpperCase();
    const cleanAirac = airac.trim().toUpperCase() || '2612';
    const cleanRemarks = remarks.trim();
    if (
      cleanRoute !== (activeLeg.routeString || '') ||
      cleanAirac !== (activeLeg.airacCycle || '2612') ||
      cleanRemarks !== (activeLeg.remarks || '')
    ) {
      onUpdateActiveLeg(task.id, activeLegSide, {
        routeString: cleanRoute,
        airacCycle: cleanAirac,
        remarks: cleanRemarks,
      });
    }
  };

  const statusMeta = STATUS_META[task.status];
  const displayReg = isReturnPhase
    ? legAircraftReg || task.inbound?.aircraftReg || task.aircraftReg
    : legAircraftReg || task.outbound?.aircraftReg || task.aircraftReg;
  const displayRole: CrewRole = crewRole || activeLeg?.crewRole || 'PIC';

  // Turnaround derived times (supports both ROUND_TRIP and MULTI_LEG intermediate/far-end stops)
  const prevMultiLeg =
    isMultiLeg && task.legs && (task.currentLegIndex ?? 0) > 0
      ? task.legs[(task.currentLegIndex ?? 0) - 1]
      : undefined;
  const lockedOutboundAta = isMultiLeg ? prevMultiLeg?.ataUtc : task.outbound?.ataUtc;
  const computedInboundEtd = isMultiLeg
    ? activeLeg?.etdUtc ||
      (lockedOutboundAta
        ? new Date(
            roundUpToScheduleStep(
              Date.parse(lockedOutboundAta) + task.turnaroundMinutes * 60_000,
              15
            )
          ).toISOString()
        : undefined)
    : task.inbound?.etdUtc ||
      (lockedOutboundAta
        ? new Date(
            roundUpToScheduleStep(
              Date.parse(lockedOutboundAta) + task.turnaroundMinutes * 60_000,
              15
            )
          ).toISOString()
        : undefined);
  const computedSuggestedBoarding = computedInboundEtd
    ? addMinutesUtc(computedInboundEtd, -45)
    : undefined;
  const computedInboundEta = isMultiLeg
    ? activeLeg?.etaUtc || (computedInboundEtd ? addMinutesUtc(computedInboundEtd, estMinutes) : undefined)
    : task.inbound?.etaUtc ||
      (computedInboundEtd ? addMinutesUtc(computedInboundEtd, estMinutes) : undefined);

  // On-demand 7-day return schedule options (computed ONLY while in TURNAROUND, zero main-cache cost)
  const returnFlightOptions = React.useMemo<UpcomingReturnFlightOption[]>(() => {
    if (task.status !== 'TURNAROUND' || !task.inbound || isMultiLeg) return [];
    const baseMs = lockedOutboundAta ? Date.parse(lockedOutboundAta) : activeClockMs;
    const afterMs = Number.isFinite(baseMs) ? baseMs : activeClockMs;
    return getUpcomingReturnFlightOptions(
      task.inbound.depIcao,
      task.inbound.arrIcao,
      afterMs,
      7,
      { profile, fleet, routes, timetable, customAirports },
      {
        outboundFlightNo: task.outbound?.flightNo,
        inboundFlightNo: task.inbound.flightNo,
        outboundAircraftReg: task.outbound?.aircraftReg || task.aircraftReg,
        outboundAircraftType: task.outbound?.aircraftType || task.aircraftType,
        outboundActualMin: task.outbound?.flightMinutes,
      }
    );
  }, [
    task.status,
    task.inbound,
    task.outbound,
    task.aircraftReg,
    task.aircraftType,
    isMultiLeg,
    lockedOutboundAta,
    activeClockMs,
    profile,
    fleet,
    routes,
    timetable,
    customAirports,
  ]);

  const matchedReturnOption = React.useMemo(() => {
    if (returnFlightOptions.length === 0) return undefined;
    if (task.scheduledInboundSlotId) {
      const byId = returnFlightOptions.find((o) => o.slotId === task.scheduledInboundSlotId);
      if (byId) return byId;
    }
    if (computedInboundEtd) {
      const etdMs = Date.parse(computedInboundEtd);
      if (Number.isFinite(etdMs)) {
        return returnFlightOptions.find((o) => Math.abs(o.etdMs - etdMs) <= 20 * 60_000);
      }
    }
    return undefined;
  }, [returnFlightOptions, task.scheduledInboundSlotId, computedInboundEtd]);

  const canShowScheduleReturnLeg = React.useMemo(
    () => shouldShowScheduleReturnLeg(task, allTasks, logs, profile, activeClockMs),
    [task, allTasks, logs, profile, activeClockMs]
  );

  // Airborne Sim-Clock Progress Bar calculations (Sim Time rewind-safe: atdUtc > simNowMs clamps to 0% Pre-Departure)
  const airborneAtd = activeLeg?.atdUtc || activeLeg?.etdUtc;
  const airborneEta = activeLeg?.etaUtc;
  const atdMs = airborneAtd ? new Date(airborneAtd).getTime() : NaN;
  const etaMs = airborneEta ? new Date(airborneEta).getTime() : NaN;
  const hasValidSpan = Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs;
  const isPreDeparture = Boolean(isAirborne && Number.isFinite(atdMs) && activeClockMs < atdMs);
  const elapsedSimMin =
    isPreDeparture || !Number.isFinite(atdMs)
      ? 0
      : Math.max(0, Math.round((activeClockMs - atdMs) / 60_000));
  const remainingSimMin = isPreDeparture
    ? hasValidSpan
      ? Math.max(0, Math.round((etaMs - atdMs) / 60_000))
      : estMinutes
    : Number.isFinite(etaMs)
    ? Math.max(0, Math.round((etaMs - activeClockMs) / 60_000))
    : Math.max(0, estMinutes - elapsedSimMin);
  const overdueSimMin =
    !isPreDeparture && Number.isFinite(etaMs) && activeClockMs > etaMs
      ? Math.round((activeClockMs - etaMs) / 60_000)
      : 0;
  const progressPct = isPreDeparture
    ? 0
    : hasValidSpan
    ? Math.min(100, Math.max(0, Math.round(((activeClockMs - atdMs) / (etaMs - atdMs)) * 100)))
    : Math.min(100, Math.max(0, Math.round((elapsedSimMin / Math.max(1, estMinutes)) * 100)));

  const isEtaBeforeAtd = Boolean(
    isAirborne && airborneAtd && airborneEta && isEndBeforeStartUtc(airborneAtd, airborneEta)
  );

  const copyFlightNo = async (fno: string) => {
    try {
      await navigator.clipboard.writeText(fno);
      setCopiedFlight(true);
      window.setTimeout(() => setCopiedFlight(false), 1500);
    } catch {
      // ignore
    }
  };

  const copyActiveRoute = async () => {
    if (!routeStr.trim()) return;
    try {
      await navigator.clipboard.writeText(routeStr.trim());
      setCopiedRoute(true);
      window.setTimeout(() => setCopiedRoute(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleHeroPrimaryAirborneClick = () => {
    if (!expandedDetails) {
      setExpandedDetails(true);
    } else {
      landingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const previewAtaIso = isValidDatetimeLocal(timeInputUtc)
    ? utcInputToIso(timeInputUtc)
    : airborneEta || activeClockIso;

  const hasCompletedPriorOutbound = Boolean(
    task.status !== 'COMPLETED' && isReturnPhase && task.outbound?.ataUtc
  );

  // Smart flight ops indicators (pure frontend geometry & T/D math)
  const tdUtcIso = isAirborne ? computeTopOfDescentUtc(airborneEta, 32) : undefined;
  const isPolarLeg = React.useMemo(() => {
    if (!activeLeg) return false;
    const depM = resolveAirportMeta(activeLeg.depIcao, customAirports);
    const arrM = resolveAirportMeta(activeLeg.arrIcao, customAirports);
    const depC: [number, number] | null =
      depM.lon !== undefined && depM.lat !== undefined ? [depM.lon, depM.lat] : null;
    const arrC: [number, number] | null =
      arrM.lon !== undefined && arrM.lat !== undefined ? [arrM.lon, arrM.lat] : null;
    return isPolarRoute(depC, arrC, activeLeg.trackPoints, 73);
  }, [activeLeg, customAirports]);

  const copyMetarText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMetarKey(key);
      window.setTimeout(() => setCopiedMetarKey(null), 1500);
    } catch {
      // ignore
    }
  };

  const ofpBriefing = activeLeg?.ofpBriefing;
  const ofpSummaryChips = React.useMemo(() => {
    if (!ofpBriefing) return [];
    const parts: string[] = [];
    if (ofpBriefing.originRwy || ofpBriefing.destRwy) {
      parts.push(`RWY ${ofpBriefing.originRwy || '--'}→${ofpBriefing.destRwy || '--'}`);
    }
    if (ofpBriefing.cruiseFl) parts.push(ofpBriefing.cruiseFl);
    if (ofpBriefing.costIndex) parts.push(`CI ${ofpBriefing.costIndex}`);
    if (ofpBriefing.blockFuel) parts.push(`BLK ${ofpBriefing.blockFuel}`);
    return parts;
  }, [ofpBriefing]);

  return (
    <div
      className={`rounded-2xl bg-[#111827] border transition overflow-hidden shadow-xl ${
        task.status === 'TURNAROUND'
          ? 'border-amber-500/60 shadow-amber-500/10'
          : isAirborne
          ? 'border-emerald-500/50 shadow-emerald-500/10'
          : 'border-slate-800'
      }`}
    >
      {/* HERO COMPACT STATUS HEADER */}
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${statusMeta.badgeClass}`}
            >
              <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
              <span>{isZh ? statusMeta.labelZh : statusMeta.labelEn}</span>
            </span>

            <span
              className={`font-mono text-xs sm:text-sm font-bold px-2.5 py-1 rounded-md border transition-all duration-700 whitespace-nowrap ${
                regPulse
                  ? 'bg-rose-500/30 text-rose-100 border-rose-400/75 shadow-[0_0_16px_rgba(244,63,94,0.32)]'
                  : 'bg-[#006564]/30 text-white border-[#006564]/70'
              }`}
            >
              {displayReg}
            </span>

            {displayRole === 'DEADHEAD' && (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 whitespace-nowrap">
                {isZh ? '乘机/备用 (不计工时)' : 'DEADHEAD'}
              </span>
            )}

            {isHero && task.status !== 'COMPLETED' && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 whitespace-nowrap">
                {profile.clockMode === 'SIM' ? 'SIM CLOCK' : 'REAL CLOCK'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExpandedDetails((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 transition whitespace-nowrap"
            >
              <span>
                {expandedDetails
                  ? isZh
                    ? '收起'
                    : 'Collapse'
                  : isZh
                  ? '展开'
                  : 'Expand'}
              </span>
              {expandedDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {task.status !== 'OUTBOUND' && task.status !== 'INBOUND' && (
              <button
                onClick={() => onDeleteTask(task.id)}
                title={isZh ? '删除签派记录' : 'Delete Task'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* P19 Multi-Leg Chain Stepper Strip (horizontally scrollable on 390px) */}
        {isMultiLeg && task.legs && task.legs.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
            {task.legs.map((mLeg, idx) => {
              const isCur = idx === (task.currentLegIndex ?? 0) && task.status !== 'COMPLETED';
              const isDone = mLeg.status === 'COMPLETED';
              return (
                <div
                  key={mLeg.scheduledSlotId || idx}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-mono text-[11px] shrink-0 whitespace-nowrap ${
                    isDone
                      ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35'
                      : isCur
                      ? 'bg-violet-500/20 text-white border-violet-400/60 font-semibold'
                      : 'bg-[#0B0F19] text-slate-400 border-slate-800'
                  }`}
                >
                  <span className="text-[10px] opacity-75">
                    {isDone ? '✓' : `#${idx + 1}`}
                  </span>
                  <span>
                    {mLeg.originIcao}→{mLeg.destIcao}
                  </span>
                  <span className="text-[10px] text-sky-300/90">{mLeg.flightNumber}</span>
                  {isCur && (
                    <span className="font-sans text-[10px] text-violet-200">
                      {mLeg.status === 'IN_FLIGHT'
                        ? isZh
                          ? '执飞'
                          : 'Live'
                        : isZh
                        ? '待飞'
                        : 'Next'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* HERO BODY PER STATUS */}
        {isAirborne && activeLeg && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => copyFlightNo(activeLeg.flightNo)}
                  className={`inline-flex items-center gap-1 font-mono text-lg sm:text-xl font-bold rounded-md px-1.5 py-0.5 -mx-1.5 border transition-all duration-700 hover:underline whitespace-nowrap ${
                    flightNoPulse
                      ? 'bg-rose-500/25 text-rose-100 border-rose-400/75 shadow-[0_0_14px_rgba(244,63,94,0.3)]'
                      : 'text-[#38BDF8] border-transparent'
                  }`}
                >
                  <span>{activeLeg.flightNo}</span>
                  {copiedFlight ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 opacity-60" />
                  )}
                </button>
                <div className="font-mono text-lg sm:text-xl font-bold text-white flex items-center gap-2 whitespace-nowrap">
                  <span>{activeLeg.depIcao}</span>
                  <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{activeLeg.arrIcao}</span>
                </div>
                <span className="text-xs text-slate-400 hidden sm:inline whitespace-nowrap">
                  ({resolveAirportMeta(activeLeg.arrIcao, customAirports).city})
                </span>
              </div>

              <button
                type="button"
                onClick={handleHeroPrimaryAirborneClick}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition whitespace-nowrap"
              >
                {expandedDetails && <ArrowDown className="w-3.5 h-3.5" />}
                <span>
                  {expandedDetails ? t.dispatch.heroJumpToLanding : t.dispatch.heroLogLanding}
                </span>
              </button>
            </div>

            {/* Sim-Clock Visual Flight Progress Bar */}
            <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-300 whitespace-nowrap">
                  {isZh ? '已飞 ' : 'Elapsed '}
                  <strong className="text-emerald-400">
                    {formatDurationMinutes(elapsedSimMin)}
                  </strong>
                </span>
                <span className="text-[11px] text-slate-400 truncate">
                  {isPreDeparture
                    ? isZh
                      ? '待起飞 · 0%'
                      : 'Pre-Departure · 0%'
                    : profile.clockMode === 'SIM'
                    ? isZh
                      ? `模拟时钟 · ${progressPct}%`
                      : `Sim Est. · ${progressPct}%`
                    : isZh
                    ? `现实时间 · ${progressPct}%`
                    : `Real Est. · ${progressPct}%`}
                </span>
                <span className="text-slate-300 whitespace-nowrap">
                  {overdueSimMin > 0 ? (
                    <strong className="text-amber-300">
                      {isZh
                        ? `超预计 +${formatDurationMinutes(overdueSimMin)}`
                        : `Over +${formatDurationMinutes(overdueSimMin)}`}
                    </strong>
                  ) : (
                    <>
                      {isZh ? '剩余 ' : 'Rem '}
                      <strong className="text-[#38BDF8]">
                        {formatDurationMinutes(remainingSimMin)}
                      </strong>
                    </>
                  )}
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#008987] via-[#38BDF8] to-emerald-400 transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border transition-all duration-700 whitespace-nowrap ${
                    atdPulse
                      ? 'bg-rose-500/30 text-rose-100 border-rose-400/75 shadow-[0_0_14px_rgba(244,63,94,0.3)]'
                      : 'border-transparent'
                  }`}
                >
                  ATD {formatUtcZulu(airborneAtd)}
                </span>

                <span
                  className={`inline-flex flex-wrap items-center gap-x-1 gap-y-0.5 px-2 py-0.5 rounded-md border transition-all duration-700 ${
                    etaPulse
                      ? 'bg-rose-500/30 text-rose-100 border-rose-400/75 shadow-[0_0_16px_rgba(244,63,94,0.32)]'
                      : 'bg-emerald-500/10 text-slate-300 border-emerald-500/25'
                  }`}
                >
                  <span className="whitespace-nowrap">
                    ETA{' '}
                    <strong className={etaPulse ? 'text-white' : 'text-emerald-300'}>
                      {formatUtcZulu(airborneEta)}
                    </strong>
                  </span>
                  <span className={etaPulse ? 'text-rose-100/90' : 'text-slate-400'}>
                    ·{' '}
                    <AirportLocalInline
                      isoUtc={airborneEta}
                      icao={activeLeg.arrIcao}
                      customAirports={customAirports}
                    />
                  </span>
                </span>
              </div>
            </div>
          </div>
        )}

        {task.status === 'TURNAROUND' && task.currentParkedIcao && (
          <div className="rounded-xl bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent border border-amber-500/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MapPin className="w-5 h-5 text-amber-300 shrink-0" />
                <div>
                  <div className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{isZh ? '停靠' : 'Parked'}</span>
                    <span className="font-mono text-amber-300">{task.currentParkedIcao}</span>
                    <span className="text-sm font-normal text-slate-300 whitespace-nowrap">
                      ({resolveAirportMeta(task.currentParkedIcao, customAirports).city})
                    </span>
                    <span className="font-mono text-sm text-slate-400 whitespace-nowrap">
                      · {displayReg}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="whitespace-nowrap">
                      {isZh ? '计划过站:' : 'Planned Turn:'}{' '}
                      <strong className="text-amber-200">
                        {formatDurationMinutes(task.turnaroundMinutes)}
                      </strong>
                    </span>
                    {lockedOutboundAta && (
                      <span className="whitespace-nowrap">
                        {isZh ? '已过站:' : 'Elapsed:'}{' '}
                        <strong className="text-white">
                          {formatDurationMinutes(
                            diffMinutesUtc(lockedOutboundAta, activeClockIso)
                          )}
                        </strong>
                      </span>
                    )}
                    {(() => {
                      const cd = formatSimCountdown(computedInboundEtd);
                      if (!cd) return null;
                      return (
                        <span
                          className={`whitespace-nowrap ${
                            cd.overdue ? 'text-amber-300 font-bold' : 'text-[#38BDF8]'
                          }`}
                        >
                          {cd.overdue
                            ? `${isZh ? '回程已超期' : 'Overdue'} ${cd.text}`
                            : `${isZh ? '距回程 ETD' : 'To ETD'} ${cd.text}`}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setExpandedDetails(true)}
                className="px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/30 text-xs font-semibold text-white transition whitespace-nowrap"
              >
                {isZh ? '展开回程准备' : 'Prepare Return Leg'}
              </button>
            </div>
          </div>
        )}

        {task.status === 'SCHEDULED' && activeLeg && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0F19] rounded-xl p-3.5 border border-slate-800">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-mono text-base sm:text-lg font-bold text-white whitespace-nowrap">
                <span className="text-[#38BDF8]">{activeLeg.flightNo}</span>
                <span>{activeLeg.depIcao}</span>
                <ArrowRight className="w-4 h-4 text-slate-500" />
                <span>{activeLeg.arrIcao}</span>
                {task.scheduledSlotId && (
                  <span className="px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/45 font-sans text-[10px] font-semibold text-violet-200 whitespace-nowrap">
                    {t.dispatch.claimedSlotBadge}
                  </span>
                )}
              </div>
              <div className="font-mono text-xs text-slate-400">
                <span className="whitespace-nowrap">
                  ETD <strong className="text-slate-200">{formatUtcZulu(activeLeg.etdUtc)}</strong>
                </span>{' '}
                ·{' '}
                <AirportLocalInline
                  isoUtc={activeLeg.etdUtc}
                  icao={activeLeg.depIcao}
                  customAirports={customAirports}
                />
              </div>
              {task.plannedHandoverNote && (
                <div className="text-[11px] text-sky-300/90 font-mono truncate">
                  {task.plannedHandoverNote}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {task.scheduledSlotId && (
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/45 text-xs font-medium text-slate-300 hover:text-rose-200 transition whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.dispatch.cancelClaimBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (isSingleInbound) {
                    onDepartInbound(
                      task.id,
                      activeClockIso,
                      routeStr,
                      airac,
                      remarks,
                      legAircraftReg,
                      crewRole
                    );
                  } else {
                    onDepartOutbound(
                      task.id,
                      activeClockIso,
                      routeStr,
                      airac,
                      remarks,
                      crewRole,
                      legAircraftReg
                    );
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/40 text-xs font-semibold text-white transition whitespace-nowrap"
              >
                <PlaneTakeoff className="w-4 h-4" />
                <span>{isZh ? '按当前时钟推出起飞' : 'Depart Now'}</span>
              </button>
            </div>
          </div>
        )}

        {/* P20 Live MSFS Telemetry Strip, Warning Banner & Collapsible OOOI Drawer (Active Tasks) */}
        {task.status !== 'COMPLETED' && (
          <div className="space-y-2">
            {/* High-Contrast Warning Banner (CRASHED / DISCONNECTED / STALE_HEARTBEAT / PAUSED) */}
            {isHero && liveTelemetry && liveTelemetry.warnings.length > 0 && (
              <div
                className={`rounded-xl px-3.5 py-2 border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                  liveTelemetry.warnings.includes('CRASHED') ||
                  liveTelemetry.warnings.includes('DISCONNECTED') ||
                  liveTelemetry.warnings.includes('STALE_HEARTBEAT')
                    ? 'bg-rose-500/20 border-rose-500/60 text-rose-100'
                    : 'bg-amber-500/20 border-amber-500/55 text-amber-100'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {liveTelemetry.warnings.includes('CRASHED')
                      ? t.telemetry.warnCrashed
                      : liveTelemetry.warnings.includes('DISCONNECTED')
                      ? t.telemetry.warnDisconnected
                      : liveTelemetry.warnings.includes('STALE_HEARTBEAT')
                      ? t.telemetry.warnStale
                      : t.telemetry.warnPaused}
                  </span>
                </span>
                <span className="font-mono text-[10px] opacity-90 whitespace-nowrap">
                  {liveTelemetry.warnings.join(' · ')}
                </span>
              </div>
            )}

            {/* Compact Single-Line Live Telemetry Metrics Strip */}
            {((isHero && liveTelemetry) || hasOoooIData) && (
              <div className="rounded-xl bg-[#0B0F19]/90 border border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-300">
                  {isHero && liveTelemetry && (
                    <>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap ${
                          liveTelemetry.source === 'MOCK_REPLAY'
                            ? 'bg-sky-500/15 text-sky-300 border-sky-400/40'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        }`}
                      >
                        {liveTelemetry.phase}
                      </span>
                      <span className="whitespace-nowrap">
                        <strong className="text-white">
                          {liveTelemetry.altitudeFt >= 10000
                            ? `FL${Math.round(liveTelemetry.altitudeFt / 100)}`
                            : `${liveTelemetry.altitudeFt}ft`}
                        </strong>
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="whitespace-nowrap">
                        <strong className="text-white">{liveTelemetry.groundSpeedKt} kt</strong>
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="whitespace-nowrap text-[#38BDF8]">
                        FOB {(liveTelemetry.fuelRemKg / 1000).toFixed(1)}T
                      </span>
                    </>
                  )}
                  {effectiveOoooI.blockTimeMin !== undefined && (
                    <span className="whitespace-nowrap text-slate-200">
                      BLK <strong>{formatDurationMinutes(effectiveOoooI.blockTimeMin)}</strong>
                    </span>
                  )}
                  {effectiveOoooI.flightTimeMin !== undefined && (
                    <span className="whitespace-nowrap text-emerald-300">
                      FLT <strong>{formatDurationMinutes(effectiveOoooI.flightTimeMin)}</strong>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowOoooIDrawer((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-sans font-medium text-[#38BDF8] hover:text-sky-200 transition whitespace-nowrap"
                >
                  {showOoooIDrawer ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>{t.telemetry.oooiDrawerTitle}</span>
                </button>
              </div>
            )}

            {/* Subtle OOOI Manual Entry Trigger when no telemetry yet */}
            {!(isHero && liveTelemetry) && !hasOoooIData && expandedDetails && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowOoooIDrawer((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-[#38BDF8] transition"
                >
                  {showOoooIDrawer ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                  <span>{t.telemetry.oooiDrawerTitle}</span>
                </button>
              </div>
            )}

            {/* Collapsible OOOI / TOC / S/C / TOD Drawer (Default Collapsed) */}
            {showOoooIDrawer && (
              <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#38BDF8]">
                    {t.telemetry.oooiDrawerTitle}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {hasOoooIData && (
                      <button
                        type="button"
                        onClick={handleBackfillFromOoooI}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#006564]/50 hover:bg-[#006564]/75 border border-[#38BDF8]/40 text-[11px] font-medium text-white transition whitespace-nowrap"
                      >
                        <Check className="w-3 h-3" />
                        <span>
                          {oooiBackfilledTip
                            ? t.telemetry.backfilledDone
                            : t.telemetry.backfillAtdAtaBtn}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        editingOoooI ? setEditingOoooI(false) : handleOpenManualOoooI()
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 transition whitespace-nowrap"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>
                        {editingOoooI ? t.telemetry.cancelEditBtn : t.telemetry.manualEditBtn}
                      </span>
                    </button>
                  </div>
                </div>

                {!editingOoooI ? (
                  hasOoooIData ? (
                    <div className="space-y-1.5 font-mono text-[11px]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-200">
                        {effectiveOoooI.outUtc && (
                          <span className="whitespace-nowrap">
                            <span className="text-slate-500">OUT</span>{' '}
                            {formatUtcZulu(effectiveOoooI.outUtc)}
                          </span>
                        )}
                        {effectiveOoooI.offUtc && (
                          <span className="whitespace-nowrap">
                            <span className="text-slate-500">OFF</span>{' '}
                            {formatUtcZulu(effectiveOoooI.offUtc)}
                          </span>
                        )}
                        {effectiveOoooI.tocUtc && (
                          <span className="whitespace-nowrap text-sky-300">
                            <span className="text-slate-500">TOC</span>{' '}
                            {formatUtcZulu(effectiveOoooI.tocUtc)}
                            {effectiveOoooI.tocFl ? ` FL${effectiveOoooI.tocFl}` : ''}
                          </span>
                        )}
                        {effectiveOoooI.stepClimbs?.map((sc, i) => (
                          <span
                            key={`${sc.startUtc}-${i}`}
                            className="whitespace-nowrap text-violet-300"
                          >
                            <span className="text-slate-500">S/C</span> FL{sc.fromFl}→FL{sc.toFl}{' '}
                            ({formatUtcZulu(sc.reachedUtc)})
                          </span>
                        ))}
                        {effectiveOoooI.todUtc && (
                          <span className="whitespace-nowrap text-amber-300">
                            <span className="text-slate-500">TOD</span>{' '}
                            {formatUtcZulu(effectiveOoooI.todUtc)}
                            {effectiveOoooI.todFl ? ` FL${effectiveOoooI.todFl}` : ''}
                          </span>
                        )}
                        {effectiveOoooI.onUtc && (
                          <span className="whitespace-nowrap">
                            <span className="text-slate-500">ON</span>{' '}
                            {formatUtcZulu(effectiveOoooI.onUtc)}
                          </span>
                        )}
                        {effectiveOoooI.inUtc && (
                          <span className="whitespace-nowrap">
                            <span className="text-slate-500">IN</span>{' '}
                            {formatUtcZulu(effectiveOoooI.inUtc)}
                          </span>
                        )}
                        {effectiveOoooI.touchdownFpm !== undefined && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-400/35 whitespace-nowrap">
                            TD {effectiveOoooI.touchdownFpm} fpm
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500">{t.telemetry.oooiEmptyHint}</div>
                  )
                ) : (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-mono text-slate-400 block mb-1">
                          OUT (UTC)
                        </label>
                        <UtcDatetimePicker value={manualOutUtc} onChange={setManualOutUtc} />
                      </div>
                      <div>
                        <label className="text-[10px] font-mono text-slate-400 block mb-1">
                          OFF (UTC)
                        </label>
                        <UtcDatetimePicker value={manualOffUtc} onChange={setManualOffUtc} />
                      </div>
                      <div>
                        <label className="text-[10px] font-mono text-slate-400 block mb-1">
                          ON (UTC)
                        </label>
                        <UtcDatetimePicker value={manualOnUtc} onChange={setManualOnUtc} />
                      </div>
                      <div>
                        <label className="text-[10px] font-mono text-slate-400 block mb-1">
                          IN (UTC)
                        </label>
                        <UtcDatetimePicker value={manualInUtc} onChange={setManualInUtc} />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleSaveManualOoooI}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white transition"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t.telemetry.saveOoooIBtn}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {task.status === 'COMPLETED' && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0F19] rounded-xl p-3.5 border border-slate-800">
            <div className="font-mono text-xs sm:text-sm text-slate-200">
              {task.outbound
                ? `${task.outbound.flightNo} (${task.outbound.depIcao}→${task.outbound.arrIcao})`
                : ''}
              {task.outbound && task.inbound ? ' · ' : ''}
              {task.inbound
                ? `${task.inbound.flightNo} (${task.inbound.depIcao}→${task.inbound.arrIcao})`
                : ''}
            </div>
            {canShowScheduleReturnLeg && (
              <button
                type="button"
                onClick={() => onScheduleReturnLeg(task)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#006564]/40 hover:bg-[#006564] border border-[#38BDF8]/30 text-xs font-semibold text-white transition whitespace-nowrap"
              >
                <PlaneTakeoff className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{isZh ? '安排次日续飞返程' : 'Schedule Return Leg'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* EXPANDED DETAILS — ACTION-FIRST HIERARCHY                                 */}
      {/* Order: 1. Active Leg Controls -> 2. Landing/Depart -> 3. Folded Prior Leg */}
      {/* ========================================================================= */}
      {expandedDetails && (
        <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-800/80 space-y-4 bg-[#0B0F19]/40">
          {task.status !== 'COMPLETED' && activeLeg ? (
            <>
              {/* ----------------------------------------------------------------- */}
              {/* BLOCK 1: ACTIVE LEG OPERATIONS (ZERO SCROLL RIGHT AT THE TOP)     */}
              {/* ----------------------------------------------------------------- */}
              {task.status === 'TURNAROUND' &&
                task.inbound &&
                computedInboundEtd &&
                computedSuggestedBoarding && (
                  <div className="space-y-3">
                    {/* P19.3 7-Day Fixed Return Schedule Picker + 1-Click PIC/DEADHEAD Switch */}
                    <div className="bg-[#0B0F19] border border-amber-500/30 rounded-xl p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-amber-200 whitespace-nowrap">
                            {t.dispatch.returnSchedule7dTitle}
                          </span>
                          {matchedReturnOption?.isShortRestForPic && crewRole === 'PIC' && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/18 text-amber-200 border border-amber-500/40 whitespace-nowrap">
                              {t.dispatch.returnShortRestDhHint}
                            </span>
                          )}
                        </div>

                        {/* Compact 1-Click PIC / DEADHEAD Role Toggle */}
                        <div className="inline-flex rounded-lg bg-[#111827] border border-slate-800 p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => handleChangeCrewRole('PIC')}
                            className={`px-2.5 py-1 rounded-md font-semibold transition whitespace-nowrap ${
                              crewRole === 'PIC'
                                ? 'bg-[#006564] text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {t.dispatch.rolePicShort}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleChangeCrewRole('DEADHEAD')}
                            className={`px-2.5 py-1 rounded-md font-semibold transition whitespace-nowrap ${
                              crewRole === 'DEADHEAD'
                                ? 'bg-purple-500/30 text-purple-200 border border-purple-400/45'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {t.dispatch.roleDeadheadShort}
                          </button>
                        </div>
                      </div>

                      {returnFlightOptions.length > 0 && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {(showAllReturnSlots
                              ? returnFlightOptions
                              : returnFlightOptions.slice(0, 4)
                            ).map((opt) => {
                              const isPicked =
                                matchedReturnOption?.slotId === opt.slotId ||
                                (!matchedReturnOption &&
                                  Math.abs(opt.etdMs - Date.parse(computedInboundEtd)) <= 20 * 60_000);
                              const dUtc = new Date(opt.etdMs);
                              const mm = [
                                'JAN',
                                'FEB',
                                'MAR',
                                'APR',
                                'MAY',
                                'JUN',
                                'JUL',
                                'AUG',
                                'SEP',
                                'OCT',
                                'NOV',
                                'DEC',
                              ][dUtc.getUTCMonth()];
                              const dd = String(dUtc.getUTCDate()).padStart(2, '0');
                              const hm = `${String(dUtc.getUTCHours()).padStart(2, '0')}:${String(
                                dUtc.getUTCMinutes()
                              ).padStart(2, '0')}Z`;
                              return (
                                <button
                                  key={opt.slotId}
                                  type="button"
                                  onClick={() => {
                                    if (onSelectReturnFlight) {
                                      onSelectReturnFlight(task.id, opt, crewRole);
                                    } else {
                                      onUpdateTurnaround(
                                        task.id,
                                        opt.turnaroundMinutes,
                                        routeStr,
                                        airac,
                                        remarks,
                                        opt.aircraftReg,
                                        crewRole
                                      );
                                    }
                                    triggerPulse(setRegPulse, regPulseTimerRef);
                                  }}
                                  className={`text-left rounded-lg border px-2.5 py-2 transition space-y-0.5 ${
                                    isPicked
                                      ? 'bg-[#006564]/35 border-[#38BDF8]/70 shadow-sm'
                                      : 'bg-[#111827] border-slate-800 hover:border-slate-600'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                                    <span className="font-bold text-white whitespace-nowrap">
                                      {isZh ? opt.dayOffsetLabelZh : opt.dayOffsetLabelEn} {dd} {mm}
                                    </span>
                                    <span className="text-[#38BDF8] font-bold whitespace-nowrap">
                                      {hm}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-1 font-mono text-[10px] text-slate-300">
                                    <span className="whitespace-nowrap">
                                      {opt.flightNumber} · {opt.aircraftReg}
                                    </span>
                                    <span
                                      className={`whitespace-nowrap ${
                                        opt.isSameDayQuickTurn
                                          ? 'text-emerald-300'
                                          : 'text-amber-300/90'
                                      }`}
                                    >
                                      {opt.isSameDayQuickTurn
                                        ? t.dispatch.returnSameTailTag
                                        : t.dispatch.returnSwapTailTag}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-slate-400">
                                    <span className="whitespace-nowrap">
                                      +{formatDurationMinutes(opt.turnaroundMinutes)}
                                    </span>
                                    {opt.isShortRestForPic && (
                                      <span className="text-amber-300/90 whitespace-nowrap">
                                        {t.dispatch.returnDhShortTag}
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            {returnFlightOptions.length > 4 ? (
                              <button
                                type="button"
                                onClick={() => setShowAllReturnSlots((prev) => !prev)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#38BDF8] hover:text-sky-200 transition whitespace-nowrap"
                              >
                                {showAllReturnSlots ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {showAllReturnSlots
                                    ? t.dispatch.collapse7dReturnBtn
                                    : `${t.dispatch.expand7dReturnBtn} (${returnFlightOptions.length})`}
                                </span>
                              </button>
                            ) : (
                              <span />
                            )}

                            <button
                              type="button"
                              onClick={() => setShowCustomTurnaround((prev) => !prev)}
                              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition whitespace-nowrap"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>{t.dispatch.customReturnTimeBtn}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Emergency Collapsible Custom UTC Time Override (Default Collapsed) */}
                      {showCustomTurnaround && (
                        <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
                          <UtcDatetimePicker
                            value={customTurnEtdInput}
                            onChange={(val) => {
                              setCustomTurnEtdInput(val);
                              const iso = utcInputToIso(val);
                              const baseMs = lockedOutboundAta
                                ? Date.parse(lockedOutboundAta)
                                : activeClockMs;
                              const nextMs = Date.parse(iso);
                              if (Number.isFinite(baseMs) && Number.isFinite(nextMs)) {
                                const turnMin = Math.max(
                                  45,
                                  Math.round((nextMs - baseMs) / 60_000)
                                );
                                onUpdateTurnaround(
                                  task.id,
                                  turnMin,
                                  routeStr,
                                  airac,
                                  remarks,
                                  legAircraftReg,
                                  crewRole
                                );
                              }
                            }}
                            ariaLabel="Custom Return ETD UTC"
                            accent="amber"
                          />
                          {[15, 30].map((step) => (
                            <button
                              key={step}
                              type="button"
                              onClick={() => {
                                const curMs = Date.parse(computedInboundEtd);
                                const baseMs = lockedOutboundAta
                                  ? Date.parse(lockedOutboundAta)
                                  : activeClockMs;
                                if (!Number.isFinite(curMs) || !Number.isFinite(baseMs)) return;
                                const nextMs = roundUpToScheduleStep(curMs + step * 60_000, 15);
                                const turnMin = Math.max(
                                  45,
                                  Math.round((nextMs - baseMs) / 60_000)
                                );
                                onUpdateTurnaround(
                                  task.id,
                                  turnMin,
                                  routeStr,
                                  airac,
                                  remarks,
                                  legAircraftReg,
                                  crewRole
                                );
                              }}
                              className="h-8 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-amber-200 whitespace-nowrap"
                            >
                              +{step}m
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <div className="rounded-xl bg-[#0B0F19] border border-amber-500/40 p-3">
                        <div className="text-[11px] text-amber-300 flex items-center justify-between">
                          <span>{isZh ? '建议登机 (ETD - 45m)' : 'Boarding (ETD - 45m)'}</span>
                          <Clock className="w-3.5 h-3.5" />
                        </div>
                        <div className="mt-1 font-mono text-sm font-bold text-amber-300">
                          {formatUtcZulu(computedSuggestedBoarding)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          <AirportLocalInline
                            isoUtc={computedSuggestedBoarding}
                            icao={task.inbound.depIcao}
                            customAirports={customAirports}
                          />
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#0B0F19] border border-[#38BDF8]/40 p-3">
                        <div className="text-[11px] text-[#38BDF8]">
                          {isZh
                            ? `回程 ETD (${task.inbound.flightNo})`
                            : `Return ETD (${task.inbound.flightNo})`}
                        </div>
                        <div className="mt-1 font-mono text-sm font-bold text-white">
                          {formatUtcZulu(computedInboundEtd)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          <AirportLocalInline
                            isoUtc={computedInboundEtd}
                            icao={task.inbound.depIcao}
                            customAirports={customAirports}
                          />
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3">
                        <div className="text-[11px] text-emerald-400 flex items-center justify-between gap-1">
                          <span>
                            {isZh
                              ? `预计返抵 (${task.inbound.arrIcao})`
                              : `Return ETA (${task.inbound.arrIcao})`}
                          </span>
                          {(matchedReturnOption?.calibrationNoteZh ||
                            returnFlightOptions[0]?.calibrationNoteZh) && (
                            <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                              {isZh
                                ? matchedReturnOption?.calibrationNoteZh ||
                                  returnFlightOptions[0]?.calibrationNoteZh
                                : matchedReturnOption?.calibrationNoteEn ||
                                  returnFlightOptions[0]?.calibrationNoteEn}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-mono text-sm font-bold text-emerald-300">
                          {formatUtcZulu(computedInboundEta)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          <AirportLocalInline
                            isoUtc={computedInboundEta}
                            icao={task.inbound.arrIcao}
                            customAirports={customAirports}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

              <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3.5 sm:p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <SlidersHorizontal className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    <span>
                      {isAirborne
                        ? t.dispatch.sectionInflightTitle
                        : t.dispatch.sectionPreflightTitle}
                    </span>
                    <span className="font-mono text-[#38BDF8] whitespace-nowrap">
                      · {activeLeg.flightNo} ({activeLeg.depIcao}→{activeLeg.arrIcao})
                    </span>
                  </div>

                  {/* Direct SimBrief Dispatch Button with Fixed UTC Date + Structured Loadsheet + Child/Parent Airframe */}
                  {(task.status === 'TURNAROUND' || task.status === 'SCHEDULED') && (() => {
                    const targetReg = legAircraftReg || activeLeg.aircraftReg || task.aircraftReg;
                    const targetAc = fleet.find(
                      (a) => a.registration.toUpperCase() === targetReg.toUpperCase()
                    );
                    const targetType = targetAc?.type || activeLeg.aircraftType || task.aircraftType;
                    const storedLs = isMultiLeg
                      ? task.outboundLoadsheet
                      : task.status === 'TURNAROUND' || isSingleInbound
                      ? task.inboundLoadsheet
                      : task.outboundLoadsheet;
                    const effectiveLs =
                      storedLs ||
                      computeLoadsheetForMission(
                        targetType,
                        estMinutes,
                        '日常客运刚需',
                        `preflight-${task.id}-${activeLeg.flightNo}-${targetType}`
                      );
                    const targetEtdUtc = isMultiLeg
                      ? activeLeg.etdUtc
                      : task.status === 'TURNAROUND'
                      ? computedInboundEtd || activeLeg.etdUtc
                      : activeLeg.etdUtc;
                    const sbRes = buildSimbriefDispatchUrl({
                      airlineIcao: profile.airlineIcao || 'CPA',
                      flightNo: activeLeg.flightNo,
                      origIcao: activeLeg.depIcao,
                      destIcao: activeLeg.arrIcao,
                      aircraftType: targetType,
                      aircraftReg: targetReg,
                      aircraftAirframeId: targetAc?.simbriefAirframeId,
                      airframesByType: profile.simbriefAirframesByType,
                      units: profile.simbriefUnits === 'LBS' ? 'LBS' : 'KGS',
                      pax: effectiveLs.paxCount,
                      cargoKg: effectiveLs.cargoKg,
                      costIndex: effectiveLs.costIndex,
                      extraFuelMin: effectiveLs.extraFuelMin,
                      extraFuelLabel: effectiveLs.extraFuelSimbriefLabel,
                      etdUtc: targetEtdUtc,
                    });
                    const afBadge =
                      sbRes.airframeSource === 'TAIL'
                        ? isZh
                          ? `子机模 ${targetReg}`
                          : `Tail ${targetReg}`
                        : sbRes.airframeSource === 'TYPE'
                        ? isZh
                          ? `机型 ${targetType}`
                          : `Type ${targetType}`
                        : isZh
                        ? '通用'
                        : 'Generic';
                    return (
                      <a
                        href={sbRes.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`${afBadge} · ${sbRes.dateParam || ''} · ${effectiveLs.paxCount} PAX · ${(
                          effectiveLs.cargoKg / 1000
                        ).toFixed(1)}T · CI ${effectiveLs.costIndex}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/45 text-[11px] font-semibold text-[#38BDF8] transition whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>{isZh ? 'SimBrief 配载' : 'SimBrief OFP'}</span>
                        <span className="font-mono text-[10px] text-sky-200/80 hidden sm:inline">
                          ({afBadge})
                        </span>
                      </a>
                    );
                  })()}
                </div>

                {/* Live ETA & ATD Correction Card (At Very Top during Cruise) */}
                {isAirborne && (
                  <div className="rounded-xl bg-[#111827] border border-emerald-500/30 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <label className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5 whitespace-nowrap">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{t.dispatch.liveEtaLabel}</span>
                      </label>
                      <span className="text-[11px] font-mono text-slate-300">
                        <span className="whitespace-nowrap">
                          {t.dispatch.destLocalPreview} ({activeLeg.arrIcao}):
                        </span>{' '}
                        <strong className="text-emerald-300">
                          <AirportLocalInline
                            isoUtc={airborneEta}
                            icao={activeLeg.arrIcao}
                            customAirports={customAirports}
                          />
                        </strong>
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <UtcDatetimePicker
                        value={etaInputUtc}
                        onChange={handleEtaInputChange}
                        ariaLabel={t.dispatch.liveEtaLabel}
                        accent="emerald"
                        className="w-full sm:w-auto justify-between"
                      />

                      <div className="grid grid-cols-4 sm:flex items-center gap-1.5">
                        {ETA_NUDGE_OPTIONS.map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() => handleNudgeEta(delta)}
                            className="h-[46px] sm:h-[46px] px-2.5 rounded-xl bg-[#0B0F19] hover:bg-emerald-500/20 border border-slate-700 hover:border-emerald-500/50 text-xs font-mono font-semibold text-slate-200 hover:text-emerald-200 transition whitespace-nowrap"
                          >
                            {delta > 0 ? `+${delta}m` : `${delta}m`}
                          </button>
                        ))}
                      </div>
                    </div>

                    {isEtaBeforeAtd && (
                      <div className="text-[11px] font-mono text-red-400">
                        {t.dispatch.etaBeforeAtdWarn}
                      </div>
                    )}

                    {/* Live Top-of-Descent (T/D ≈ ETA - 32m) Reference */}
                    {tdUtcIso && (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0F19]/80 border border-slate-800/80 text-[11px] font-mono text-slate-400">
                        <span className="font-sans text-slate-400">{t.dispatch.tdRefLabel}:</span>
                        <span className="text-slate-200">
                          <strong className="text-[#38BDF8]">{formatUtcHhMmZ(tdUtcIso)}</strong>{' '}
                          (
                          <AirportLocalInline
                            isoUtc={tdUtcIso}
                            icao={activeLeg.arrIcao}
                            customAirports={customAirports}
                          />
                          )
                        </span>
                      </div>
                    )}

                    {/* Lightweight ATD Correction Toggle */}
                    <div className="pt-2 border-t border-slate-800/80 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                        <span>
                          <span className="whitespace-nowrap">
                            ATD:{' '}
                            <strong className="text-slate-200">
                              {formatUtcZulu(airborneAtd)}
                            </strong>
                          </span>{' '}
                          ·{' '}
                          <AirportLocalInline
                            isoUtc={airborneAtd}
                            icao={activeLeg.depIcao}
                            customAirports={customAirports}
                          />
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAtdEditor((prev) => !prev)}
                          className="text-[#38BDF8] hover:underline font-sans text-xs whitespace-nowrap"
                        >
                          {showAtdEditor ? t.dispatch.hideAtdToggle : t.dispatch.adjustAtdToggle}
                        </button>
                      </div>

                      {showAtdEditor && (
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                          <UtcDatetimePicker
                            value={atdInputUtc}
                            onChange={handleAtdInputChange}
                            ariaLabel={t.dispatch.atdAdjustLabel}
                            accent="sky"
                            className="w-full sm:w-auto justify-between"
                          />
                          <button
                            type="button"
                            onClick={() => commitLiveAtdIso(getActiveClockIso(profile))}
                            className="h-[42px] px-3 rounded-xl bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/40 text-xs font-mono font-semibold text-[#38BDF8] whitespace-nowrap self-start sm:self-auto"
                          >
                            {profile.clockMode === 'SIM' ? 'NOW (SIM UTC)' : 'NOW (UTC)'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* High-Latitude Polar Track NORTH REF Reminder (Only shown when peak |lat| >= 73°) */}
                {isPolarLeg && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#38BDF8]/10 border border-[#38BDF8]/30 text-[11px] text-sky-200">
                    <Navigation2 className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                    <span>{t.dispatch.polarNorthRefAlert}</span>
                  </div>
                )}

                {/* Collapsible SimBrief OFP Briefing Drawer (Default Collapsed, Only When Present) */}
                {ofpBriefing && (
                  <div className="rounded-xl bg-[#111827] border border-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowOfpBriefing((prev) => !prev)}
                      className="w-full px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-left text-xs hover:bg-slate-800/60 transition"
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {showOfpBriefing ? (
                          <ChevronDown className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        )}
                        <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="font-semibold text-slate-200">
                          {t.dispatch.ofpBriefingLabel}
                        </span>
                        {ofpSummaryChips.length > 0 && (
                          <span className="font-mono text-[11px] text-[#38BDF8]">
                            · {ofpSummaryChips.join(' · ')}
                          </span>
                        )}
                      </div>
                    </button>

                    {showOfpBriefing && (
                      <div className="px-3 pb-3 pt-1.5 border-t border-slate-800/80 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {(ofpBriefing.originRwy || ofpBriefing.destRwy) && (
                            <div className="rounded-lg bg-[#0B0F19] border border-slate-800 px-3 py-2">
                              <div className="text-[10px] text-slate-500">
                                {t.dispatch.ofpRunways}
                              </div>
                              <div className="font-mono text-xs font-bold text-white mt-0.5">
                                {activeLeg.depIcao} RWY {ofpBriefing.originRwy || '--'} →{' '}
                                {activeLeg.arrIcao} RWY {ofpBriefing.destRwy || '--'}
                              </div>
                            </div>
                          )}

                          {(ofpBriefing.cruiseFl || ofpBriefing.stepClimbs) && (
                            <div className="rounded-lg bg-[#0B0F19] border border-slate-800 px-3 py-2">
                              <div className="text-[10px] text-slate-500">
                                {t.dispatch.ofpCruiseSteps}
                              </div>
                              <div className="font-mono text-xs text-emerald-300 mt-0.5 break-all">
                                {ofpBriefing.cruiseFl || '--'}
                                {ofpBriefing.stepClimbs ? ` · ${ofpBriefing.stepClimbs}` : ''}
                              </div>
                            </div>
                          )}

                          {(ofpBriefing.costIndex ||
                            ofpBriefing.avgWindComp ||
                            ofpBriefing.airDistNm) && (
                            <div className="rounded-lg bg-[#0B0F19] border border-slate-800 px-3 py-2">
                              <div className="text-[10px] text-slate-500">
                                {t.dispatch.ofpPerfWind}
                              </div>
                              <div className="font-mono text-xs text-slate-200 mt-0.5 flex flex-wrap gap-x-2">
                                {ofpBriefing.costIndex && (
                                  <span>CI {ofpBriefing.costIndex}</span>
                                )}
                                {ofpBriefing.avgWindComp && (
                                  <span className="text-[#38BDF8]">
                                    {ofpBriefing.avgWindComp}
                                  </span>
                                )}
                                {ofpBriefing.airDistNm && (
                                  <span>{ofpBriefing.airDistNm} NM</span>
                                )}
                              </div>
                            </div>
                          )}

                          {(ofpBriefing.blockFuel || ofpBriefing.zfw || ofpBriefing.tow) && (
                            <div className="rounded-lg bg-[#0B0F19] border border-slate-800 px-3 py-2">
                              <div className="text-[10px] text-slate-500">
                                {t.dispatch.ofpFuelWeights}
                              </div>
                              <div className="font-mono text-xs text-amber-200 mt-0.5 flex flex-wrap gap-x-2">
                                {ofpBriefing.blockFuel && (
                                  <span>BLK {ofpBriefing.blockFuel}</span>
                                )}
                                {ofpBriefing.zfw && <span>ZFW {ofpBriefing.zfw}</span>}
                                {ofpBriefing.tow && <span>TOW {ofpBriefing.tow}</span>}
                              </div>
                            </div>
                          )}
                        </div>

                        {(ofpBriefing.originMetar ||
                          ofpBriefing.destMetar ||
                          ofpBriefing.altnMetar) && (
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                              {t.dispatch.ofpMetarTitle}
                            </div>
                            {[
                              { key: 'orig', label: activeLeg.depIcao, text: ofpBriefing.originMetar },
                              { key: 'dest', label: activeLeg.arrIcao, text: ofpBriefing.destMetar },
                              {
                                key: 'altn',
                                label: activeLeg.altnIcao || 'ALTN',
                                text: ofpBriefing.altnMetar,
                              },
                            ]
                              .filter((m) => Boolean(m.text))
                              .map((m) => (
                                <div
                                  key={m.key}
                                  className="rounded-lg bg-[#0B0F19] border border-slate-800 px-2.5 py-1.5 flex items-start justify-between gap-2"
                                >
                                  <div className="font-mono text-[11px] leading-relaxed text-slate-300 break-words min-w-0">
                                    <span className="text-[#38BDF8] font-bold mr-1.5">
                                      {m.label}
                                    </span>
                                    <span>{m.text}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => copyMetarText(m.key, m.text!)}
                                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white shrink-0 transition"
                                    title={t.dispatch.copyRouteBtn}
                                  >
                                    {copiedMetarKey === m.key ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Primary Controls: Compact Flight No + Aircraft Reg + Crew Role */}
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        {t.dispatch.activeFlightNoLabel}
                      </label>
                      <input
                        type="text"
                        value={legFlightNo}
                        onChange={(e) => setLegFlightNo(e.target.value.toUpperCase())}
                        onBlur={handleCommitFlightNo}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCommitFlightNo();
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        placeholder="CX809"
                        className={`w-full h-9 rounded-lg bg-[#111827] border px-3 font-mono text-[14px] sm:text-xs font-bold text-white uppercase focus:outline-none ${
                          activeFlightNoWarnings.some((w) => w.severity === 'conflict')
                            ? 'border-amber-500/70 focus:border-amber-400'
                            : 'border-slate-700 focus:border-[#38BDF8]'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        {t.dispatch.activeAircraftLabel}
                      </label>
                      <select
                        value={legAircraftReg}
                        onChange={(e) => handleChangeLegAircraftReg(e.target.value)}
                        className="w-full h-9 rounded-lg bg-[#111827] border border-slate-700 px-3 font-sans text-[14px] sm:text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                      >
                        {fleet.map((ac) => (
                          <option key={ac.registration} value={ac.registration}>
                            {ac.registration} ({ac.type}) · @{ac.currentLocation}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        {isZh ? '执飞角色 (工时统计)' : 'Crew Role'}
                      </label>
                      <select
                        value={crewRole}
                        onChange={(e) => handleChangeCrewRole(e.target.value as CrewRole)}
                        className="w-full h-9 rounded-lg bg-[#111827] border border-slate-700 px-3 font-sans text-[14px] sm:text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                      >
                        <option value="PIC">
                          {isZh ? 'PIC 主驾执飞 (计入工时)' : 'PIC (Counts Hours)'}
                        </option>
                        <option value="DEADHEAD">
                          {isZh ? 'DEADHEAD 乘机/备用 (不计工时)' : 'DEADHEAD (No Hours)'}
                        </option>
                      </select>
                    </div>
                  </div>

                  {activeFlightNoWarnings.length > 0 && (
                    <div className="space-y-1">
                      {activeFlightNoWarnings.map((w) => {
                        const isInfo = w.severity === 'same_route_info';
                        return (
                          <div
                            key={`${w.flightNo}-${w.kind}-${w.severity}`}
                            role={isInfo ? 'status' : 'alert'}
                            className={`rounded-lg px-2.5 py-1.5 flex items-start gap-1.5 text-[11px] leading-snug border ${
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
                            <span>{formatActiveGuardText(w)}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Route String: Read-First Compact Monospace Box + Edit-on-Demand */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] text-slate-400">
                      {isZh ? '当次实际航路字符串 (Route String)' : 'Route String'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      {routeStr.trim() && (
                        <button
                          type="button"
                          onClick={copyActiveRoute}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-sans text-slate-300 transition whitespace-nowrap"
                        >
                          {copiedRoute ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span className="text-emerald-300">{t.dispatch.copiedShort}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>{t.dispatch.copyRouteBtn}</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (editingRoute) {
                            persistTextEditsOnBlur();
                            setEditingRoute(false);
                          } else {
                            setEditingRoute(true);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-sans transition whitespace-nowrap ${
                          editingRoute
                            ? 'bg-[#006564] text-white font-semibold'
                            : 'bg-slate-800 hover:bg-slate-700 text-[#38BDF8]'
                        }`}
                      >
                        {editingRoute ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>{t.dispatch.doneEditRouteBtn}</span>
                          </>
                        ) : (
                          <>
                            <Pencil className="w-3 h-3" />
                            <span>{t.dispatch.editRouteBtn}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {editingRoute ? (
                    <textarea
                      rows={3}
                      autoFocus
                      value={routeStr}
                      onChange={(e) => setRouteStr(e.target.value.toUpperCase())}
                      onBlur={persistTextEditsOnBlur}
                      placeholder={`${activeLeg.depIcao} ... ${activeLeg.arrIcao}`}
                      className="w-full rounded-lg bg-[#111827] border border-[#38BDF8]/50 px-3 py-2 text-[13px] font-mono leading-relaxed text-white resize-y focus:outline-none"
                    />
                  ) : (
                    <div className="rounded-lg bg-[#111827] border border-slate-800 px-3 py-2 text-[12px] leading-relaxed text-slate-200">
                      {routeStr.trim() ? (
                        <RouteTokenDisplay routeString={routeStr} />
                      ) : (
                        <span className="text-slate-500 font-sans text-xs">
                          {t.dispatch.routeEmptyHint}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Remarks: Compact Proportional Font (rows={2}, leading-snug) */}
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    {isZh ? '执飞备注 (油量/风向/跑道)' : 'Remarks'}
                  </label>
                  <textarea
                    rows={2}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    onBlur={persistTextEditsOnBlur}
                    placeholder="FL350, BLOCK 56.7T"
                    className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 font-sans text-[13px] sm:text-xs leading-snug text-slate-200 resize-y focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>

                {/* Collapsible Flight Plan Importer (Collapsed in Cruise; Expanded in Pre-flight) */}
                <div className="pt-1 space-y-2">
                  {isAirborne && (
                    <button
                      type="button"
                      onClick={() => setShowInflightImporter((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-700/80 text-[11px] text-slate-300 transition"
                    >
                      <FileUp className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                      <span>
                        {showInflightImporter
                          ? t.dispatch.hidePlanImport
                          : t.dispatch.togglePlanImport}
                      </span>
                      {showInflightImporter ? (
                        <ChevronUp className="w-3 h-3 text-slate-500" />
                      ) : (
                        <ChevronDown className="w-3 h-3 text-slate-500" />
                      )}
                    </button>
                  )}

                  {(!isAirborne || showInflightImporter) && (
                    <FlightPlanDropzone
                      compact
                      simbriefUsername={profile.simbriefUsername}
                      onSaveSimbriefUsername={onSaveSimbriefUsername}
                      onParsed={handleParsedPlanForLeg}
                    />
                  )}
                </div>
              </div>

              {/* ----------------------------------------------------------------- */}
              {/* BLOCK 2: LANDING & ARCHIVE (or DEPARTURE RELEASE)                 */}
              {/* ----------------------------------------------------------------- */}
              <div
                ref={landingSectionRef}
                className={`rounded-xl border p-3.5 sm:p-4 space-y-3 ${
                  isAirborne
                    ? task.status === 'INBOUND'
                      ? 'bg-emerald-500/[0.04] border-emerald-500/35'
                      : 'bg-amber-500/[0.04] border-amber-500/35'
                    : 'bg-[#0B0F19] border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    {isAirborne ? (
                      <PlaneLanding className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <Radio className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    )}
                    <span>
                      {isAirborne
                        ? t.dispatch.sectionLandingTitle
                        : t.dispatch.sectionDepartTitle}
                    </span>
                  </div>
                  {isAirborne && (
                    <span className="text-[11px] text-slate-400">
                      {t.dispatch.sectionLandingNote}
                    </span>
                  )}
                </div>

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                    <label className="text-xs text-slate-300 font-medium whitespace-nowrap">
                      {task.status === 'SCHEDULED' || task.status === 'TURNAROUND'
                        ? 'ATD (UTC):'
                        : isZh
                        ? '实际落地 ATA (UTC):'
                        : 'Actual ATA (UTC):'}
                    </label>
                    <UtcDatetimePicker
                      value={timeInputUtc}
                      onChange={(val) => {
                        setTimeInputUtc(val);
                        if (isAirborne) setAtaUserEdited(true);
                      }}
                      ariaLabel="Actual Timestamp UTC"
                      accent={isAirborne ? 'amber' : 'sky'}
                      className="w-full sm:w-auto justify-between"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTimeInputUtc(isoToUtcInput(getActiveClockIso(profile)));
                          if (isAirborne) setAtaUserEdited(true);
                        }}
                        className="h-8 px-2.5 rounded-lg bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/40 text-[11px] font-mono font-semibold text-[#38BDF8] whitespace-nowrap"
                      >
                        {profile.clockMode === 'SIM' ? 'NOW (SIM UTC)' : 'NOW (UTC)'}
                      </button>
                      {isAirborne && airborneEta && (
                        <button
                          type="button"
                          onClick={() => {
                            setTimeInputUtc(isoToUtcInput(airborneEta));
                            setAtaUserEdited(false);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] font-mono text-emerald-300 whitespace-nowrap"
                        >
                          {t.dispatch.useCurrentEtaBtn}
                        </button>
                      )}
                      {profile.clockMode === 'SIM' && (
                        <button
                          type="button"
                          onClick={() => {
                            setTimeInputUtc(isoToUtcInput(new Date().toISOString()));
                            if (isAirborne) setAtaUserEdited(true);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300 whitespace-nowrap"
                        >
                          {isZh ? '现实UTC' : 'Real UTC'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {task.status === 'SCHEDULED' && !isSingleInbound && (
                      <button
                        type="button"
                        onClick={() =>
                          onDepartOutbound(
                            task.id,
                            utcInputToIso(timeInputUtc),
                            routeStr,
                            airac,
                            remarks,
                            crewRole,
                            legAircraftReg
                          )
                        }
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40"
                      >
                        <PlaneTakeoff className="w-4 h-4" />
                        <span>{isZh ? '推出起飞' : 'Depart Outbound'}</span>
                      </button>
                    )}

                    {task.status === 'SCHEDULED' && isSingleInbound && (
                      <button
                        type="button"
                        onClick={() =>
                          onDepartInbound(
                            task.id,
                            utcInputToIso(timeInputUtc),
                            routeStr,
                            airac,
                            remarks,
                            legAircraftReg,
                            crewRole
                          )
                        }
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40"
                      >
                        <PlaneTakeoff className="w-4 h-4" />
                        <span>{isZh ? '外站起飞返程' : 'Depart Return'}</span>
                      </button>
                    )}

                    {task.status === 'OUTBOUND' && (
                      <button
                        type="button"
                        onClick={() =>
                          onLandOutbound(
                            task.id,
                            utcInputToIso(timeInputUtc),
                            routeStr,
                            airac,
                            remarks,
                            crewRole,
                            legAircraftReg
                          )
                        }
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20"
                      >
                        <PlaneLanding className="w-4 h-4" />
                        <span>
                          {task.tripType === 'ROUND_TRIP'
                            ? isZh
                              ? `确认落地 · ${activeLeg.arrIcao}`
                              : `Land · ${activeLeg.arrIcao}`
                            : isZh
                            ? '确认落地'
                            : 'Confirm Landing'}
                        </span>
                      </button>
                    )}

                    {task.status === 'TURNAROUND' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onTerminateAtOutstation(task.id)}
                          className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                        >
                          {isZh ? '在此站结束任务' : 'End Here'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onDepartInbound(
                              task.id,
                              utcInputToIso(timeInputUtc),
                              routeStr,
                              airac,
                              remarks,
                              legAircraftReg,
                              crewRole
                            )
                          }
                          className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40"
                        >
                          <PlaneTakeoff className="w-4 h-4" />
                          <span>{isZh ? '回程推出起飞' : 'Depart Return'}</span>
                        </button>
                      </>
                    )}

                    {task.status === 'INBOUND' && (
                      <button
                        type="button"
                        onClick={() =>
                          onLandInbound(
                            task.id,
                            utcInputToIso(timeInputUtc),
                            routeStr,
                            airac,
                            remarks,
                            legAircraftReg,
                            crewRole
                          )
                        }
                        className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{isZh ? '确认落地' : 'Confirm Landing'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isAirborne && airborneAtd && (
                  <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 border-t border-slate-800/60">
                    <span className="whitespace-nowrap">
                      ATD <strong className="text-[#38BDF8]">{formatUtcZulu(airborneAtd)}</strong>
                    </span>
                    <span>→</span>
                    <span>
                      <span className="whitespace-nowrap">
                        ATA{' '}
                        <strong className="text-amber-300">
                          {formatUtcZulu(previewAtaIso)}
                        </strong>
                      </span>{' '}
                      (
                      <AirportLocalInline
                        isoUtc={previewAtaIso}
                        icao={activeLeg.arrIcao}
                        customAirports={customAirports}
                      />
                      )
                    </span>
                    <span>·</span>
                    <span className="whitespace-nowrap">
                      {isZh ? '归档空中耗时:' : 'Logged Time:'}{' '}
                      <strong className="text-emerald-400">
                        {formatDurationMinutes(diffMinutesUtc(airborneAtd, previewAtaIso))}
                      </strong>
                    </span>
                    {isEndBeforeStartUtc(airborneAtd, previewAtaIso) && (
                      <span className="text-red-400">
                        {isZh ? '（提示：ATA 早于 ATD，请检查跨日）' : '(ATA before ATD)'}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* ----------------------------------------------------------------- */}
              {/* BLOCK 3: FOLDED PRIOR COMPLETED LEG + QUIET FOOTER (UNDO) */}
              {/* ----------------------------------------------------------------- */}
              {hasCompletedPriorOutbound && task.outbound && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowPriorOutbound((prev) => !prev)}
                    className="w-full flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#0B0F19] hover:bg-slate-900 border border-slate-800 text-left text-xs transition"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-slate-300">
                      {showPriorOutbound ? (
                        <ChevronDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                      <span className="font-sans text-emerald-300 font-medium">
                        {t.dispatch.completedOutboundSummary}：
                      </span>
                      <span className="text-white font-semibold whitespace-nowrap">
                        {task.outbound.flightNo} {task.outbound.depIcao}→{task.outbound.arrIcao}
                      </span>
                      <span className="text-slate-400 whitespace-nowrap">
                        · {task.outbound.aircraftReg || task.aircraftReg}
                      </span>
                      <span className="text-emerald-400 whitespace-nowrap">
                        · {formatDurationMinutes(task.outbound.flightMinutes)}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 font-sans whitespace-nowrap">
                      {showPriorOutbound
                        ? t.dispatch.clickToCollapseLeg
                        : t.dispatch.clickToExpandLeg}
                    </span>
                  </button>

                  {showPriorOutbound && (
                    <LegSummaryBox
                      title="OUTBOUND LEG"
                      leg={{
                        ...task.outbound,
                        aircraftReg: task.outbound.aircraftReg || task.aircraftReg,
                      }}
                      isActive={false}
                      isDone={true}
                      customAirports={customAirports}
                    />
                  )}
                </div>
              )}

              {/* Quiet Secondary Footer Row: Safe Bottom Undo Step */}
              {(task.status === 'OUTBOUND' ||
                task.status === 'TURNAROUND' ||
                task.status === 'INBOUND') && (
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800/70">
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          isZh
                            ? `确定将 ${displayReg} 回退到上一阶段吗？`
                            : `Revert ${displayReg} to previous stage?`
                        )
                      ) {
                        onRevertStep(task.id);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-transparent hover:bg-amber-500/10 border border-slate-800 hover:border-amber-500/40 text-[11px] text-slate-400 hover:text-amber-300 transition whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{isZh ? '回退上一步' : 'Undo Step'}</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            /* COMPLETED TASK DETAILS */
            <div
              className={`grid grid-cols-1 ${
                task.outbound && task.inbound ? 'lg:grid-cols-2' : ''
              } gap-3`}
            >
              {task.outbound && (
                <LegSummaryBox
                  title="OUTBOUND LEG"
                  leg={{
                    ...task.outbound,
                    aircraftReg: task.outbound.aircraftReg || task.aircraftReg,
                  }}
                  isActive={false}
                  isDone={Boolean(task.outbound.ataUtc)}
                  customAirports={customAirports}
                />
              )}
              {task.inbound && (
                <LegSummaryBox
                  title="INBOUND LEG"
                  leg={{
                    ...task.inbound,
                    aircraftReg: task.inbound.aircraftReg || task.aircraftReg,
                  }}
                  isActive={false}
                  isDone={Boolean(task.inbound.ataUtc)}
                  customAirports={customAirports}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const LegSummaryBox: React.FC<{
  title: string;
  leg: DispatchLegPlan;
  isActive: boolean;
  isDone: boolean;
  customAirports: Record<string, AirportMeta>;
}> = ({ title, leg, isActive, isDone, customAirports }) => {
  const [copiedKey, setCopiedKey] = useState<'flight' | 'route' | null>(null);
  const depMeta = resolveAirportMeta(leg.depIcao, customAirports);
  const arrMeta = resolveAirportMeta(leg.arrIcao, customAirports);

  const depTime = leg.atdUtc || leg.etdUtc;
  const arrTime = leg.ataUtc || leg.etaUtc;

  const copyText = async (key: 'flight' | 'route', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className={`rounded-xl p-3.5 border transition ${
        isActive
          ? 'bg-[#182235]/65 border-[#38BDF8]/45'
          : isDone
          ? 'bg-[#0B0F19]/80 border-emerald-500/30'
          : 'bg-[#0B0F19]/40 border-slate-800/80 opacity-85'
      }`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
          {title} {leg.aircraftReg ? `· ${leg.aircraftReg}` : ''}
        </span>
        <div className="flex items-center gap-2">
          {isDone && (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
              <CheckCircle2 className="w-3 h-3" />
              {formatDurationMinutes(leg.flightMinutes)}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-mono text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-1.5">
            <span>{leg.depIcao}</span>
            <span className="text-xs font-normal text-slate-400 whitespace-nowrap">
              ({depMeta.city})
            </span>
          </div>
          <div className="font-mono text-xs text-[#38BDF8] mt-0.5 whitespace-nowrap">
            {leg.atdUtc ? 'ATD ' : 'ETD '}
            {formatUtcZulu(depTime)}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            <AirportLocalInline
              isoUtc={depTime}
              icao={leg.depIcao}
              customAirports={customAirports}
            />
          </div>
        </div>

        <div className="flex flex-col items-center px-2 shrink-0">
          <button
            type="button"
            onClick={() => copyText('flight', leg.flightNo)}
            className="inline-flex items-center gap-1 font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#006564]/40 hover:bg-[#006564] text-[#38BDF8] border border-[#006564] transition whitespace-nowrap"
          >
            <span>{leg.flightNo}</span>
            {copiedKey === 'flight' ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-2.5 h-2.5 opacity-75" />
            )}
          </button>
          <ArrowRight className="w-4 h-4 text-slate-500 my-1" />
        </div>

        <div className="text-right">
          <div className="font-mono text-base sm:text-lg font-bold text-white flex flex-wrap items-center justify-end gap-1.5">
            <span className="text-xs font-normal text-slate-400 whitespace-nowrap">
              ({arrMeta.city})
            </span>
            <span>{leg.arrIcao}</span>
          </div>
          <div className="font-mono text-xs text-emerald-400 mt-0.5 whitespace-nowrap">
            {leg.ataUtc ? 'ATA ' : 'ETA '}
            {formatUtcZulu(arrTime)}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            <AirportLocalInline
              isoUtc={arrTime}
              icao={leg.arrIcao}
              customAirports={customAirports}
            />
          </div>
        </div>
      </div>

      {leg.routeString && (
        <div className="mt-3 pt-2.5 border-t border-slate-800/80">
          <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase font-mono mb-1">
            <span>ROUTE STRING</span>
            <button
              type="button"
              onClick={() => copyText('route', leg.routeString)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 normal-case transition"
            >
              {copiedKey === 'route' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span className="text-emerald-300">已复制</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>复制</span>
                </>
              )}
            </button>
          </div>
          <div className="text-[12px] leading-relaxed text-slate-200 bg-[#0B0F19] px-2.5 py-2 rounded border border-slate-800">
            <RouteTokenDisplay routeString={leg.routeString} />
          </div>
        </div>
      )}
    </div>
  );
};

export const DispatchView: React.FC<DispatchViewProps> = ({
  profile,
  fleet,
  dispatches,
  logs,
  routes,
  timetable,
  liveTelemetry,
  customAirports,
  onOpenNewDispatch,
  onOpenOccModal,
  onOpenFidsModal,
  onScheduleReturnLeg,
  onGoToRoutes,
  onSaveSimbriefUsername,
  onMapSelectRouteForLogbook,
  onMapSelectBlueprintRoute,
  onMapSelectAirportDepartures,
  onMapSelectAirportArrivals,
  onMapSelectAirportInRoutes,
  onInspectAircraft,
  onDepartOutbound,
  onLandOutbound,
  onUpdateActiveLeg,
  onUpdateTurnaround,
  onSelectReturnFlight,
  onDepartInbound,
  onLandInbound,
  onRevertStep,
  onTerminateAtOutstation,
  onDeleteTask,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const [filterMode, setFilterMode] = useState<'ACTIVE' | 'COMPLETED'>('ACTIVE');

  const activeTasks = dispatches.filter((d) => d.status !== 'COMPLETED');
  const completedTasks = dispatches.filter((d) => d.status === 'COMPLETED');
  const operatingTasks = activeTasks.filter(
    (d) => d.status === 'OUTBOUND' || d.status === 'INBOUND' || d.status === 'TURNAROUND'
  );
  const scheduledQueueTasks = activeTasks
    .filter((d) => d.status === 'SCHEDULED')
    .sort((a, b) => {
      const aEtd = new Date(a.outbound?.etdUtc || a.inbound?.etdUtc || a.createdAtUtc).getTime();
      const bEtd = new Date(b.outbound?.etdUtc || b.inbound?.etdUtc || b.createdAtUtc).getTime();
      return aEtd - bEtd;
    });
  const turnaroundCount = activeTasks.filter((d) => d.status === 'TURNAROUND').length;
  const airborneCount = activeTasks.filter(
    (d) => d.status === 'OUTBOUND' || d.status === 'INBOUND'
  ).length;
  const scheduledCount = scheduledQueueTasks.length;
  const livingEnabled = profile.livingFleetEnabled !== false;

  const displayedTasks =
    filterMode === 'ACTIVE' ? [...operatingTasks, ...scheduledQueueTasks] : completedTasks;
  const ftlOverview = React.useMemo(
    () => computeFtlSummary(logs, fleet, dispatches, profile, 'STRICT', routes),
    [logs, fleet, dispatches, profile, routes]
  );

  const getEstMinutes = (task: DispatchTask) => {
    const found = routes.find((r) => r.id === task.routeId);
    return found?.estMinutes || 360;
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header & Primary Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-2xl font-bold text-white tracking-tight">
            {t.dispatch.title}
          </h1>
          {/* 1-Line Compact KPI Summary Strip */}
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-slate-400">
            <span>
              {isZh ? '执飞中' : 'Airborne'}{' '}
              <strong className="text-emerald-400">{airborneCount}</strong>
            </span>
            <span>·</span>
            <span>
              {isZh ? '过站' : 'Turn'}{' '}
              <strong className="text-amber-300">{turnaroundCount}</strong>
            </span>
            <span>·</span>
            <span>
              {isZh ? '待飞' : 'Sched'}{' '}
              <strong className="text-[#38BDF8]">{scheduledCount}</strong>
            </span>
            <span>·</span>
            <span>
              {isZh ? '已归档' : 'Done'}{' '}
              <strong className="text-slate-200">{completedTasks.length}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onGoToRoutes}
            className="hidden lg:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition"
          >
            <Compass className="w-4 h-4 text-[#38BDF8]" />
            <span>{t.dispatch.pickFromRoutes}</span>
          </button>
          <button
            onClick={onOpenOccModal}
            className="flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/50 text-xs font-semibold text-[#38BDF8] shadow-lg shadow-[#38BDF8]/10 transition whitespace-nowrap"
          >
            <Briefcase className="w-4 h-4" />
            <span>{t.dispatch.occMissionsBtn}</span>
          </button>
          {livingEnabled && onOpenFidsModal && (
            <button
              onClick={onOpenFidsModal}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition whitespace-nowrap"
            >
              <Tv className="w-4 h-4 text-[#38BDF8]" />
              <span>{t.dispatch.fidsBtn}</span>
            </button>
          )}
          <button
            onClick={onOpenNewDispatch}
            className="flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/30 text-xs font-semibold text-white shadow-lg shadow-[#006564]/25 transition whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{t.dispatch.newDispatch}</span>
          </button>
        </div>
      </div>

      {/* Filter Toggle */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2.5">
        <button
          onClick={() => setFilterMode('ACTIVE')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
            filterMode === 'ACTIVE'
              ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/40'
              : 'bg-[#111827] text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          {t.dispatch.tabActive} ({activeTasks.length})
        </button>
        <button
          onClick={() => setFilterMode('COMPLETED')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
            filterMode === 'COMPLETED'
              ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/40'
              : 'bg-[#111827] text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          {t.dispatch.tabCompleted} ({completedTasks.length})
        </button>
      </div>

      {/* HERO STATUS CARD & TASK LIST */}
      {displayedTasks.length === 0 ? (
        <div className="rounded-2xl bg-[#111827]/90 border border-dashed border-slate-700/80 p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-[#006564]/25 border border-[#006564]/60 flex items-center justify-center mx-auto text-[#38BDF8]">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h3 className="text-sm font-semibold text-white">
              {filterMode === 'ACTIVE'
                ? t.dispatch.emptyActiveTitle
                : t.dispatch.emptyCompletedTitle}
            </h3>
            <p className="text-xs text-slate-400">
              {filterMode === 'ACTIVE'
                ? t.dispatch.emptyActiveDesc
                : t.dispatch.emptyCompletedDesc}
            </p>
          </div>
          {filterMode === 'ACTIVE' && (
            <div className="space-y-3 pt-1">
              {/* Compact Pilot FTL Readiness Strip */}
              <div className="max-w-lg mx-auto rounded-xl bg-[#0B0F19] border border-slate-800 px-3.5 py-2.5 text-left space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <ShieldCheck
                      className={`w-3.5 h-3.5 ${
                        ftlOverview.isRestedForLongHaul ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    />
                    <span>{t.occ.restElapsedLabel}:</span>
                    <strong
                      className={
                        ftlOverview.isRestedForLongHaul ? 'text-emerald-300' : 'text-amber-300'
                      }
                    >
                      {ftlOverview.restMinutes !== null
                        ? formatDurationMinutes(ftlOverview.restMinutes)
                        : t.occ.fullRest}
                    </strong>
                  </span>
                  <span className="text-slate-400">
                    {t.occ.rolling28d}:{' '}
                    <strong className="text-[#38BDF8]">
                      {formatDurationMinutes(ftlOverview.rolling28dMinutes)}
                    </strong>{' '}
                    / 100h ({ftlOverview.monthlyQuotaPct}%)
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#38BDF8]"
                    style={{ width: `${Math.max(2, ftlOverview.monthlyQuotaPct)}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  onClick={onOpenOccModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 text-xs font-semibold text-[#38BDF8] border border-[#38BDF8]/50 transition"
                >
                  <Briefcase className="w-4 h-4" />
                  <span>{t.dispatch.occRequestEmptyBtn}</span>
                </button>
                <button
                  onClick={onOpenNewDispatch}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t.dispatch.dispatchNowBtn}</span>
                </button>
                <button
                  onClick={onGoToRoutes}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition"
                >
                  <Compass className="w-4 h-4 text-[#38BDF8]" />
                  <span>{t.dispatch.browseRoutesBtn}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filterMode === 'ACTIVE' && operatingTasks.length > 0 && scheduledQueueTasks.length > 0 ? (
            <>
              {operatingTasks.map((task, idx) => (
                <DispatchTaskCard
                  key={task.id}
                  task={task}
                  allTasks={dispatches}
                  logs={logs}
                  timetable={timetable}
                  liveTelemetry={liveTelemetry}
                  isHero={idx === 0}
                  profile={profile}
                  fleet={fleet}
                  routes={routes}
                  estMinutes={getEstMinutes(task)}
                  customAirports={customAirports}
                  onSaveSimbriefUsername={onSaveSimbriefUsername}
                  onScheduleReturnLeg={onScheduleReturnLeg}
                  onDepartOutbound={onDepartOutbound}
                  onLandOutbound={onLandOutbound}
                  onUpdateActiveLeg={onUpdateActiveLeg}
                  onUpdateTurnaround={onUpdateTurnaround}
                  onSelectReturnFlight={onSelectReturnFlight}
                  onDepartInbound={onDepartInbound}
                  onLandInbound={onLandInbound}
                  onRevertStep={onRevertStep}
                  onTerminateAtOutstation={onTerminateAtOutstation}
                  onDeleteTask={onDeleteTask}
                />
              ))}

              <div className="pt-2 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-300 px-1">
                  <span className="w-2 h-2 rounded-full bg-violet-400" />
                  <span>
                    {t.dispatch.scheduledQueueTitle} ({scheduledQueueTasks.length})
                  </span>
                </div>
                {scheduledQueueTasks.map((task) => (
                  <DispatchTaskCard
                    key={task.id}
                    task={task}
                    allTasks={dispatches}
                    logs={logs}
                    timetable={timetable}
                    liveTelemetry={null}
                    isHero={false}
                    profile={profile}
                    fleet={fleet}
                    routes={routes}
                    estMinutes={getEstMinutes(task)}
                    customAirports={customAirports}
                    onSaveSimbriefUsername={onSaveSimbriefUsername}
                    onScheduleReturnLeg={onScheduleReturnLeg}
                    onDepartOutbound={onDepartOutbound}
                    onLandOutbound={onLandOutbound}
                    onUpdateActiveLeg={onUpdateActiveLeg}
                    onUpdateTurnaround={onUpdateTurnaround}
                    onSelectReturnFlight={onSelectReturnFlight}
                    onDepartInbound={onDepartInbound}
                    onLandInbound={onLandInbound}
                    onRevertStep={onRevertStep}
                    onTerminateAtOutstation={onTerminateAtOutstation}
                    onDeleteTask={onDeleteTask}
                  />
                ))}
              </div>
            </>
          ) : (
            displayedTasks.map((task, idx) => (
              <DispatchTaskCard
                key={task.id}
                task={task}
                allTasks={dispatches}
                logs={logs}
                timetable={timetable}
                liveTelemetry={idx === 0 ? liveTelemetry : null}
                isHero={idx === 0}
                profile={profile}
                fleet={fleet}
                routes={routes}
                estMinutes={getEstMinutes(task)}
                customAirports={customAirports}
                onSaveSimbriefUsername={onSaveSimbriefUsername}
                onScheduleReturnLeg={onScheduleReturnLeg}
                onDepartOutbound={onDepartOutbound}
                onLandOutbound={onLandOutbound}
                onUpdateActiveLeg={onUpdateActiveLeg}
                onUpdateTurnaround={onUpdateTurnaround}
                onSelectReturnFlight={onSelectReturnFlight}
                onDepartInbound={onDepartInbound}
                onLandInbound={onLandInbound}
                onRevertStep={onRevertStep}
                onTerminateAtOutstation={onTerminateAtOutstation}
                onDeleteTask={onDeleteTask}
              />
            ))
          )}
        </div>
      )}

      {/* Global Flight Map Overview (Collapsible & Remembered, defaults collapsed on mobile <768px) */}
      <GlobalRouteMap
        profile={profile}
        fleet={fleet}
        logs={logs}
        dispatches={dispatches}
        routes={routes}
        customAirports={customAirports}
        onSelectRouteForLogbook={onMapSelectRouteForLogbook}
        onSelectBlueprintRoute={onMapSelectBlueprintRoute}
        onSelectAirportDepartures={onMapSelectAirportDepartures}
        onSelectAirportArrivals={onMapSelectAirportArrivals}
        onSelectAirportInRoutes={onMapSelectAirportInRoutes}
        onInspectAircraft={onInspectAircraft}
      />
    </div>
  );
};
