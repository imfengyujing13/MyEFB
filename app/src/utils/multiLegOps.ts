import {
  AirportMeta,
  CrewRole,
  DispatchTask,
  FlightLogEntry,
  OfpBriefing,
  RouteTag,
  TaskLeg,
} from '../types/efb';
import { addMinutesUtc, diffMinutesUtc, resolveAirportMeta } from './timeUtils';

export function isMultiLegTask(task?: DispatchTask | null): boolean {
  return Boolean(
    task &&
      task.missionPattern === 'MULTI_LEG' &&
      Array.isArray(task.legs) &&
      task.legs.length > 0
  );
}

export function getCurrentMultiLeg(
  task: DispatchTask
): { leg: TaskLeg; index: number; total: number } | null {
  if (!isMultiLegTask(task) || !task.legs) return null;
  const idx = Math.max(0, Math.min(task.legs.length - 1, task.currentLegIndex ?? 0));
  return { leg: task.legs[idx], index: idx, total: task.legs.length };
}

function mirrorLegToLegacyOutbound(task: DispatchTask, leg: TaskLeg): DispatchTask {
  return {
    ...task,
    aircraftReg: leg.aircraftReg,
    aircraftType: leg.aircraftType,
    outboundCrewRole: leg.role,
    outbound: {
      flightNo: leg.flightNumber,
      depIcao: leg.originIcao,
      arrIcao: leg.destIcao,
      altnIcao: leg.altnIcao,
      aircraftReg: leg.aircraftReg,
      aircraftType: leg.aircraftType,
      crewRole: leg.role,
      routeString: leg.routeString || '',
      routeTag: leg.routeTag || '标准航路',
      etdUtc: leg.scheduledEtdUtc,
      etaUtc: leg.scheduledEtaUtc,
      atdUtc: leg.atdUtc,
      ataUtc: leg.ataUtc,
      flightMinutes: leg.durationMin,
      remarks: leg.notes,
      trackPoints: leg.trackPoints,
      ofpBriefing: leg.ofpBriefing,
      loggedId: leg.loggedId,
    },
    outboundLoadsheet: leg.loadsheet,
  };
}

export function departMultiLegTask(
  task: DispatchTask,
  params: {
    atdUtc: string;
    etaUtc?: string;
    aircraftReg?: string;
    aircraftType?: string;
    role?: CrewRole;
    flightNumber?: string;
    routeString?: string;
    routeTag?: RouteTag;
    notes?: string;
    trackPoints?: [number, number][];
    ofpBriefing?: OfpBriefing;
  }
): DispatchTask {
  const cur = getCurrentMultiLeg(task);
  if (!cur || !task.legs) return task;
  const nowIso = new Date().toISOString();
  const nextEta =
    params.etaUtc ||
    addMinutesUtc(params.atdUtc, Math.max(60, cur.leg.plannedBlockMin || 300));

  const updatedLegs = task.legs.map((l, i) =>
    i !== cur.index
      ? l
      : {
          ...l,
          status: 'IN_FLIGHT' as const,
          atdUtc: params.atdUtc,
          scheduledEtaUtc: nextEta,
          aircraftReg: params.aircraftReg || l.aircraftReg,
          aircraftType: params.aircraftType || l.aircraftType,
          role: params.role || l.role,
          flightNumber: params.flightNumber?.trim().toUpperCase() || l.flightNumber,
          routeString:
            params.routeString !== undefined
              ? params.routeString.trim().toUpperCase()
              : l.routeString,
          routeTag: params.routeTag || l.routeTag,
          notes: params.notes !== undefined ? params.notes : l.notes,
          trackPoints:
            params.trackPoints !== undefined ? params.trackPoints : l.trackPoints,
          ofpBriefing:
            params.ofpBriefing !== undefined ? params.ofpBriefing : l.ofpBriefing,
        }
  );

  const activeLeg = updatedLegs[cur.index];
  const isSecondHalf = cur.total >= 4 && cur.index >= Math.floor(cur.total / 2);
  const nextTask: DispatchTask = {
    ...task,
    status: isSecondHalf ? 'INBOUND' : 'OUTBOUND',
    legs: updatedLegs,
    currentLegIndex: cur.index,
    updatedAtUtc: nowIso,
  };
  return mirrorLegToLegacyOutbound(nextTask, activeLeg);
}

