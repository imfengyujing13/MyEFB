import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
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
import {
  AirportMeta,
  DispatchLegPlan,
  DispatchStatus,
  DispatchTask,
  FlightLogEntry,
  PilotProfile,
  RoutePair,
} from '../types/efb';
import {
  addMinutesUtc,
  diffMinutesUtc,
  formatAirportLocal,
  formatDurationMinutes,
  formatUtcZulu,
  isEndBeforeStartUtc,
  isoToUtcInput,
  resolveAirportMeta,
  utcInputToIso,
} from '../utils/timeUtils';
import { useI18n } from '../i18n/I18nContext';
import { GlobalRouteMap } from './GlobalRouteMap';
import { RouteTokenDisplay } from './RouteTokenDisplay';

interface DispatchViewProps {
  profile: PilotProfile;
  dispatches: DispatchTask[];
  logs: FlightLogEntry[];
  routes: RoutePair[];
  customAirports: Record<string, AirportMeta>;
  onOpenNewDispatch: () => void;
  onGoToRoutes: () => void;
  onMapSelectRouteForLogbook: (icaoA: string, icaoB: string) => void;
  onMapSelectBlueprintRoute: (destIcao: string) => void;
  onMapSelectAirportDepartures: (icao: string) => void;
  onMapSelectAirportArrivals: (icao: string) => void;
  onMapSelectAirportInRoutes: (icao: string) => void;
  onDepartOutbound: (taskId: string, atdIso: string, routeString: string, airac: string, remarks: string) => void;
  onLandOutbound: (taskId: string, ataIso: string, routeString: string, airac: string, remarks: string) => void;
  onUpdateTurnaround: (taskId: string, turnaroundMinutes: number, inboundRouteStr: string, inboundAirac: string, inboundRemarks: string) => void;
  onDepartInbound: (taskId: string, atdIso: string, routeString: string, airac: string, remarks: string) => void;
  onLandInbound: (taskId: string, ataIso: string, routeString: string, airac: string, remarks: string) => void;
  onRevertStep: (taskId: string) => void;
  onTerminateAtOutstation: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
}

const TURNAROUND_QUICK_CHIPS = [
  { label: '90m 快速过站', minutes: 90 },
  { label: '2h 标准过站', minutes: 120 },
  { label: '12h 过夜休整', minutes: 720 },
  { label: '16h 次日执飞', minutes: 960 },
  { label: '24h 隔日同刻', minutes: 1440 },
];

const STATUS_META: Record<
  DispatchStatus,
  { label: string; code: string; badgeClass: string; dotClass: string }
> = {
  SCHEDULED: {
    label: '待执飞',
    code: 'SCHEDULED',
    badgeClass: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40',
    dotClass: 'bg-[#38BDF8]',
  },
  OUTBOUND: {
    label: '去程执飞中',
    code: 'OUTBOUND',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    dotClass: 'bg-emerald-400 animate-pulse',
  },
  TURNAROUND: {
    label: '外站过站中',
    code: 'TURNAROUND',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
    dotClass: 'bg-amber-400 animate-ping',
  },
  INBOUND: {
    label: '回程执飞中',
    code: 'INBOUND',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    dotClass: 'bg-emerald-400 animate-pulse',
  },
  COMPLETED: {
    label: '已完成',
    code: 'COMPLETED',
    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
    dotClass: 'bg-slate-400',
  },
};

interface TaskCardProps {
  task: DispatchTask;
  estMinutes: number;
  customAirports: Record<string, AirportMeta>;
  onDepartOutbound: DispatchViewProps['onDepartOutbound'];
  onLandOutbound: DispatchViewProps['onLandOutbound'];
  onUpdateTurnaround: DispatchViewProps['onUpdateTurnaround'];
  onDepartInbound: DispatchViewProps['onDepartInbound'];
  onLandInbound: DispatchViewProps['onLandInbound'];
  onRevertStep: DispatchViewProps['onRevertStep'];
  onTerminateAtOutstation: DispatchViewProps['onTerminateAtOutstation'];
  onDeleteTask: DispatchViewProps['onDeleteTask'];
}

