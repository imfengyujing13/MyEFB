import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  MapPin,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Radio,
  RotateCcw,
  Trash2,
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
  PilotProfile,
  RoutePair,
} from '../types/efb';
import { ParsedFlightPlan } from '../utils/flightPlanParser';
import {
  addMinutesUtc,
  diffMinutesUtc,
  formatAirportLocal,
  formatDurationMinutes,
  formatUtcZulu,
  getActiveClockDate,
  getActiveClockIso,
  isEndBeforeStartUtc,
  isoToUtcInput,
  resolveAirportMeta,
  utcInputToIso,
} from '../utils/timeUtils';
import { FlightPlanDropzone } from './FlightPlanDropzone';
import { GlobalRouteMap } from './GlobalRouteMap';
import { RouteTokenDisplay } from './RouteTokenDisplay';

interface DispatchViewProps {
  profile: PilotProfile;
  fleet: Aircraft[];
  dispatches: DispatchTask[];
  logs: FlightLogEntry[];
  routes: RoutePair[];
  customAirports: Record<string, AirportMeta>;
  onOpenNewDispatch: () => void;
  onScheduleReturnLeg: (completedTask: DispatchTask) => void;
  onGoToRoutes: () => void;
  onSaveSimbriefUsername: (username: string) => void;
  onMapSelectRouteForLogbook: (icaoA: string, icaoB: string) => void;
  onMapSelectBlueprintRoute: (destIcao: string) => void;
  onMapSelectAirportDepartures: (icao: string) => void;
  onMapSelectAirportArrivals: (icao: string) => void;
  onMapSelectAirportInRoutes: (icao: string) => void;
  onDepartOutbound: (
    taskId: string,
    atdIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    crewRole: CrewRole
  ) => void;
  onLandOutbound: (
    taskId: string,
    ataIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    crewRole: CrewRole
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

const TURNAROUND_QUICK_CHIPS = [
  { label: '90m', minutes: 90 },
  { label: '2h', minutes: 120 },
  { label: '12h', minutes: 720 },
  { label: '16h', minutes: 960 },
  { label: '24h', minutes: 1440 },
];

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

interface TaskCardProps {
  task: DispatchTask;
  isHero: boolean;
  profile: PilotProfile;
  fleet: Aircraft[];
  estMinutes: number;
  customAirports: Record<string, AirportMeta>;
  onSaveSimbriefUsername: (username: string) => void;
  onScheduleReturnLeg: (completedTask: DispatchTask) => void;
  onDepartOutbound: DispatchViewProps['onDepartOutbound'];
  onLandOutbound: DispatchViewProps['onLandOutbound'];
  onUpdateActiveLeg: DispatchViewProps['onUpdateActiveLeg'];
  onUpdateTurnaround: DispatchViewProps['onUpdateTurnaround'];
  onDepartInbound: DispatchViewProps['onDepartInbound'];
  onLandInbound: DispatchViewProps['onLandInbound'];
  onRevertStep: DispatchViewProps['onRevertStep'];
  onTerminateAtOutstation: DispatchViewProps['onTerminateAtOutstation'];
  onDeleteTask: DispatchViewProps['onDeleteTask'];
}

const DispatchTaskCard: React.FC<TaskCardProps> = ({
  task,
  isHero,
  profile,
  fleet,
  estMinutes,
  customAirports,
  onSaveSimbriefUsername,
  onScheduleReturnLeg,
  onDepartOutbound,
  onLandOutbound,
  onUpdateActiveLeg,
  onUpdateTurnaround,
  onDepartInbound,
  onLandInbound,
  onRevertStep,
  onTerminateAtOutstation,
  onDeleteTask,
}) => {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const isSingleInbound = task.tripType === 'ONE_WAY_IN';
  const isReturnPhase =
    task.status === 'TURNAROUND' || task.status === 'INBOUND' || isSingleInbound;
  const activeLeg: DispatchLegPlan | undefined = isReturnPhase ? task.inbound : task.outbound;

  // Progressive disclosure: keep Hero clean on first screen; expand on click
  const [expandedDetails, setExpandedDetails] = useState<boolean>(false);
  const [copiedFlight, setCopiedFlight] = useState<boolean>(false);
  const [regPulse, setRegPulse] = useState<boolean>(false);
  const regPulseTimerRef = React.useRef<number | null>(null);

  const triggerRegPulse = () => {
    setRegPulse(true);
    if (regPulseTimerRef.current) {
      window.clearTimeout(regPulseTimerRef.current);
    }
    regPulseTimerRef.current = window.setTimeout(() => {
      setRegPulse(false);
    }, 1200);
  };

  React.useEffect(() => {
    return () => {
      if (regPulseTimerRef.current) {
        window.clearTimeout(regPulseTimerRef.current);
      }
    };
  }, []);

  const [timeInputUtc, setTimeInputUtc] = useState<string>(() => {
    if (task.status === 'SCHEDULED') {
      const etd = isSingleInbound ? task.inbound?.etdUtc : task.outbound?.etdUtc;
      return isoToUtcInput(etd || getActiveClockIso(profile));
    }
    if (task.status === 'OUTBOUND' && task.outbound?.atdUtc) {
      return isoToUtcInput(addMinutesUtc(task.outbound.atdUtc, estMinutes));
    }
    if (task.status === 'TURNAROUND' && task.outbound?.ataUtc) {
      return isoToUtcInput(addMinutesUtc(task.outbound.ataUtc, task.turnaroundMinutes));
    }
    if (task.status === 'INBOUND' && task.inbound?.atdUtc) {
      return isoToUtcInput(addMinutesUtc(task.inbound.atdUtc, estMinutes));
    }
    return isoToUtcInput(getActiveClockIso(profile));
  });

  const [routeStr, setRouteStr] = useState<string>(activeLeg?.routeString || '');
  const [airac, setAirac] = useState<string>(activeLeg?.airacCycle || '2612');
  const [remarks, setRemarks] = useState<string>(activeLeg?.remarks || '');
  const [legAircraftReg, setLegAircraftReg] = useState<string>(
    activeLeg?.aircraftReg || task.aircraftReg
  );
  const [crewRole, setCrewRole] = useState<CrewRole>(activeLeg?.crewRole || 'PIC');
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  React.useEffect(() => {
    if (task.status !== 'TURNAROUND' && task.status !== 'OUTBOUND' && task.status !== 'INBOUND') {
      return;
    }
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [task.status]);

  React.useEffect(() => {
    const leg = isReturnPhase ? task.inbound : task.outbound;
    setRouteStr(leg?.routeString || '');
    setAirac(leg?.airacCycle || '2612');
    setRemarks(leg?.remarks || '');
    setLegAircraftReg(leg?.aircraftReg || task.aircraftReg);
    setCrewRole(leg?.crewRole || 'PIC');
  }, [
    task.status,
    task.outbound?.routeString,
    task.outbound?.airacCycle,
    task.outbound?.remarks,
    task.outbound?.aircraftReg,
    task.outbound?.crewRole,
    task.inbound?.routeString,
    task.inbound?.airacCycle,
    task.inbound?.remarks,
    task.inbound?.aircraftReg,
    task.inbound?.crewRole,
    task.aircraftReg,
    isReturnPhase,
  ]);

  React.useEffect(() => {
    if (task.status === 'OUTBOUND' && task.outbound?.atdUtc) {
      setTimeInputUtc(isoToUtcInput(addMinutesUtc(task.outbound.atdUtc, estMinutes)));
    } else if (task.status === 'TURNAROUND' && task.outbound?.ataUtc) {
      setTimeInputUtc(
        isoToUtcInput(addMinutesUtc(task.outbound.ataUtc, task.turnaroundMinutes))
      );
    } else if (task.status === 'INBOUND' && task.inbound?.atdUtc) {
      setTimeInputUtc(isoToUtcInput(addMinutesUtc(task.inbound.atdUtc, estMinutes)));
    }
  }, [
    task.status,
    task.turnaroundMinutes,
    task.outbound?.atdUtc,
    task.outbound?.ataUtc,
    task.inbound?.atdUtc,
    estMinutes,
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

  const activeLegSide: 'outbound' | 'inbound' = isReturnPhase ? 'inbound' : 'outbound';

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
    if (Object.keys(patch).length > 0) {
      onUpdateActiveLeg(task.id, activeLegSide, patch);
      triggerRegPulse();
    }
  };

  const handleChangeLegAircraftReg = (nextReg: string) => {
    setLegAircraftReg(nextReg);
    onUpdateActiveLeg(task.id, activeLegSide, {
      aircraftReg: nextReg,
      routeString: routeStr,
      airacCycle: airac,
      remarks,
    });
    triggerRegPulse();
  };

  const handleChangeCrewRole = (nextRole: CrewRole) => {
    setCrewRole(nextRole);
    onUpdateActiveLeg(task.id, activeLegSide, {
      crewRole: nextRole,
      routeString: routeStr,
      airacCycle: airac,
      remarks,
    });
    triggerRegPulse();
  };

  const statusMeta = STATUS_META[task.status];
  const displayReg = isReturnPhase
    ? legAircraftReg || task.inbound?.aircraftReg || task.aircraftReg
    : legAircraftReg || task.outbound?.aircraftReg || task.aircraftReg;
  const displayRole: CrewRole = crewRole || activeLeg?.crewRole || 'PIC';

  // Turnaround derived times
  const lockedOutboundAta = task.outbound?.ataUtc;
  const computedInboundEtd = lockedOutboundAta
    ? addMinutesUtc(lockedOutboundAta, task.turnaroundMinutes)
    : task.inbound?.etdUtc;
  const computedSuggestedBoarding = computedInboundEtd
    ? addMinutesUtc(computedInboundEtd, -45)
    : undefined;
  const computedInboundEta = computedInboundEtd
    ? addMinutesUtc(computedInboundEtd, estMinutes)
    : undefined;

  // Airborne Sim-Clock Progress Bar calculations
  const isAirborne = task.status === 'OUTBOUND' || task.status === 'INBOUND';
  const airborneAtd = activeLeg?.atdUtc || activeLeg?.etdUtc;
  const airborneEta = activeLeg?.etaUtc;
  const totalPlannedMin = Math.max(1, diffMinutesUtc(airborneAtd, airborneEta) || estMinutes);
  const elapsedSimMin = airborneAtd
    ? Math.max(0, Math.round((activeClockMs - new Date(airborneAtd).getTime()) / 60_000))
    : 0;
  const remainingSimMin = Math.max(0, totalPlannedMin - elapsedSimMin);
  const progressPct = Math.min(100, Math.max(0, Math.round((elapsedSimMin / totalPlannedMin) * 100)));

  const copyFlightNo = async (fno: string) => {
    try {
      await navigator.clipboard.writeText(fno);
      setCopiedFlight(true);
      window.setTimeout(() => setCopiedFlight(false), 1500);
    } catch {
      // ignore
    }
  };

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
              className={`font-mono text-xs sm:text-sm font-bold px-2.5 py-1 rounded-md border transition-all duration-700 ${
                regPulse
                  ? 'bg-rose-500/30 text-rose-100 border-rose-400/75 shadow-[0_0_16px_rgba(244,63,94,0.32)]'
                  : 'bg-[#006564]/30 text-white border-[#006564]/70'
              }`}
            >
              {displayReg}
            </span>

            {displayRole === 'DEADHEAD' && (
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30">
                {isZh ? '乘机/备用 (不计工时)' : 'DEADHEAD'}
              </span>
            )}

            {isHero && task.status !== 'COMPLETED' && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                {profile.clockMode === 'SIM' ? 'SIM CLOCK' : 'REAL CLOCK'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExpandedDetails((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 transition"
            >
              <span>
                {expandedDetails
                  ? isZh
                    ? '收起操作详情'
                    : 'Hide Details'
                  : isZh
                  ? '展开操作 & 详情'
                  : 'Details & Edit'}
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

        {/* HERO BODY PER STATUS */}
        {isAirborne && activeLeg && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => copyFlightNo(activeLeg.flightNo)}
                  className="inline-flex items-center gap-1 font-mono text-lg sm:text-xl font-bold text-[#38BDF8] hover:underline"
                >
                  <span>{activeLeg.flightNo}</span>
                  {copiedFlight ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 opacity-60" />
                  )}
                </button>
                <div className="font-mono text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                  <span>{activeLeg.depIcao}</span>
                  <ArrowRight className="w-4 h-4 text-emerald-400" />
                  <span>{activeLeg.arrIcao}</span>
                </div>
                <span className="text-xs text-slate-400 hidden sm:inline">
                  ({resolveAirportMeta(activeLeg.arrIcao, customAirports).city})
                </span>
              </div>

              <button
                type="button"
                onClick={() => setExpandedDetails(true)}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition"
              >
                {isZh ? '记录落地 / 展开操作' : 'Log Landing / Ops'}
              </button>
            </div>

            {/* Sim-Clock Visual Flight Progress Bar */}
            <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300">
                  {isZh ? '已飞 ' : 'Elapsed '}
                  <strong className="text-emerald-400">
                    {formatDurationMinutes(elapsedSimMin)}
                  </strong>
                </span>
                <span className="text-[11px] text-slate-400">
                  {profile.clockMode === 'SIM'
                    ? isZh
                      ? `按模拟时钟估算 · ${progressPct}%`
                      : `Sim Clock Est. · ${progressPct}%`
                    : isZh
                    ? `按现实时间估算 · ${progressPct}%`
                    : `Real Time Est. · ${progressPct}%`}
                </span>
                <span className="text-slate-300">
                  {isZh ? '剩余 ' : 'Rem '}
                  <strong className="text-[#38BDF8]">
                    {formatDurationMinutes(remainingSimMin)}
                  </strong>
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#008987] via-[#38BDF8] to-emerald-400 transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span>
                  ATD {formatUtcZulu(airborneAtd)}
                </span>
                <span>
                  ETA <strong className="text-emerald-300">{formatUtcZulu(airborneEta)}</strong> (
                  {formatAirportLocal(airborneEta, activeLeg.arrIcao, customAirports)})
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
                  <div className="text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2">
                    <span>{isZh ? '停靠' : 'Parked'}</span>
                    <span className="font-mono text-amber-300">{task.currentParkedIcao}</span>
                    <span className="text-sm font-normal text-slate-300">
                      ({resolveAirportMeta(task.currentParkedIcao, customAirports).city})
                    </span>
                    <span className="font-mono text-sm text-slate-400">· {displayReg}</span>
                  </div>
                  <div className="text-xs font-mono text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      {isZh ? '计划过站:' : 'Planned Turn:'}{' '}
                      <strong className="text-amber-200">
                        {formatDurationMinutes(task.turnaroundMinutes)}
                      </strong>
                    </span>
                    {task.outbound?.ataUtc && (
                      <span>
                        {isZh ? '已过站:' : 'Elapsed:'}{' '}
                        <strong className="text-white">
                          {formatDurationMinutes(
                            diffMinutesUtc(task.outbound.ataUtc, activeClockIso)
                          )}
                        </strong>
                      </span>
                    )}
                    {(() => {
                      const cd = formatSimCountdown(computedInboundEtd);
                      if (!cd) return null;
                      return (
                        <span
                          className={cd.overdue ? 'text-amber-300 font-bold' : 'text-[#38BDF8]'}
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
                className="px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/30 text-xs font-semibold text-white transition"
              >
                {isZh ? '展开回程准备' : 'Prepare Return Leg'}
              </button>
            </div>
          </div>
        )}

        {task.status === 'SCHEDULED' && activeLeg && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0F19] rounded-xl p-3.5 border border-slate-800">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 font-mono text-base sm:text-lg font-bold text-white">
                <span className="text-[#38BDF8]">{activeLeg.flightNo}</span>
                <span>{activeLeg.depIcao}</span>
                <ArrowRight className="w-4 h-4 text-slate-500" />
                <span>{activeLeg.arrIcao}</span>
              </div>
              <div className="font-mono text-xs text-slate-400">
                ETD <strong className="text-slate-200">{formatUtcZulu(activeLeg.etdUtc)}</strong> ·{' '}
                {formatAirportLocal(activeLeg.etdUtc, activeLeg.depIcao, customAirports)}
              </div>
            </div>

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
                    crewRole
                  );
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/40 text-xs font-semibold text-white transition"
            >
              <PlaneTakeoff className="w-4 h-4" />
              <span>{isZh ? '按当前时钟推出起飞' : 'Depart Now'}</span>
            </button>
          </div>
        )}

        {task.status === 'COMPLETED' && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0F19] rounded-xl p-3.5 border border-slate-800">
            <div className="font-mono text-xs sm:text-sm text-slate-200">
              {task.outbound ? `${task.outbound.flightNo} (${task.outbound.depIcao}→${task.outbound.arrIcao})` : ''}
              {task.outbound && task.inbound ? ' · ' : ''}
              {task.inbound ? `${task.inbound.flightNo} (${task.inbound.depIcao}→${task.inbound.arrIcao})` : ''}
            </div>
            {task.tripType === 'ONE_WAY_OUT' && (
              <button
                type="button"
                onClick={() => onScheduleReturnLeg(task)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#006564]/40 hover:bg-[#006564] border border-[#38BDF8]/30 text-xs font-semibold text-white transition"
              >
                <PlaneTakeoff className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{isZh ? '安排次日续飞返程' : 'Schedule Return Leg'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* PROGRESSIVE DISCLOSURE: EXPANDED OPERATIONS & DETAILS */}
      {expandedDetails && (
        <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-800/80 space-y-4 bg-[#0B0F19]/40">
          {/* Turnaround Duration & Boarding Cards */}
          {task.status === 'TURNAROUND' && task.inbound && computedInboundEtd && computedSuggestedBoarding && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B0F19] border border-amber-500/30 rounded-xl p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-300 mr-1">
                    {isZh ? '调整过站时长:' : 'Turnaround:'}
                  </span>
                  {TURNAROUND_QUICK_CHIPS.map((chip) => (
                    <button
                      key={chip.minutes}
                      type="button"
                      onClick={() =>
                        onUpdateTurnaround(
                          task.id,
                          chip.minutes,
                          routeStr,
                          airac,
                          remarks,
                          legAircraftReg,
                          crewRole
                        )
                      }
                      className={`px-2 py-1 rounded text-[11px] font-mono transition ${
                        task.turnaroundMinutes === chip.minutes
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={30}
                    max={4320}
                    step={15}
                    value={task.turnaroundMinutes}
                    onChange={(e) =>
                      onUpdateTurnaround(
                        task.id,
                        Math.max(30, Number(e.target.value) || 90),
                        routeStr,
                        airac,
                        remarks,
                        legAircraftReg,
                        crewRole
                      )
                    }
                    className="w-20 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-base sm:text-xs font-mono text-amber-300"
                  />
                  <span className="text-[11px] text-slate-400">min</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#0B0F19] border border-amber-500/40 p-3">
                  <div className="text-[11px] text-amber-300 flex items-center justify-between">
                    <span>{isZh ? '建议登机 (ETD - 45m)' : 'Boarding (ETD - 45m)'}</span>
                    <Clock className="w-3.5 h-3.5" />
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold text-amber-300">
                    {formatUtcZulu(computedSuggestedBoarding)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {formatAirportLocal(computedSuggestedBoarding, task.inbound.depIcao, customAirports)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0B0F19] border border-[#38BDF8]/40 p-3">
                  <div className="text-[11px] text-[#38BDF8]">
                    {isZh ? `回程 ETD (${task.inbound.flightNo})` : `Return ETD (${task.inbound.flightNo})`}
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold text-white">
                    {formatUtcZulu(computedInboundEtd)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {formatAirportLocal(computedInboundEtd, task.inbound.depIcao, customAirports)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-3">
                  <div className="text-[11px] text-emerald-400">
                    {isZh ? `预计返抵 (${task.inbound.arrIcao})` : `Return ETA (${task.inbound.arrIcao})`}
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold text-emerald-300">
                    {formatUtcZulu(computedInboundEta)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {formatAirportLocal(computedInboundEta, task.inbound.arrIcao, customAirports)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Legs Overview */}
          <div
            className={`grid grid-cols-1 ${
              task.outbound && task.inbound ? 'lg:grid-cols-2' : ''
            } gap-4`}
          >
            {task.outbound && (
              <LegSummaryBox
                title="OUTBOUND LEG"
                leg={task.outbound}
                isActive={
                  (task.status === 'SCHEDULED' && !isSingleInbound) ||
                  task.status === 'OUTBOUND'
                }
                isDone={Boolean(task.outbound.ataUtc)}
                customAirports={customAirports}
              />
            )}
            {task.inbound && (
              <LegSummaryBox
                title="INBOUND LEG"
                leg={{
                  ...task.inbound,
                  aircraftReg: legAircraftReg,
                  etdUtc: computedInboundEtd || task.inbound.etdUtc,
                  etaUtc: computedInboundEta || task.inbound.etaUtc,
                }}
                isActive={
                  (task.status === 'SCHEDULED' && isSingleInbound) ||
                  task.status === 'TURNAROUND' ||
                  task.status === 'INBOUND'
                }
                isDone={Boolean(task.inbound.ataUtc)}
                customAirports={customAirports}
              />
            )}
          </div>

          {/* Interactive Flight Deck Operation Panel */}
          {task.status !== 'COMPLETED' && activeLeg && (
            <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Radio className="w-4 h-4 text-[#38BDF8]" />
                  <span>
                    {isZh ? '操作航段:' : 'Active Leg:'}{' '}
                    <strong className="font-mono text-[#38BDF8]">
                      {activeLeg.flightNo} ({activeLeg.depIcao} → {activeLeg.arrIcao})
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(task.status === 'OUTBOUND' ||
                    task.status === 'TURNAROUND' ||
                    task.status === 'INBOUND') && (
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
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-amber-300 transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{isZh ? '回退上一步' : 'Undo Step'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Return-leg / active-leg SimBrief + .fpl/.pln importer */}
              {(task.status === 'TURNAROUND' ||
                task.status === 'SCHEDULED' ||
                task.status === 'INBOUND') && (
                <FlightPlanDropzone
                  compact
                  simbriefUsername={profile.simbriefUsername}
                  onSaveSimbriefUsername={onSaveSimbriefUsername}
                  onParsed={handleParsedPlanForLeg}
                />
              )}

              {/* Return-Leg Aircraft Tail Swap & Crew Role & AIRAC */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {isReturnPhase && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      {isZh ? '返程执飞注册号 (可换机)' : 'Return Aircraft Reg'}
                    </label>
                    <select
                      value={legAircraftReg}
                      onChange={(e) => handleChangeLegAircraftReg(e.target.value)}
                      className="w-full rounded-lg bg-[#111827] border border-slate-700 px-2.5 py-2 text-base sm:text-xs font-mono text-white"
                    >
                      {fleet.map((ac) => (
                        <option key={ac.registration} value={ac.registration}>
                          {ac.registration} ({ac.type}) · @{ac.currentLocation}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    {isZh ? '执飞角色 (工时统计)' : 'Crew Role'}
                  </label>
                  <select
                    value={crewRole}
                    onChange={(e) => handleChangeCrewRole(e.target.value as CrewRole)}
                    className="w-full rounded-lg bg-[#111827] border border-slate-700 px-2.5 py-2 text-base sm:text-xs text-white"
                  >
                    <option value="PIC">
                      {isZh ? 'PIC 主驾执飞 (计入工时)' : 'PIC (Counts Hours)'}
                    </option>
                    <option value="DEADHEAD">
                      {isZh ? 'DEADHEAD 乘机/备用 (不计工时)' : 'DEADHEAD (No Hours)'}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">AIRAC</label>
                  <input
                    type="text"
                    value={airac}
                    onChange={(e) => setAirac(e.target.value.toUpperCase())}
                    className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-base sm:text-xs font-mono text-[#38BDF8] font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">
                    {isZh ? '当次实际航路字符串 (Route String)' : 'Route String'}
                  </label>
                  <textarea
                    rows={2}
                    value={routeStr}
                    onChange={(e) => setRouteStr(e.target.value.toUpperCase())}
                    placeholder={`${activeLeg.depIcao} ... ${activeLeg.arrIcao}`}
                    className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-base sm:text-xs font-mono text-white resize-y"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    {isZh ? '执飞备注 (油量/风向/跑道)' : 'Remarks'}
                  </label>
                  <textarea
                    rows={2}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="FL350, BLOCK 56.7T"
                    className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-base sm:text-xs text-slate-200 resize-y"
                  />
                </div>
              </div>

              {/* Timestamp & Stage Action Controls */}
              <div className="pt-2 border-t border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-slate-300 font-medium">
                    {task.status === 'SCHEDULED' || task.status === 'TURNAROUND'
                      ? 'ATD (UTC):'
                      : 'ATA (UTC):'}
                  </label>
                  <input
                    type="datetime-local"
                    value={timeInputUtc}
                    onChange={(e) => setTimeInputUtc(e.target.value)}
                    className="rounded-lg bg-[#111827] border border-slate-700 px-2.5 py-1.5 text-base sm:text-xs font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setTimeInputUtc(isoToUtcInput(getActiveClockIso(profile)))}
                    className="px-2.5 py-1 rounded bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/40 text-[11px] font-mono font-semibold text-[#38BDF8]"
                  >
                    {profile.clockMode === 'SIM' ? 'NOW (SIM UTC)' : 'NOW (UTC)'}
                  </button>
                  {profile.clockMode === 'SIM' && (
                    <button
                      type="button"
                      onClick={() => setTimeInputUtc(isoToUtcInput(new Date().toISOString()))}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300"
                    >
                      {isZh ? '现实UTC' : 'Real UTC'}
                    </button>
                  )}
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
                          crewRole
                        )
                      }
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40"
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
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40"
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
                          crewRole
                        )
                      }
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950"
                    >
                      <PlaneLanding className="w-4 h-4" />
                      <span>
                        {task.tripType === 'ROUND_TRIP'
                          ? isZh
                            ? `确认去程落地 · 停靠 ${activeLeg.arrIcao}`
                            : `Land at ${activeLeg.arrIcao}`
                          : isZh
                          ? '确认落地 · 完结归档'
                          : 'Land & Archive'}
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
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40"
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
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isZh ? '确认返港落地 · 完结归档' : 'Land & Complete'}</span>
                    </button>
                  )}
                </div>
              </div>

              {(task.status === 'OUTBOUND' || task.status === 'INBOUND') && activeLeg.atdUtc && (
                <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-3">
                  <span>
                    ATD <strong className="text-[#38BDF8]">{formatUtcZulu(activeLeg.atdUtc)}</strong>
                  </span>
                  <span>→</span>
                  <span>
                    ATA <strong className="text-amber-300">{formatUtcZulu(utcInputToIso(timeInputUtc))}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    {isZh ? '空中耗时:' : 'Flight Time:'}{' '}
                    <strong className="text-emerald-400">
                      {formatDurationMinutes(
                        diffMinutesUtc(activeLeg.atdUtc, utcInputToIso(timeInputUtc))
                      )}
                    </strong>
                  </span>
                  {isEndBeforeStartUtc(activeLeg.atdUtc, utcInputToIso(timeInputUtc)) && (
                    <span className="text-red-400">
                      {isZh ? '（提示：ATA 早于 ATD，请检查跨日）' : '(ATA before ATD)'}
                    </span>
                  )}
                </div>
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
      className={`rounded-xl p-4 border transition ${
        isActive
          ? 'bg-[#182235]/70 border-[#38BDF8]/50'
          : isDone
          ? 'bg-[#0B0F19]/70 border-emerald-500/30'
          : 'bg-[#0B0F19]/40 border-slate-800/80 opacity-85'
      }`}
    >
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
          {title} {leg.aircraftReg ? `· ${leg.aircraftReg}` : ''}
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
            AIRAC {leg.airacCycle}
          </span>
          {isDone && (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <CheckCircle2 className="w-3 h-3" />
              {formatDurationMinutes(leg.flightMinutes)}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-mono text-lg font-bold text-white flex items-center gap-1.5">
            <span>{leg.depIcao}</span>
            <span className="text-xs font-normal text-slate-400">({depMeta.city})</span>
          </div>
          <div className="font-mono text-xs text-[#38BDF8] mt-0.5">
            {leg.atdUtc ? 'ATD ' : 'ETD '}
            {formatUtcZulu(depTime)}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            {formatAirportLocal(depTime, leg.depIcao, customAirports)}
          </div>
        </div>

        <div className="flex flex-col items-center px-2">
          <button
            type="button"
            onClick={() => copyText('flight', leg.flightNo)}
            className="inline-flex items-center gap-1 font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#006564]/40 hover:bg-[#006564] text-[#38BDF8] border border-[#006564] transition"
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
          <div className="font-mono text-lg font-bold text-white flex items-center justify-end gap-1.5">
            <span className="text-xs font-normal text-slate-400">({arrMeta.city})</span>
            <span>{leg.arrIcao}</span>
          </div>
          <div className="font-mono text-xs text-emerald-400 mt-0.5">
            {leg.ataUtc ? 'ATA ' : 'ETA '}
            {formatUtcZulu(arrTime)}
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            {formatAirportLocal(arrTime, leg.arrIcao, customAirports)}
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
                  <span>复制航路</span>
                </>
              )}
            </button>
          </div>
          <div className="text-xs text-slate-200 bg-[#0B0F19] px-2.5 py-2 rounded border border-slate-800">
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
  customAirports,
  onOpenNewDispatch,
  onScheduleReturnLeg,
  onGoToRoutes,
  onSaveSimbriefUsername,
  onMapSelectRouteForLogbook,
  onMapSelectBlueprintRoute,
  onMapSelectAirportDepartures,
  onMapSelectAirportArrivals,
  onMapSelectAirportInRoutes,
  onDepartOutbound,
  onLandOutbound,
  onUpdateActiveLeg,
  onUpdateTurnaround,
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
  const turnaroundCount = activeTasks.filter((d) => d.status === 'TURNAROUND').length;
  const airborneCount = activeTasks.filter(
    (d) => d.status === 'OUTBOUND' || d.status === 'INBOUND'
  ).length;
  const scheduledCount = activeTasks.filter((d) => d.status === 'SCHEDULED').length;

  const displayedTasks = filterMode === 'ACTIVE' ? activeTasks : completedTasks;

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

        <div className="flex items-center gap-2">
          <button
            onClick={onGoToRoutes}
            className="hidden sm:flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition"
          >
            <Compass className="w-4 h-4 text-[#38BDF8]" />
            <span>{t.dispatch.pickFromRoutes}</span>
          </button>
          <button
            onClick={onOpenNewDispatch}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/30 text-xs font-semibold text-white shadow-lg shadow-[#006564]/25 transition"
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
              {filterMode === 'ACTIVE' ? t.dispatch.emptyActiveTitle : t.dispatch.emptyCompletedTitle}
            </h3>
            <p className="text-xs text-slate-400">
              {filterMode === 'ACTIVE' ? t.dispatch.emptyActiveDesc : t.dispatch.emptyCompletedDesc}
            </p>
          </div>
          {filterMode === 'ACTIVE' && (
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                onClick={onOpenNewDispatch}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30"
              >
                <Plus className="w-4 h-4" />
                <span>{t.dispatch.dispatchNowBtn}</span>
              </button>
              <button
                onClick={onGoToRoutes}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
              >
                <Compass className="w-4 h-4 text-[#38BDF8]" />
                <span>{t.dispatch.browseRoutesBtn}</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {displayedTasks.map((task, idx) => (
            <DispatchTaskCard
              key={task.id}
              task={task}
              isHero={idx === 0}
              profile={profile}
              fleet={fleet}
              estMinutes={getEstMinutes(task)}
              customAirports={customAirports}
              onSaveSimbriefUsername={onSaveSimbriefUsername}
              onScheduleReturnLeg={onScheduleReturnLeg}
              onDepartOutbound={onDepartOutbound}
              onLandOutbound={onLandOutbound}
              onUpdateActiveLeg={onUpdateActiveLeg}
              onUpdateTurnaround={onUpdateTurnaround}
              onDepartInbound={onDepartInbound}
              onLandInbound={onLandInbound}
              onRevertStep={onRevertStep}
              onTerminateAtOutstation={onTerminateAtOutstation}
              onDeleteTask={onDeleteTask}
            />
          ))}
        </div>
      )}

      {/* Global Flight Map Overview (Collapsible & Remembered, defaults collapsed on mobile <768px) */}
      <GlobalRouteMap
        profile={profile}
        logs={logs}
        dispatches={dispatches}
        routes={routes}
        customAirports={customAirports}
        onSelectRouteForLogbook={onMapSelectRouteForLogbook}
        onSelectBlueprintRoute={onMapSelectBlueprintRoute}
        onSelectAirportDepartures={onMapSelectAirportDepartures}
        onSelectAirportArrivals={onMapSelectAirportArrivals}
        onSelectAirportInRoutes={onMapSelectAirportInRoutes}
      />
    </div>
  );
};