export function updateMultiLegTaskField(
  task: DispatchTask,
  legIndex: number,
  patch: Partial<TaskLeg>
): DispatchTask {
  if (!isMultiLegTask(task) || !task.legs) return task;
  if (legIndex < 0 || legIndex >= task.legs.length) return task;
  const nowIso = new Date().toISOString();
  const updatedLegs = task.legs.map((l, i) => (i === legIndex ? { ...l, ...patch } : l));
  const curIdx = Math.max(0, Math.min(updatedLegs.length - 1, task.currentLegIndex ?? 0));
  const nextTask: DispatchTask = {
    ...task,
    legs: updatedLegs,
    updatedAtUtc: nowIso,
  };
  return legIndex === curIdx
    ? mirrorLegToLegacyOutbound(nextTask, updatedLegs[curIdx])
    : nextTask;
}

export function landMultiLegTask(
  task: DispatchTask,
  params: {
    ataUtc: string;
    routeString?: string;
    routeTag?: RouteTag;
    notes?: string;
    trackPoints?: [number, number][];
    ofpBriefing?: OfpBriefing;
    airlineIcao?: string;
    customAirports?: Record<string, AirportMeta>;
  }
): {
  updatedTask: DispatchTask;
  logEntry: FlightLogEntry;
  landedLeg: TaskLeg;
  completedChain: boolean;
} {
  const cur = getCurrentMultiLeg(task);
  if (!cur || !task.legs) {
    throw new Error('Cannot land a non-multi-leg task via landMultiLegTask');
  }
  const nowIso = new Date().toISOString();
  const leg = cur.leg;
  const atdUtc = leg.atdUtc || leg.scheduledEtdUtc;
  const durationMinutes = Math.max(
    1,
    diffMinutesUtc(atdUtc, params.ataUtc) || leg.plannedBlockMin || 180
  );
  const logId = `log-ml-${Date.now()}-${cur.index}-${Math.random().toString(36).slice(2, 6)}`;
  const destMeta = resolveAirportMeta(leg.destIcao, params.customAirports);

  const finalRouteString =
    params.routeString !== undefined
      ? params.routeString.trim().toUpperCase()
      : leg.routeString || '';
  const finalRemarks =
    params.notes !== undefined ? params.notes.trim() : leg.notes || '';
  const finalTrack =
    params.trackPoints !== undefined ? params.trackPoints : leg.trackPoints;

  const logEntry: FlightLogEntry = {
    id: logId,
    dispatchId: task.id,
    flightNo: leg.flightNumber,
    airlineIcao: params.airlineIcao || 'CPA',
    aircraftReg: leg.aircraftReg,
    aircraftType: leg.aircraftType,
    crewRole: leg.role || 'PIC',
    depIcao: leg.originIcao,
    arrIcao: leg.destIcao,
    altnIcao: leg.altnIcao,
    city: destMeta.city || leg.destIcao,
    routeString: finalRouteString,
    routeTag: params.routeTag || leg.routeTag || '标准航路',
    atdUtc,
    ataUtc: params.ataUtc,
    durationMinutes,
    remarks: finalRemarks,
    trackPoints: finalTrack,
    archivedAt: nowIso,
    chainMissionId: task.chainId || task.id,
    legSequenceLabel: `${cur.index + 1}/${cur.total}`,
    isFifthFreedom: Boolean(leg.isFifthFreedom),
    oooi: leg.oooi || task.oooi,
    createdAtUtc: nowIso,
  };

  const completedLeg: TaskLeg = {
    ...leg,
    status: 'COMPLETED',
    ataUtc: params.ataUtc,
    durationMin: durationMinutes,
    routeString: finalRouteString,
    routeTag: params.routeTag || leg.routeTag || '标准航路',
    notes: finalRemarks,
    trackPoints: finalTrack,
    ofpBriefing: params.ofpBriefing ?? leg.ofpBriefing,
    loggedId: logId,
  };

  const updatedLegs = task.legs.map((l, i) => (i === cur.index ? completedLeg : l));
  const hasNextLeg = cur.index < cur.total - 1;

  if (hasNextLeg) {
    const nextIdx = cur.index + 1;
    const nextLeg = updatedLegs[nextIdx];
    const nextTask: DispatchTask = {
      ...task,
      status: 'TURNAROUND',
      currentLegIndex: nextIdx,
      currentParkedIcao: leg.destIcao,
      turnaroundMinutes: leg.turnaroundMinAfter || 165,
      legs: updatedLegs,
      updatedAtUtc: nowIso,
    };
    return {
      updatedTask: mirrorLegToLegacyOutbound(nextTask, nextLeg),
      logEntry,
      landedLeg: completedLeg,
      completedChain: false,
    };
  }

  const finishedTask: DispatchTask = {
    ...task,
    status: 'COMPLETED',
    currentLegIndex: cur.index,
    currentParkedIcao: leg.destIcao,
    legs: updatedLegs,
    updatedAtUtc: nowIso,
  };
  return {
    updatedTask: mirrorLegToLegacyOutbound(finishedTask, completedLeg),
    logEntry,
    landedLeg: completedLeg,
    completedChain: true,
  };
}