const DispatchTaskCard: React.FC<TaskCardProps> = ({
  task,
  estMinutes,
  customAirports,
  onDepartOutbound,
  onLandOutbound,
  onUpdateTurnaround,
  onDepartInbound,
  onLandInbound,
  onRevertStep,
  onTerminateAtOutstation,
  onDeleteTask,
}) => {
  const isSingleInbound = task.tripType === 'ONE_WAY_IN';
  const activeLeg: DispatchLegPlan | undefined =
    task.status === 'TURNAROUND' || task.status === 'INBOUND' || isSingleInbound
      ? task.inbound
      : task.outbound;

  const [timeInputUtc, setTimeInputUtc] = useState<string>(() => {
    if (task.status === 'SCHEDULED') {
      const etd = isSingleInbound ? task.inbound?.etdUtc : task.outbound?.etdUtc;
      return isoToUtcInput(etd || new Date().toISOString());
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
    return isoToUtcInput(new Date().toISOString());
  });

  const [routeStr, setRouteStr] = useState<string>(activeLeg?.routeString || '');
  const [airac, setAirac] = useState<string>(activeLeg?.airacCycle || '2612');
  const [remarks, setRemarks] = useState<string>(activeLeg?.remarks || '');
  const [nowTickIso, setNowTickIso] = useState<string>(() => new Date().toISOString());

  React.useEffect(() => {
    if (task.status !== 'TURNAROUND' && task.status !== 'OUTBOUND' && task.status !== 'INBOUND') {
      return;
    }
    const timer = window.setInterval(() => {
      setNowTickIso(new Date().toISOString());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [task.status]);

  const formatCountdownText = (targetIso?: string) => {
    if (!targetIso) return null;
    const nowMs = new Date(nowTickIso).getTime();
    const targetMs = new Date(targetIso).getTime();
    if (Number.isNaN(targetMs)) return null;
    const diffMin = Math.round((targetMs - nowMs) / 60_000);
    if (diffMin >= 0) {
      return { overdue: false, text: formatDurationMinutes(diffMin) };
    }
    return { overdue: true, text: formatDurationMinutes(Math.abs(diffMin)) };
  };

  // Keep editable fields synced when task transitions stages
  React.useEffect(() => {
    const leg =
      task.status === 'TURNAROUND' || task.status === 'INBOUND' || isSingleInbound
        ? task.inbound
        : task.outbound;
    setRouteStr(leg?.routeString || '');
    setAirac(leg?.airacCycle || '2612');
    setRemarks(leg?.remarks || '');

    if (task.status === 'OUTBOUND' && task.outbound?.atdUtc) {
      setTimeInputUtc(isoToUtcInput(addMinutesUtc(task.outbound.atdUtc, estMinutes)));
    } else if (task.status === 'TURNAROUND' && task.outbound?.ataUtc) {
      setTimeInputUtc(
        isoToUtcInput(addMinutesUtc(task.outbound.ataUtc, task.turnaroundMinutes))
      );
    } else if (task.status === 'INBOUND' && task.inbound?.atdUtc) {
      setTimeInputUtc(isoToUtcInput(addMinutesUtc(task.inbound.atdUtc, estMinutes)));
    }
  }, [task.status, task.turnaroundMinutes, task.outbound, task.inbound, estMinutes, isSingleInbound]);

  const statusMeta = STATUS_META[task.status];
  const parkedMeta = task.currentParkedIcao
    ? resolveAirportMeta(task.currentParkedIcao, customAirports)
    : null;

  // Compute turnaround derived times when in TURNAROUND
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

  const pipelineSteps: { key: DispatchStatus; label: string }[] =
    task.tripType === 'ROUND_TRIP'
      ? [
          { key: 'SCHEDULED', label: '1. 待执飞' },
          { key: 'OUTBOUND', label: '2. 去程执飞中' },
          { key: 'TURNAROUND', label: '3. 外站过站中' },
          { key: 'INBOUND', label: '4. 回程执飞中' },
          { key: 'COMPLETED', label: '5. 已完成' },
        ]
      : [
          { key: 'SCHEDULED', label: '1. 待执飞' },
          {
            key: isSingleInbound ? 'INBOUND' : 'OUTBOUND',
            label: '2. 空中执飞中',
          },
          { key: 'COMPLETED', label: '3. 已完成' },
        ];

  const currentStepIdx = pipelineSteps.findIndex((s) => s.key === task.status);

  return (
    <div
      className={`rounded-2xl bg-[#111827] border transition overflow-hidden shadow-xl ${
        task.status === 'TURNAROUND'
          ? 'border-amber-500/60 shadow-amber-500/10'
          : task.status === 'OUTBOUND' || task.status === 'INBOUND'
          ? 'border-emerald-500/50 shadow-emerald-500/10'
          : 'border-slate-800'
      }`}
    >
      {/* Top Status Pipeline & Aircraft Header */}
      <div className="px-5 py-4 bg-[#0B0F19]/60 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs font-semibold ${statusMeta.badgeClass}`}
          >
            <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
            <span>{statusMeta.label}</span>
            <span className="font-mono text-[10px] opacity-80">{statusMeta.code}</span>
          </span>

          <span className="font-mono text-sm font-bold px-2.5 py-1 rounded-md bg-[#006564]/30 text-white border border-[#006564]/70">
            {task.aircraftReg} · {task.aircraftType}
          </span>

          <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">
            {task.region} · {task.city}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Mini Progress Stepper */}
          <div className="hidden md:flex items-center gap-1">
            {pipelineSteps.map((step, idx) => {
              const done = idx < currentStepIdx || task.status === 'COMPLETED';
              const active = idx === currentStepIdx && task.status !== 'COMPLETED';
              return (
                <React.Fragment key={step.key}>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      active
                        ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                        : done
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {step.label}
                  </span>
                  {idx < pipelineSteps.length - 1 && (
                    <span className="text-slate-700 text-xs">→</span>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {(task.status === 'OUTBOUND' ||
            task.status === 'TURNAROUND' ||
            task.status === 'INBOUND') && (
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `确定将 ${task.aircraftReg} 回退到上一阶段吗？（若已归档去程日志将同步撤销该次工时记录）`
                  )
                ) {
                  onRevertStep(task.id);
                }
              }}
              title="回退上一步 / 撤销误操作"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-300 transition"
            >
              <RotateCcw className="w-3 h-3 text-amber-400" />
              <span>回退上一步</span>
            </button>
          )}

          {task.status !== 'OUTBOUND' && task.status !== 'INBOUND' && (
            <button
              onClick={() => onDeleteTask(task.id)}
              title="删除此签派记录"
              className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* HIGHLIGHT BANNER: OUTSTATION TURNAROUND (核心痛点 #1) */}
      {task.status === 'TURNAROUND' && task.currentParkedIcao && (
        <div className="px-5 py-4 bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent border-b border-amber-500/40">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-300 mt-0.5">
                <MapPin className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    OUTSTATION TURNAROUND · 外站过站停靠中
                  </span>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/40">
                    去程 ATA 已锁定
                  </span>
                </div>
                <div className="mt-1 text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2">
                  <span className="font-mono text-amber-300">{task.aircraftReg}</span>
                  <span>当前停靠外站：</span>
                  <span className="font-mono text-xl px-2.5 py-0.5 rounded-lg bg-[#0B0F19] border border-amber-400/60 text-amber-300">
                    {task.currentParkedIcao}
                  </span>
                  <span className="text-sm font-normal text-slate-200">
                    ({parkedMeta?.city} / <span className="font-mono">{parkedMeta?.iata}</span>)
                  </span>
                </div>
                {task.outbound?.ataUtc && (
                  <div className="mt-1.5 text-xs text-slate-300 font-mono flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>
                      去程 {task.outbound.flightNo} 实际落地 ATA:{' '}
                      <strong className="text-white">{formatUtcZulu(task.outbound.ataUtc)}</strong> (
                      {formatAirportLocal(
                        task.outbound.ataUtc,
                        task.currentParkedIcao,
                        customAirports
                      )}
                      )
                    </span>
                    <span>
                      空中耗时:{' '}
                      <strong className="text-emerald-400">
                        {formatDurationMinutes(task.outbound.flightMinutes)}
                      </strong>
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200">
                      当前已过站时长:{' '}
                      <strong>
                        {formatDurationMinutes(
                          diffMinutesUtc(task.outbound.ataUtc, nowTickIso)
                        )}
                      </strong>
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Turnaround Duration Adjuster */}
            <div className="bg-[#0B0F19]/85 border border-amber-500/30 rounded-xl p-3 min-w-[280px]">
              <div className="text-[11px] text-slate-400 mb-1.5 flex items-center justify-between">
                <span>设置外站过站/过夜时长：</span>
                <span className="font-mono text-amber-300 font-bold">
                  {formatDurationMinutes(task.turnaroundMinutes)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1 mb-2">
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
                        remarks
                      )
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-mono transition ${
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
                      remarks
                    )
                  }
                  className="w-24 rounded bg-slate-900 border border-slate-700 px-2 py-1 text-xs font-mono text-amber-300 focus:outline-none focus:border-amber-400"
                />
                <span className="text-[11px] text-slate-400">分钟 (自动重算回程时刻)</span>
              </div>
            </div>
          </div>

          {/* Auto-Calculated Return Boarding & ETD Cards */}
          {task.inbound && computedInboundEtd && computedSuggestedBoarding && (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#0B0F19]/90 border border-amber-500/40 p-3">
                <div className="text-[11px] text-amber-300/90 font-medium flex items-center justify-between">
                  <span>回程建议登机 / 进场准备 (ETD - 45m)</span>
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                </div>
                <div className="mt-1 font-mono text-base font-bold text-amber-300">
                  {formatUtcZulu(computedSuggestedBoarding)}
                </div>
                <div className="font-mono text-xs text-slate-300 mt-0.5">
                  {task.inbound.depIcao} 当地:{' '}
                  {formatAirportLocal(
                    computedSuggestedBoarding,
                    task.inbound.depIcao,
                    customAirports
                  )}
                </div>
                {(() => {
                  const cd = formatCountdownText(computedSuggestedBoarding);
                  if (!cd) return null;
                  return (
                    <div
                      className={`mt-1.5 inline-block font-mono text-[11px] px-2 py-0.5 rounded ${
                        cd.overdue
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {cd.overdue ? `已超期 ${cd.text}` : `倒计时 ${cd.text}`}
                    </div>
                  );
                })()}
              </div>

              <div className="rounded-xl bg-[#0B0F19]/90 border border-[#38BDF8]/40 p-3">
                <div className="text-[11px] text-[#38BDF8] font-medium flex items-center justify-between">
                  <span>回程预计起飞时间 ({task.inbound.flightNo} ETD)</span>
                  <PlaneTakeoff className="w-3.5 h-3.5 text-[#38BDF8]" />
                </div>
                <div className="mt-1 font-mono text-base font-bold text-white">
                  {formatUtcZulu(computedInboundEtd)}
                </div>
                <div className="font-mono text-xs text-slate-300 mt-0.5">
                  {task.inbound.depIcao} 当地:{' '}
                  {formatAirportLocal(
                    computedInboundEtd,
                    task.inbound.depIcao,
                    customAirports
                  )}
                </div>
                {(() => {
                  const cd = formatCountdownText(computedInboundEtd);
                  if (!cd) return null;
                  return (
                    <div
                      className={`mt-1.5 inline-block font-mono text-[11px] px-2 py-0.5 rounded ${
                        cd.overdue
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30'
                      }`}
                    >
                      {cd.overdue ? `已超期 ${cd.text}` : `距 ETD ${cd.text}`}
                    </div>
                  );
                })()}
              </div>

              <div className="rounded-xl bg-[#0B0F19]/90 border border-slate-800 p-3">
                <div className="text-[11px] text-emerald-400 font-medium flex items-center justify-between">
                  <span>预计返抵香港基地 ({task.inbound.arrIcao} ETA)</span>
                  <PlaneLanding className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <div className="mt-1 font-mono text-base font-bold text-emerald-300">
                  {formatUtcZulu(computedInboundEta)}
                </div>
                <div className="font-mono text-xs text-slate-300 mt-0.5">
                  {task.inbound.arrIcao} 当地:{' '}
                  {formatAirportLocal(
                    computedInboundEta,
                    task.inbound.arrIcao,
                    customAirports
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Body: Leg Summaries & Active Stage Controls */}
      <div className="p-5 space-y-4">
        {/* Legs Overview Grid */}
        <div
          className={`grid grid-cols-1 ${
            task.outbound && task.inbound ? 'lg:grid-cols-2' : ''
          } gap-4`}
        >
          {task.outbound && (
            <LegSummaryBox
              title="去程航段 · OUTBOUND LEG"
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
              title="回程航段 · INBOUND LEG"
              leg={{
                ...task.inbound,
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

        {/* Interactive Flight Deck Operation Panel (for non-completed tasks) */}
        {task.status !== 'COMPLETED' && activeLeg && (
          <div className="rounded-xl bg-[#0B0F19] border border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Radio className="w-4 h-4 text-[#38BDF8]" />
                <span>
                  当前操作航段：
                  <strong className="font-mono text-[#38BDF8] ml-1">
                    {activeLeg.flightNo} ({activeLeg.depIcao} → {activeLeg.arrIcao})
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-400">当次 AIRAC:</span>
                <input
                  type="text"
                  value={airac}
                  onChange={(e) => setAirac(e.target.value.toUpperCase())}
                  className="w-16 rounded bg-[#111827] border border-slate-700 px-2 py-1 text-xs font-mono text-[#38BDF8] font-bold text-center focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">
                  当次实际执飞航路字符串 (Route String · 落地归档独立保存)
                </label>
                <textarea
                  rows={2}
                  value={routeStr}
                  onChange={(e) => setRouteStr(e.target.value.toUpperCase())}
                  placeholder={`输入本次 ${activeLeg.flightNo} 航路，例如: ${activeLeg.depIcao} ... ${activeLeg.arrIcao}`}
                  className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-base sm:text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8] resize-y"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  执飞备注 (油量 / 高空风 / 跑道)
                </label>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="如 RWY 07R, BLOCK 56.7T, FL350"
                  className="w-full rounded-lg bg-[#111827] border border-slate-700 px-3 py-2 text-base sm:text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-[#38BDF8] resize-y"
                />
              </div>
            </div>

            {/* Stage Transition Controls */}
            <div className="pt-2 border-t border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-slate-300 font-medium">
                  {task.status === 'SCHEDULED' || task.status === 'TURNAROUND'
                    ? '实际起飞 ATD (UTC):'
                    : '实际落地 ATA (UTC):'}
                </label>
                <input
                  type="datetime-local"
                  value={timeInputUtc}
                  onChange={(e) => setTimeInputUtc(e.target.value)}
                  className="rounded-lg bg-[#111827] border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#38BDF8]"
                />
                <button
                  type="button"
                  onClick={() => setTimeInputUtc(isoToUtcInput(new Date().toISOString()))}
                  className="px-2.5 py-1 rounded bg-[#38BDF8]/15 hover:bg-[#38BDF8]/25 border border-[#38BDF8]/40 text-[11px] font-mono font-semibold text-[#38BDF8] transition"
                >
                  NOW (UTC)
                </button>
                {(task.status === 'OUTBOUND' || task.status === 'INBOUND') &&
                  activeLeg.atdUtc && (
                    <button
                      type="button"
                      onClick={() =>
                        setTimeInputUtc(
                          isoToUtcInput(addMinutesUtc(activeLeg.atdUtc!, estMinutes))
                        )
                      }
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-emerald-300 transition"
                    >
                      按参考航时 ({formatDurationMinutes(estMinutes)})
                    </button>
                  )}
              </div>

              {/* Action Buttons per Status */}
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
                        remarks
                      )
                    }
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40 shadow-lg shadow-[#006564]/25 transition"
                  >
                    <PlaneTakeoff className="w-4 h-4" />
                    <span>推出起飞 · 进入【去程执飞中】</span>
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
                        remarks
                      )
                    }
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40 transition"
                  >
                    <PlaneTakeoff className="w-4 h-4" />
                    <span>外站起飞 · 进入【回程执飞中】</span>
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
                        remarks
                      )
                    }
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition"
                  >
                    <PlaneLanding className="w-4 h-4" />
                    <span>
                      {task.tripType === 'ROUND_TRIP'
                        ? `确认去程落地 · 停靠 ${activeLeg.arrIcao} 过站`
                        : `确认去程落地 · 完结归档`}
                    </span>
                  </button>
                )}

                {task.status === 'TURNAROUND' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onTerminateAtOutstation(task.id)}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 transition"
                      title="飞机保留在外站停场，不再执飞回程"
                    >
                      在此站结束任务
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onDepartInbound(
                          task.id,
                          utcInputToIso(timeInputUtc),
                          routeStr,
                          airac,
                          remarks
                        )
                      }
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/40 shadow-lg shadow-[#006564]/25 transition"
                    >
                      <PlaneTakeoff className="w-4 h-4" />
                      <span>回程推出起飞 · 飞返 VHHH</span>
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
                        remarks
                      )
                    }
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>确认抵港落地 · 完成任务归档</span>
                  </button>
                )}
              </div>
            </div>

            {/* Live Duration Preview before landing */}
            {(task.status === 'OUTBOUND' || task.status === 'INBOUND') &&
              activeLeg.atdUtc && (
                <div className="space-y-1">
                  <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-3">
                    <span>
                      锁定起飞 ATD: <strong className="text-[#38BDF8]">{formatUtcZulu(activeLeg.atdUtc)}</strong>
                    </span>
                    <span>→</span>
                    <span>
                      当前所选落地 ATA:{' '}
                      <strong className="text-amber-300">
                        {formatUtcZulu(utcInputToIso(timeInputUtc))}
                      </strong>{' '}
                      ({formatAirportLocal(utcInputToIso(timeInputUtc), activeLeg.arrIcao, customAirports)})
                    </span>
                    <span>·</span>
                    <span>
                      计算空中耗时:{' '}
                      <strong className="text-emerald-400">
                        {formatDurationMinutes(
                          diffMinutesUtc(activeLeg.atdUtc, utcInputToIso(timeInputUtc))
                        )}
                      </strong>
                    </span>
                    {(() => {
                      const cd = formatCountdownText(activeLeg.etaUtc);
                      if (!cd) return null;
                      return (
                        <span
                          className={`px-2 py-0.5 rounded ${
                            cd.overdue
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-[#38BDF8]/15 text-[#38BDF8]'
                          }`}
                        >
                          {cd.overdue ? `已超预计落地 ${cd.text}` : `距预计落地 ${cd.text}`}
                        </span>
                      );
                    })()}
                  </div>
                  {isEndBeforeStartUtc(activeLeg.atdUtc, utcInputToIso(timeInputUtc)) && (
                    <div className="text-[11px] text-red-400 font-medium">
                      提示：当前所选落地 ATA 早于起飞 ATD，跨 UTC 零点航班请确认日期是否为次日（+1 Day）。
                    </div>
                  )}
                </div>
              )}
          </div>
        )}
      </div>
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
          {title}
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
            AIRAC {leg.airacCycle}
          </span>
          {isDone ? (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <CheckCircle2 className="w-3 h-3" />
              已落地归档 ({formatDurationMinutes(leg.flightMinutes)})
            </span>
          ) : isActive ? (
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30">
              当前航段
            </span>
          ) : null}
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
            title="点击复制航班号"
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
  dispatches,
  logs,
  routes,
  customAirports,
  onOpenNewDispatch,
  onGoToRoutes,
  onMapSelectRouteForLogbook,
  onMapSelectBlueprintRoute,
  onMapSelectAirportDepartures,
  onMapSelectAirportArrivals,
  onMapSelectAirportInRoutes,
  onDepartOutbound,
  onLandOutbound,
  onUpdateTurnaround,
  onDepartInbound,
  onLandInbound,
  onRevertStep,
  onTerminateAtOutstation,
  onDeleteTask,
}) => {
  const { t } = useI18n();
  const [filterMode, setFilterMode] = useState<'ACTIVE' | 'COMPLETED'>('ACTIVE');

  const activeTasks = dispatches.filter((d) => d.status !== 'COMPLETED');
  const completedTasks = dispatches.filter((d) => d.status === 'COMPLETED');
  const turnaroundCount = activeTasks.filter((d) => d.status === 'TURNAROUND').length;
  const airborneCount = activeTasks.filter(
    (d) => d.status === 'OUTBOUND' || d.status === 'INBOUND'
  ).length;

  const displayedTasks = filterMode === 'ACTIVE' ? activeTasks : completedTasks;

  const getEstMinutes = (task: DispatchTask) => {
    const found = routes.find((r) => r.id === task.routeId);
    return found?.estMinutes || 360;
  };

  return (
    <div className="space-y-6">
      {/* Global Flight Map Overview (Zero-Cost Pure SVG/d3-geo) */}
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

      {/* Top Dispatch Summary & Action Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            {t.dispatch.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            {t.dispatch.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={onGoToRoutes}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 transition"
          >
            <Compass className="w-4 h-4 text-[#38BDF8]" />
            <span>{t.dispatch.pickFromRoutes}</span>
          </button>
          <button
            onClick={onOpenNewDispatch}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/30 text-xs font-semibold text-white shadow-lg shadow-[#006564]/25 transition"
          >
            <Plus className="w-4 h-4" />
            <span>{t.dispatch.newDispatch}</span>
          </button>
        </div>
      </div>

      {/* Status Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#111827] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">{t.dispatch.activeTasks}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-white">
            {activeTasks.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t.dispatch.activeTasksSub}</div>
        </div>

        <div
          className={`rounded-xl p-4 border ${
            turnaroundCount > 0
              ? 'bg-amber-500/10 border-amber-500/50'
              : 'bg-[#111827] border-slate-800'
          }`}
        >
          <div className="text-xs text-amber-300 flex items-center justify-between">
            <span>{t.dispatch.turnaroundTasks}</span>
            {turnaroundCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            )}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-300">
            {turnaroundCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">{t.dispatch.turnaroundTasksSub}</div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-slate-800 p-4">
          <div className="text-xs text-emerald-400">{t.dispatch.airborneTasks}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-400">
            {airborneCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">OUTBOUND / INBOUND</div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-slate-800 p-4">
          <div className="text-xs text-slate-400">{t.dispatch.completedTasks}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#38BDF8]">
            {completedTasks.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t.dispatch.completedTasksSub}</div>
        </div>
      </div>

      {/* Filter Toggle */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setFilterMode('ACTIVE')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
            filterMode === 'ACTIVE'
              ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/40'
              : 'bg-[#111827] text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          {t.dispatch.tabActive} ({activeTasks.length})
        </button>
        <button
          onClick={() => setFilterMode('COMPLETED')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
            filterMode === 'COMPLETED'
              ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/40'
              : 'bg-[#111827] text-slate-400 hover:text-slate-200 border border-slate-800'
          }`}
        >
          {t.dispatch.tabCompleted} ({completedTasks.length})
        </button>
      </div>

      {/* Task List or Empty State */}
      {displayedTasks.length === 0 ? (
        <div className="rounded-2xl bg-[#111827]/90 border border-dashed border-slate-700/80 p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#006564]/25 border border-[#006564]/60 flex items-center justify-center mx-auto text-[#38BDF8]">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-base font-semibold text-white">
              {filterMode === 'ACTIVE'
                ? '当前暂无进行中的执飞或过站任务'
                : '暂无已完结的签派任务'}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {filterMode === 'ACTIVE'
                ? '您可以点击“新建签派任务”或在“国泰航线库”中任选一条往返航线（例如 VHHH ↔ YBCS 凯恩斯 CX147/146），指派主力机 B-LXS 开始执飞。'
                : '完成回程落地或单程落地后，任务会自动归档至此，并将航段写入历史飞行日志。'}
            </p>
          </div>
          {filterMode === 'ACTIVE' && (
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                onClick={onOpenNewDispatch}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 transition"
              >
                <Plus className="w-4 h-4" />
                <span>立即签派新航班</span>
              </button>
              <button
                onClick={onGoToRoutes}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition"
              >
                <Compass className="w-4 h-4 text-[#38BDF8]" />
                <span>浏览 33 组国泰航线</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {displayedTasks.map((task) => (
            <DispatchTaskCard
              key={task.id}
              task={task}
              estMinutes={getEstMinutes(task)}
              customAirports={customAirports}
              onDepartOutbound={onDepartOutbound}
              onLandOutbound={onLandOutbound}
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
    </div>
  );
};