export function undoMultiLegStep(task: DispatchTask): {
  updatedTask: DispatchTask;
  removeLogId?: string;
} | null {
  const cur = getCurrentMultiLeg(task);
  if (!cur || !task.legs) return null;
  const nowIso = new Date().toISOString();

  // Case A: Current leg is IN_FLIGHT -> revert to SCHEDULED (leg 0) or TURNAROUND (leg > 0)
  if (cur.leg.status === 'IN_FLIGHT') {
    const revertedLeg: TaskLeg = {
      ...cur.leg,
      status: 'SCHEDULED',
      atdUtc: undefined,
    };
    const updatedLegs = task.legs.map((l, i) => (i === cur.index ? revertedLeg : l));
    const nextTask: DispatchTask = {
      ...task,
      status: cur.index === 0 ? 'SCHEDULED' : 'TURNAROUND',
      currentParkedIcao: cur.leg.originIcao,
      legs: updatedLegs,
      updatedAtUtc: nowIso,
    };
    return { updatedTask: mirrorLegToLegacyOutbound(nextTask, revertedLeg) };
  }

  // Case B: Parked in TURNAROUND waiting for leg k (k > 0) -> revert leg k-1 back to IN_FLIGHT & remove its log
  if (task.status === 'TURNAROUND' && cur.index > 0) {
    const prevIdx = cur.index - 1;
    const prevLeg = task.legs[prevIdx];
    const removeLogId = prevLeg.loggedId;
    const restoredPrev: TaskLeg = {
      ...prevLeg,
      status: 'IN_FLIGHT',
      ataUtc: undefined,
      durationMin: undefined,
      loggedId: undefined,
    };
    const updatedLegs = task.legs.map((l, i) => (i === prevIdx ? restoredPrev : l));
    const isSecondHalf = cur.total >= 4 && prevIdx >= Math.floor(cur.total / 2);
    const nextTask: DispatchTask = {
      ...task,
      status: isSecondHalf ? 'INBOUND' : 'OUTBOUND',
      currentLegIndex: prevIdx,
      currentParkedIcao: undefined,
      legs: updatedLegs,
      updatedAtUtc: nowIso,
    };
    return {
      updatedTask: mirrorLegToLegacyOutbound(nextTask, restoredPrev),
      removeLogId,
    };
  }

  return null;
}
