import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Info, RefreshCw, X } from 'lucide-react';
import { AircraftDetailModal } from './components/AircraftDetailModal';
import { AirlineHubModal } from './components/AirlineHubModal';
import { DispatchModal } from './components/DispatchModal';
import { DispatchView } from './components/DispatchView';
import { FidsBoardModal } from './components/FidsBoardModal';
import { FleetView } from './components/FleetView';
import { HeaderBar } from './components/HeaderBar';
import { LogbookView } from './components/LogbookView';
import { OccDispatchModal } from './components/OccDispatchModal';
import { OnboardingModal, OnboardingResult } from './components/OnboardingModal';
import { RoutesView } from './components/RoutesView';
import { CloudSyncStatus, SyncConflictState, SyncModal } from './components/SyncModal';
import { AIRLINE_PRESETS, AirlinePreset, DEFAULT_PILOT_PROFILE } from './data/airlinePresets';
import { useI18n } from './i18n/I18nContext';
import {
  fetchCloudSnapshot,
  formatSupabaseError,
  upsertCloudSnapshot,
} from './services/cloudSyncService';
import { storageService } from './services/storageService';
import { isSupabaseConfigured, supabase } from './services/supabaseClient';
import {
  applyStaleHeartbeatCheck,
  hasAnyOoooIData,
  mergeOoooIEvents,
  parseTelemetryReplayJson,
  pollTelemetrySnapshot,
  recomputeOoooIDurations,
} from './services/telemetryService';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DispatchLegPlan,
  DispatchTask,
  FlightLogEntry,
  LiveSimTelemetrySnapshot,
  LogbookFilterPreset,
  NavTab,
  PilotProfile,
  RoutePair,
  TripType,
} from './types/efb';
import {
  getActiveTaskRegistration,
  inferAirlineIcao,
  reconcileFleetFromLogs,
} from './utils/fleetReconcile';
import { exportFlightLogsToCsv } from './utils/flightOpsUtils';
import {
  AircraftUpcomingFlight,
  computeLivingFleetSnapshot,
} from './utils/livingFleetEngine';
import {
  buildDispatchFromScheduledSlot,
  computeLoadsheetForMission,
  getPilotLocationState,
} from './utils/occScheduler';
import {
  CompanyNetworkEntry,
  getOccupiedAircraftRegForTask,
  resolveOvernightReturnAlignment,
  roundUpToScheduleStep,
  ScheduledFlightSlot,
  UpcomingReturnFlightOption,
} from './utils/scheduleTimetableEngine';
import {
  ensureRouteUnlockedOnLanding,
  purgeUnflownSeedRoutes,
} from './utils/routeBookUtils';
import {
  departMultiLegTask,
  getCurrentMultiLeg,
  isMultiLegTask,
  landMultiLegTask,
  undoMultiLegStep,
  updateMultiLegTaskField,
} from './utils/multiLegOps';
import {
  addMinutesUtc,
  diffMinutesUtc,
  formatDurationMinutes,
  getActiveClockDate,
} from './utils/timeUtils';

function parseTabFromHash(): NavTab {
  const hash = window.location.hash.replace('#/', '').replace('#', '');
  if (hash === 'routes' || hash === 'fleet' || hash === 'logbook' || hash === 'dispatch') {
    return hash;
  }
  return 'dispatch';
}

export const App: React.FC = () => {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<NavTab>(() => parseTabFromHash());
  const [isReady, setIsReady] = useState<boolean>(false);

  const [profile, setProfile] = useState<PilotProfile>(DEFAULT_PILOT_PROFILE);
  const [fleet, setFleet] = useState<Aircraft[]>([]);
  const [routes, setRoutes] = useState<RoutePair[]>([]);
  const [dispatches, setDispatches] = useState<DispatchTask[]>([]);
  const [logs, setLogs] = useState<FlightLogEntry[]>([]);
  const [customAirports, setCustomAirports] = useState<Record<string, AirportMeta>>({});

  // Modals & Cross-Tab Map Filter State
  const [hubModalOpen, setHubModalOpen] = useState<boolean>(false);
  const [dispatchModalOpen, setDispatchModalOpen] = useState<boolean>(false);
  const [occModalOpen, setOccModalOpen] = useState<boolean>(false);
  const [occInitialOptions, setOccInitialOptions] = useState<{
    multiLegOnly?: boolean;
    focusDestIcao?: string;
  } | null>(null);
  const [fidsModalOpen, setFidsModalOpen] = useState<boolean>(false);
  const [fidsInitialOptions, setFidsInitialOptions] = useState<{
    searchQuery?: string;
    category?: 'ALL' | 'PAX' | 'CARGO';
    windowHours?: 6 | 24;
  } | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState<boolean>(false);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState<boolean>(false);
  const [onboardingIsReopen, setOnboardingIsReopen] = useState<boolean>(false);
  const [inspectedAircraftReg, setInspectedAircraftReg] = useState<string | null>(null);
  const [livingFleetTickMs, setLivingFleetTickMs] = useState<number>(() => Date.now());
  const [liveTelemetry, setLiveTelemetry] = useState<LiveSimTelemetrySnapshot | null>(null);
  const telemetryTableMissingRef = useRef<boolean>(false);
  const [logbookMapFilter, setLogbookMapFilter] = useState<LogbookFilterPreset | null>(null);
  const [routesMapFilterIcao, setRoutesMapFilterIcao] = useState<string | null>(null);

  // Cloud Sync State
  const [cloudUser, setCloudUser] = useState<{ id: string; email: string } | null>(null);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('offline');
  const [lastSyncedUtc, setLastSyncedUtc] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncConflict, setSyncConflict] = useState<SyncConflictState | null>(null);
  const pushTimerRef = useRef<number | null>(null);
  const isHydratingFromCloudRef = useRef<boolean>(false);
  const [modalRoute, setModalRoute] = useState<RoutePair | null>(null);
  const [modalTripType, setModalTripType] = useState<TripType>('ROUND_TRIP');
  const [modalAircraftReg, setModalAircraftReg] = useState<string | undefined>(undefined);
  const [modalOutstationIcao, setModalOutstationIcao] = useState<string | null>(null);

  // Toast Notification & PWA Update Banner
  const [toast, setToast] = useState<{ message: string; tone?: 'success' | 'info' } | null>(
    null
  );
  const [waitingSwReg, setWaitingSwReg] = useState<ServiceWorkerRegistration | null>(null);
  const [pwaBannerDismissed, setPwaBannerDismissed] = useState<boolean>(false);

  // Refresh Living Fleet live tick when Sim Clock changes or periodically while viewing Fleet / Dossier
  useEffect(() => {
    setLivingFleetTickMs(Date.now());
  }, [
    profile.clockMode,
    profile.simAnchorUtc,
    profile.realAnchorMs,
    profile.simRate,
    profile.simPaused,
    profile.livingFleetEnabled,
  ]);

  useEffect(() => {
    if (activeTab !== 'fleet' && !inspectedAircraftReg && !fidsModalOpen) return;
    const timer = window.setInterval(() => setLivingFleetTickMs(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, [activeTab, inspectedAircraftReg, fidsModalOpen]);

  // P20 Optional MSFS Telemetry Polling (OFF by default; zero re-renders on unchanged frames; graceful missing-table fallback)
  useEffect(() => {
    const mode = profile.telemetryMode || 'OFF';
    if (!profile.telemetryEnabled || mode === 'OFF' || mode === 'REPLAY') {
      if (!profile.telemetryEnabled) setLiveTelemetry(null);
      return;
    }
    telemetryTableMissingRef.current = false;
    let cancelled = false;

    const runPoll = async () => {
      if (cancelled) return;
      if (mode === 'SUPABASE' && telemetryTableMissingRef.current) return;
      const res = await pollTelemetrySnapshot(mode, {
        localPort: profile.telemetryLocalPort || 18765,
      });
      if (cancelled) return;
      if (res.tableMissing) {
        telemetryTableMissingRef.current = true;
        return;
      }
      if (res.snapshot) {
        setLiveTelemetry((prev) => {
          if (
            prev &&
            prev.sessionId === res.snapshot!.sessionId &&
            prev.updatedAtRealMs === res.snapshot!.updatedAtRealMs &&
            prev.simTimeUtc === res.snapshot!.simTimeUtc &&
            prev.phase === res.snapshot!.phase &&
            prev.warnings.join(',') === res.snapshot!.warnings.join(',')
          ) {
            return prev;
          }
          return res.snapshot;
        });
      }
    };

    runPoll();
    const intervalMs = mode === 'LOCAL_POLL' ? 4000 : 25_000;
    const timer = window.setInterval(runPoll, intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [profile.telemetryEnabled, profile.telemetryMode, profile.telemetryLocalPort]);

  // Stale heartbeat watcher (>180s without fresh frame in active flight phase)
  useEffect(() => {
    if (!liveTelemetry || liveTelemetry.source === 'MOCK_REPLAY') return;
    const timer = window.setInterval(() => {
      setLiveTelemetry((prev) => applyStaleHeartbeatCheck(prev, Date.now()));
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [liveTelemetry?.sessionId, liveTelemetry?.source]);

  // Optional Auto-Sync Sim Clock from live telemetry frame (only when drift >= 20s or pause changes)
  useEffect(() => {
    if (!profile.telemetryEnabled || !profile.telemetryAutoSyncSimTime || !liveTelemetry?.simTimeUtc) {
      return;
    }
    const incomingMs = Date.parse(liveTelemetry.simTimeUtc);
    if (!Number.isFinite(incomingMs)) return;
    const currentSimMs = getActiveClockDate(profile, Date.now()).getTime();
    const isPausedFrame = liveTelemetry.warnings.includes('PAUSED');
    const driftMs = Math.abs(incomingMs - currentSimMs);
    if (driftMs < 20_000 && Boolean(profile.simPaused) === isPausedFrame && profile.clockMode === 'SIM') {
      return;
    }
    updateProfile({
      ...profile,
      clockMode: 'SIM',
      simAnchorUtc: liveTelemetry.simTimeUtc,
      realAnchorMs: Date.now(),
      simPaused: isPausedFrame,
    });
  }, [
    liveTelemetry?.simTimeUtc,
    liveTelemetry?.warnings,
    profile.telemetryEnabled,
    profile.telemetryAutoSyncSimTime,
  ]);

  const handleImportTelemetryReplay = (rawJson: string): { ok: boolean; message: string } => {
    try {
      const bundle = parseTelemetryReplayJson(rawJson);
      setLiveTelemetry(bundle.latest);
      updateProfile({
        ...profile,
        telemetryEnabled: true,
        telemetryMode: 'REPLAY',
      });
      const msg =
        locale === 'zh-CN'
          ? `已加载模拟回放 (${bundle.scenario || 'REPLAY'} · ${bundle.snapshots.length} 帧)`
          : `Loaded replay (${bundle.scenario || 'REPLAY'} · ${bundle.snapshots.length} frames)`;
      showToast(msg, 'info');
      return { ok: true, message: msg };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid replay JSON';
      return { ok: false, message: msg };
    }
  };

  const handleClearLiveTelemetry = () => {
    setLiveTelemetry(null);
  };

  const livingFleetOverview = useMemo(
    () =>
      computeLivingFleetSnapshot(
        fleet,
        dispatches,
        logs,
        routes,
        profile,
        getActiveClockDate(profile, livingFleetTickMs).getTime(),
        customAirports
      ),
    [fleet, dispatches, logs, routes, profile, livingFleetTickMs, customAirports]
  );

  useEffect(() => {
    const onSwUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ registration?: ServiceWorkerRegistration }>).detail;
      if (detail?.registration) {
        setWaitingSwReg(detail.registration);
        setPwaBannerDismissed(false);
      }
    };
    window.addEventListener('myefb:sw-update-available', onSwUpdate);
    return () => window.removeEventListener('myefb:sw-update-available', onSwUpdate);
  }, []);

  const handleApplyPwaUpdate = () => {
    if (!waitingSwReg?.waiting) {
      window.location.reload();
      return;
    }
    let reloaded = false;
    const onControllerChange = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange, {
      once: true,
    });
    waitingSwReg.waiting.postMessage({ type: 'SKIP_WAITING' });
    // Safety fallback if controllerchange does not fire within 1.5s
    window.setTimeout(onControllerChange, 1500);
  };

  const showToast = (message: string, tone: 'success' | 'info' = 'success') => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  };

  // Initial Load from Storage Service (auto-seeds or migrates v1 -> v2)
  useEffect(() => {
    storageService.loadSnapshot().then((snap) => {
      setProfile(snap.profile);
      setFleet(snap.fleet);
      setRoutes(snap.routes);
      setDispatches(snap.dispatches);
      setLogs(snap.logs);
      setCustomAirports(snap.customAirports);
      setIsReady(true);
      if (snap.profile.onboardingCompleted === false) {
        setOnboardingIsReopen(false);
        setOnboardingModalOpen(true);
      }
    });
  }, []);

  const applyHydratedSnapshot = useCallback((snap: Awaited<ReturnType<typeof storageService.loadSnapshot>>) => {
    isHydratingFromCloudRef.current = true;
    setProfile(snap.profile);
    setFleet(snap.fleet);
    setRoutes(snap.routes);
    setDispatches(snap.dispatches);
    setLogs(snap.logs);
    setCustomAirports(snap.customAirports);
    window.setTimeout(() => {
      isHydratingFromCloudRef.current = false;
    }, 100);
  }, []);

  const pushCurrentLocalToCloud = useCallback(
    async (userId: string) => {
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const localSnap = await storageService.loadSnapshot();
        const { updatedAt } = await upsertCloudSnapshot(userId, localSnap);
        setLastSyncedUtc(updatedAt);
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus('error');
        setSyncError(formatSupabaseError(err, locale));
      }
    },
    [locale]
  );

  const pullCloudToLocal = useCallback(
    async (userId: string, silentIfMissing = false) => {
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const record = await fetchCloudSnapshot(userId);
        if (!record) {
          if (!silentIfMissing) {
            await pushCurrentLocalToCloud(userId);
          } else {
            setSyncStatus('synced');
          }
          return;
        }
        const prevCloudSeedVer = record.snapshot.syncedSeedCatalogVersion ?? 0;
        const hydrated = await storageService.hydrateFromCloudSnapshot(record.snapshot);
        applyHydratedSnapshot(hydrated);
        if (prevCloudSeedVer < (hydrated.syncedSeedCatalogVersion ?? 0)) {
          await pushCurrentLocalToCloud(userId);
        } else {
          setLastSyncedUtc(record.updatedAt);
          setSyncStatus('synced');
        }
      } catch (err) {
        setSyncStatus('error');
        setSyncError(formatSupabaseError(err, locale));
      }
    },
    [applyHydratedSnapshot, locale, pushCurrentLocalToCloud]
  );

  // Restore Supabase session on mount
  useEffect(() => {
    if (!isReady || !isSupabaseConfigured || !supabase) return;

    supabase.auth.getSession().then(async ({ data }) => {
      const user = data.session?.user;
      if (user) {
        setCloudUser({ id: user.id, email: user.email || '' });
        await pullCloudToLocal(user.id, true);
      }
    });
  }, [isReady, pullCloudToLocal]);

  // Debounced auto-push (~1.8s) whenever state changes while signed in
  const scheduleCloudPush = useCallback(() => {
    if (!cloudUser || syncConflict || isHydratingFromCloudRef.current) return;
    if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
    setSyncStatus('syncing');
    pushTimerRef.current = window.setTimeout(() => {
      void pushCurrentLocalToCloud(cloudUser.id);
    }, 1800);
  }, [cloudUser, pushCurrentLocalToCloud, syncConflict]);

  // Auto-learn SimBrief Saved Airframe Internal ID from fetched OFPs:
  // Strict priority: write to matching child aircraft registration FIRST; only fall back to parent type if no reg match.
  useEffect(() => {
    const onLearnedAirframe = (e: Event) => {
      const detail = (
        e as CustomEvent<{ aircraftType?: string; airframeId?: string; aircraftReg?: string }>
      ).detail;
      const acType = detail?.aircraftType?.trim().toUpperCase();
      const airframeId = detail?.airframeId?.trim();
      const acReg = detail?.aircraftReg?.trim().toUpperCase();
      if (!airframeId) return;

      if (acReg) {
        let learnedOnTail = false;
        setFleet((prev) => {
          const idx = prev.findIndex((a) => a.registration.toUpperCase() === acReg);
          if (idx === -1) return prev;
          if (prev[idx].simbriefAirframeId === airframeId) {
            learnedOnTail = true;
            return prev;
          }
          learnedOnTail = true;
          const next = prev.map((a, i) =>
            i === idx ? { ...a, simbriefAirframeId: airframeId } : a
          );
          void storageService.saveFleet(next).then(scheduleCloudPush);
          showToast(
            locale === 'zh-CN'
              ? `已自动绑定子机模 ${acReg} (${airframeId})`
              : `Auto-bound child airframe ${acReg} (${airframeId})`,
            'info'
          );
          return next;
        });
        if (learnedOnTail) return;
      }

      if (!acType) return;
      setProfile((prev) => {
        const existing = prev.simbriefAirframesByType?.[acType];
        if (existing) return prev;
        const nextProfile: PilotProfile = {
          ...prev,
          simbriefAirframesByType: {
            ...(prev.simbriefAirframesByType || {}),
            [acType]: airframeId,
          },
        };
        void storageService.saveProfile(nextProfile).then(scheduleCloudPush);
        showToast(
          locale === 'zh-CN'
            ? `已自动记住机型 ${acType} 默认 Airframe (${airframeId})`
            : `Auto-learned default Airframe for ${acType} (${airframeId})`,
          'info'
        );
        return nextProfile;
      });
    };
    window.addEventListener('myefb:simbrief-airframe-learned', onLearnedAirframe);
    return () => window.removeEventListener('myefb:simbrief-airframe-learned', onLearnedAirframe);
  }, [locale, scheduleCloudPush]);

  // Check cloud updates on tab focus or network reconnect
  useEffect(() => {
    if (!cloudUser || !supabase || syncConflict) return;

    const checkCloudUpdates = async () => {
      if (document.visibilityState !== 'visible' || pushTimerRef.current) return;
      try {
        const record = await fetchCloudSnapshot(cloudUser.id);
        if (
          record &&
          lastSyncedUtc &&
          new Date(record.updatedAt).getTime() > new Date(lastSyncedUtc).getTime() + 1500
        ) {
          const prevCloudSeedVer = record.snapshot.syncedSeedCatalogVersion ?? 0;
          const hydrated = await storageService.hydrateFromCloudSnapshot(record.snapshot);
          applyHydratedSnapshot(hydrated);
          if (prevCloudSeedVer < (hydrated.syncedSeedCatalogVersion ?? 0)) {
            await pushCurrentLocalToCloud(cloudUser.id);
          } else {
            setLastSyncedUtc(record.updatedAt);
            setSyncStatus('synced');
          }
          showToast(locale === 'zh-CN' ? '已自动拉取云端最新飞行快照' : 'Synced latest cloud snapshot', 'info');
        }
      } catch {
        // silent background check
      }
    };

    document.addEventListener('visibilitychange', checkCloudUpdates);
    window.addEventListener('online', checkCloudUpdates);
    return () => {
      document.removeEventListener('visibilitychange', checkCloudUpdates);
      window.removeEventListener('online', checkCloudUpdates);
    };
  }, [applyHydratedSnapshot, cloudUser, lastSyncedUtc, locale, syncConflict]);

  const handleSignedIn = async (userId: string, email: string) => {
    setCloudUser({ id: userId, email });
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const localSnap = await storageService.loadSnapshot();
      const cloudRecord = await fetchCloudSnapshot(userId);

      if (!cloudRecord) {
        await pushCurrentLocalToCloud(userId);
        showToast(locale === 'zh-CN' ? '已登录并初始化云端快照' : 'Signed in & initialized cloud snapshot');
        return;
      }

      const localHasFlightData = localSnap.dispatches.length > 0 || localSnap.logs.length > 0;
      const cloudHasFlightData =
        (cloudRecord.snapshot.dispatches?.length || 0) > 0 ||
        (cloudRecord.snapshot.logs?.length || 0) > 0;

      if (localHasFlightData && cloudHasFlightData) {
        // First-login safety: ask user instead of silently overwriting
        setSyncConflict({
          userId,
          email,
          localSnapshot: localSnap,
          cloudSnapshot: cloudRecord.snapshot,
          cloudUpdatedAt: cloudRecord.updatedAt,
        });
        setSyncStatus('synced');
        return;
      }

      if (cloudHasFlightData || !localHasFlightData) {
        const prevCloudSeedVer = cloudRecord.snapshot.syncedSeedCatalogVersion ?? 0;
        const hydrated = await storageService.hydrateFromCloudSnapshot(cloudRecord.snapshot);
        applyHydratedSnapshot(hydrated);
        if (prevCloudSeedVer < (hydrated.syncedSeedCatalogVersion ?? 0)) {
          await pushCurrentLocalToCloud(userId);
        } else {
          setLastSyncedUtc(cloudRecord.updatedAt);
          setSyncStatus('synced');
        }
        showToast(locale === 'zh-CN' ? '已从云端拉取您的飞行数据' : 'Pulled your flight data from cloud');
      } else {
        await pushCurrentLocalToCloud(userId);
        showToast(locale === 'zh-CN' ? '已将本地执飞数据同步至云端' : 'Uploaded local data to cloud');
      }
    } catch (err) {
      setSyncStatus('error');
      setSyncError(formatSupabaseError(err, locale));
    }
  };

  const handleSignOut = async () => {
    if (pushTimerRef.current) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    if (supabase) {
      await supabase.auth.signOut();
    }
    setCloudUser(null);
    setSyncStatus('offline');
    setLastSyncedUtc(null);
    setSyncError(null);
    setSyncConflict(null);
    showToast(locale === 'zh-CN' ? '已退出云端账号，切换回本地模式' : 'Signed out (local mode)', 'info');
  };

  // Sync Hash Navigation
  useEffect(() => {
    const onHashChange = () => setActiveTab(parseTabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    window.location.hash = `/${tab}`;
  };

  // Persistence Helpers
  const updateProfile = (next: PilotProfile) => {
    setProfile(next);
    void storageService.saveProfile(next).then(scheduleCloudPush);
  };

  const updateFleet = (next: Aircraft[]) => {
    setFleet(next);
    void storageService.saveFleet(next).then(scheduleCloudPush);
  };

  const handleSelectClockAirport = (icao: string) => {
    updateProfile({ ...profile, clockAirportIcao: icao });
  };

  const handleSaveSimbriefUsername = (username: string) => {
    updateProfile({ ...profile, simbriefUsername: username.trim() });
  };

  const handleScheduleReturnLeg = (completedTask: DispatchTask) => {
    const matchedRoute =
      routes.find((r) => r.id === completedTask.routeId) ||
      routes.find(
        (r) =>
          r.destIcao === completedTask.outbound?.arrIcao ||
          r.outboundFlightNo === completedTask.outbound?.flightNo
      ) ||
      null;
    setModalRoute(matchedRoute);
    setModalTripType('ONE_WAY_IN');
    setModalAircraftReg(completedTask.aircraftReg);
    setDispatchModalOpen(true);
  };

  const handleImportPreset = (preset: AirlinePreset) => {
    const existingRegs = new Set(fleet.map((a) => a.registration.toUpperCase()));
    const mergedFleet = [
      ...fleet,
      ...structuredClone(preset.fleet).filter(
        (a) => !existingRegs.has(a.registration.toUpperCase())
      ),
    ];
    const reconciled = reconcileFleetFromLogs(
      mergedFleet,
      logs,
      dispatches,
      profile.homeBase || 'VHHH',
      true
    );

    const existingRouteKeys = new Set(
      routes.map((r) => `${r.hubIcao}-${r.destIcao}-${r.outboundFlightNo}`)
    );
    const mergedRoutes = [
      ...structuredClone(preset.routes).filter(
        (r) => !existingRouteKeys.has(`${r.hubIcao}-${r.destIcao}-${r.outboundFlightNo}`)
      ),
      ...routes,
    ];
    updateFleet(reconciled);
    updateRoutes(mergedRoutes);
    showToast(
      locale === 'zh-CN'
        ? `已安全导入 ${preset.airlineNameZh}（+${preset.fleet.length} 架 / +${preset.routes.length} 组航线），原有日志与统计完好保留`
        : `Imported ${preset.airlineName} (+${preset.fleet.length} aircraft / +${preset.routes.length} routes)`
    );
  };

  const handleRemovePreset = (preset: AirlinePreset) => {
    const targetIcao = preset.airlineIcao.toUpperCase();
    const activeRegs = new Set(
      dispatches
        .filter((d) => d.status !== 'COMPLETED')
        .map((d) => getActiveTaskRegistration(d).toUpperCase())
    );

    const keptFleet = fleet.filter((ac) => {
      const acAirline = (ac.airlineIcao || 'CPA').toUpperCase();
      if (acAirline !== targetIcao) return true;
      // Never remove an aircraft currently assigned to an active task
      return activeRegs.has(ac.registration.toUpperCase());
    });
    const removedAcCount = fleet.length - keptFleet.length;

    const keptRoutes = routes.filter(
      (r) => (r.airlineIcao || 'CPA').toUpperCase() !== targetIcao
    );
    const removedRouteCount = routes.length - keptRoutes.length;

    const reconciled = reconcileFleetFromLogs(
      keptFleet,
      logs,
      dispatches,
      profile.homeBase || 'VHHH',
      false
    );

    updateFleet(reconciled);
    updateRoutes(keptRoutes);
    showToast(
      locale === 'zh-CN'
        ? `已移除 ${preset.airlineNameZh} 预设（移除 ${removedAcCount} 架空闲飞机与 ${removedRouteCount} 条航线，历史日志完整保留）`
        : `Removed ${preset.airlineName} preset (${removedAcCount} idle aircraft, ${removedRouteCount} routes; logs preserved)`,
      'info'
    );
  };

  const handleResetFleetAndRoutes = () => {
    const cpaPreset = AIRLINE_PRESETS[0];
    const reconciled = reconcileFleetFromLogs(
      structuredClone(cpaPreset.fleet),
      logs,
      dispatches,
      cpaPreset.homeBase,
      true
    );
    updateFleet(reconciled);
    updateRoutes(structuredClone(cpaPreset.routes));
    updateProfile({
      ...profile,
      homeBase: cpaPreset.homeBase,
      clockAirportIcao: cpaPreset.homeBase,
      activeAirlineId: cpaPreset.id,
      airlineIcao: cpaPreset.airlineIcao,
      airlineName: cpaPreset.airlineName,
      callsignPrefix: cpaPreset.callsignPrefix,
      themeAccent: cpaPreset.themeAccent,
    });
    showToast(
      locale === 'zh-CN'
        ? '已重置机队与航线为默认国泰预设，并自动从飞行日志恢复全部累计统计'
        : 'Reset fleet & routes to default CPA preset and restored stats from Logbook'
    );
  };

  const handleSyncFleetFromLogs = () => {
    const reconciled = reconcileFleetFromLogs(
      fleet,
      logs,
      dispatches,
      profile.homeBase || 'VHHH',
      true
    );
    updateFleet(reconciled);
    const totalMins = reconciled.reduce((acc, a) => acc + a.totalMinutes, 0);
    showToast(
      locale === 'zh-CN'
        ? `已从 ${logs.length} 条飞行日志校准机队统计（总工时 ${formatDurationMinutes(totalMins)}）`
        : `Synced fleet stats from ${logs.length} logs (${formatDurationMinutes(totalMins)} total)`
    );
  };

  const updateRoutes = (next: RoutePair[], purgedSeedRoutes?: boolean) => {
    setRoutes(next);
    void storageService.saveRoutes(next, purgedSeedRoutes).then(scheduleCloudPush);
  };

  const handleToggleFavoriteRoute = (routeId: string) => {
    const next = routes.map((r) =>
      r.id === routeId ? { ...r, isFavorite: !r.isFavorite } : r
    );
    updateRoutes(next);
  };

  const handlePurgeUnflownSeeds = () => {
    const { nextRoutes, removedCount } = purgeUnflownSeedRoutes(routes, logs, dispatches);
    updateRoutes(nextRoutes, true);
    showToast(
      locale === 'zh-CN'
        ? `已清理 ${removedCount} 条未飞预设航线，日志与收藏保持不变`
        : `Removed ${removedCount} unflown preset routes; logs & favorites kept`,
      'info'
    );
  };

  const handleCompleteOnboarding = (res: OnboardingResult) => {
    const nextFleet =
      logs.length > 0
        ? [
            ...fleet,
            ...res.starterFleet.filter(
              (sf) => !fleet.some((f) => f.registration.toUpperCase() === sf.registration.toUpperCase())
            ),
          ]
        : res.starterFleet;
    const reconciledFleet = reconcileFleetFromLogs(
      nextFleet,
      logs,
      dispatches,
      res.profile.homeBase || 'VHHH',
      false
    );

    const personalExisting =
      logs.length > 0 || onboardingIsReopen
        ? routes.filter(
            (r) =>
              r.isFavorite ||
              r.source === 'USER' ||
              r.source === 'OCC' ||
              r.source === 'EXPLORE' ||
              logs.some(
                (l) =>
                  (l.depIcao === r.hubIcao && l.arrIcao === r.destIcao) ||
                  (l.depIcao === r.destIcao && l.arrIcao === r.hubIcao)
              )
          )
        : [];

    const mergedRoutes = [...personalExisting];
    for (const sr of res.starterRoutes) {
      if (
        !mergedRoutes.some(
          (r) =>
            r.hubIcao.toUpperCase() === sr.hubIcao.toUpperCase() &&
            r.destIcao.toUpperCase() === sr.destIcao.toUpperCase()
        )
      ) {
        mergedRoutes.push(sr);
      }
    }

    updateProfile(res.profile);
    updateFleet(reconciledFleet);
    updateRoutes(mergedRoutes, res.purgedSeedRoutes);
    setOnboardingModalOpen(false);
    showToast(
      locale === 'zh-CN'
        ? `已就绪 · ${res.profile.airlineName} (${res.profile.homeBase})`
        : `Ready · ${res.profile.airlineName} (${res.profile.homeBase})`
    );
  };

  const handleSkipOnboarding = () => {
    if (!profile.onboardingCompleted) {
      updateProfile({ ...profile, onboardingCompleted: true });
    }
    setOnboardingModalOpen(false);
  };

  const updateDispatches = (next: DispatchTask[]) => {
    setDispatches(next);
    void storageService.saveDispatches(next).then(scheduleCloudPush);
  };

  const updateLogs = (next: FlightLogEntry[]) => {
    setLogs(next);
    void storageService.saveLogs(next).then(scheduleCloudPush);
  };

  // --- Dispatch Lifecycle Actions ---
  const handleCreateDispatch = (newTask: DispatchTask) => {
    const next = [newTask, ...dispatches];
    updateDispatches(next);
    setDispatchModalOpen(false);
    handleSelectTab('dispatch');
    showToast(
      `已签派 ${newTask.aircraftReg} 执飞 ${
        newTask.outbound?.flightNo || newTask.inbound?.flightNo
      } (${newTask.city})`
    );
  };

  const handleAcceptOccMission = (
    newTask: DispatchTask,
    newRoute?: RoutePair,
    destAirportMeta?: AirportMeta
  ) => {
    if (newRoute) {
      const exists = routes.some(
        (r) =>
          r.hubIcao.toUpperCase() === newRoute.hubIcao.toUpperCase() &&
          r.destIcao.toUpperCase() === newRoute.destIcao.toUpperCase()
      );
      if (!exists) {
        updateRoutes([newRoute, ...routes]);
      }
    }
    if (destAirportMeta) {
      const nextAirports = { ...customAirports, [destAirportMeta.icao]: destAirportMeta };
      setCustomAirports(nextAirports);
      void storageService.saveCustomAirports(nextAirports);
    }
    const duplicateClaim =
      newTask.scheduledSlotId &&
      dispatches.some(
        (d) => d.status !== 'COMPLETED' && d.scheduledSlotId === newTask.scheduledSlotId
      );
    if (duplicateClaim) {
      setOccModalOpen(false);
      showToast(
        locale === 'zh-CN' ? '该班次已在您的待执行预约队列中' : 'This slot is already claimed',
        'info'
      );
      return;
    }
    const next = [newTask, ...dispatches];
    updateDispatches(next);
    setOccModalOpen(false);
    handleSelectTab('dispatch');
    showToast(
      locale === 'zh-CN'
        ? `${newTask.scheduledSlotId ? '已预约接班' : '已接取 OCC 任务'}：${
            newTask.outbound?.flightNo || ''
          } · ${newTask.aircraftReg} (${newTask.city})`
        : `${newTask.scheduledSlotId ? 'Claimed slot' : 'Accepted OCC mission'}: ${
            newTask.outbound?.flightNo || ''
          } · ${newTask.aircraftReg} (${newTask.city})`
    );
  };

  const handleClaimScheduledSlot = (slot: ScheduledFlightSlot, roundTrip = true) => {
    if (
      dispatches.some(
        (d) =>
          d.status !== 'COMPLETED' &&
          (d.scheduledSlotId === slot.slotId || d.scheduledInboundSlotId === slot.slotId)
      )
    ) {
      showToast(
        locale === 'zh-CN' ? '该班次已在预约队列中' : 'Slot already claimed',
        'info'
      );
      return;
    }
    const built = buildDispatchFromScheduledSlot(slot, livingFleetOverview.timetable, {
      profile,
      fleet,
      customAirports,
      roundTripIfAvailable: roundTrip,
      saveRoute: false,
    });
    updateDispatches([built.task, ...dispatches]);
    setFidsModalOpen(false);
    setInspectedAircraftReg(null);
    handleSelectTab('dispatch');
    showToast(
      locale === 'zh-CN'
        ? `已预约接班 ${slot.flightNumber} · ${slot.aircraftReg} (${slot.originIcao}→${slot.destIcao})`
        : `Claimed ${slot.flightNumber} · ${slot.aircraftReg} (${slot.originIcao}→${slot.destIcao})`
    );
  };

  const handleClaimUpcomingFromDossier = (
    targetAc: Aircraft,
    upcoming: AircraftUpcomingFlight
  ) => {
    const existingSlot = livingFleetOverview.timetable.slotsById[upcoming.slotId];
    if (existingSlot) {
      handleClaimScheduledSlot(existingSlot, true);
      return;
    }
    // Fallback synthetic slot for non-primary-airline aircraft
    const fallbackSlot: ScheduledFlightSlot = {
      slotId: upcoming.slotId,
      rotationId: `up-${upcoming.slotId}`,
      pairedSlotId: upcoming.pairedSlotId,
      legDirection: upcoming.legDirection,
      airlineIcao: targetAc.airlineIcao || profile.airlineIcao || 'CPA',
      callsignPrefix: profile.callsignPrefix || 'CX',
      flightNumber: upcoming.flightNumber,
      pairedFlightNumber: upcoming.pairedFlightNumber,
      originIcao: upcoming.originIcao,
      originCity: upcoming.originCity,
      destIcao: upcoming.destIcao,
      destCity: upcoming.destCity,
      region: upcoming.region,
      distanceNm: upcoming.distanceNm,
      durationMin: upcoming.durationMin,
      etdMs: upcoming.etdMs,
      etaMs: upcoming.etaMs,
      etdUtc: upcoming.etdUtc,
      etaUtc: upcoming.etaUtc,
      aircraftReg: targetAc.registration,
      aircraftType: targetAc.type,
      isCargo: upcoming.isCargo,
      inRouteBook: upcoming.inRouteBook,
      routeId: upcoming.routeId,
      flightTier: upcoming.flightTier,
      opsRestriction: upcoming.opsRestriction,
      cruiseFl: 'FL370',
      crewLabel: 'PIC',
      status: 'AI_SCHEDULED',
      prevLegSummary: upcoming.prevLegSummary,
    };
    handleClaimScheduledSlot(fallbackSlot, true);
  };

  const handleDepartOutbound = (
    taskId: string,
    atdIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    crewRole: CrewRole,
    outboundAircraftReg?: string
  ) => {
    const swappedAc = outboundAircraftReg
      ? fleet.find((a) => a.registration === outboundAircraftReg)
      : undefined;
    const targetMl = dispatches.find((t) => t.id === taskId);
    if (targetMl && isMultiLegTask(targetMl)) {
      const cur = getCurrentMultiLeg(targetMl);
      const next = dispatches.map((t) =>
        t.id === taskId
          ? departMultiLegTask(t, {
              atdUtc: atdIso,
              aircraftReg: outboundAircraftReg,
              aircraftType: swappedAc?.type,
              role: crewRole,
              routeString,
              notes: remarks,
            })
          : t
      );
      updateDispatches(next);
      showToast(
        cur
          ? `联程第 ${cur.index + 1}/${cur.total} 段 ${cur.leg.flightNumber} 已推出起飞`
          : '联程航段已推出起飞'
      );
      return;
    }
    const next = dispatches.map((t) => {
      if (t.id !== taskId || !t.outbound) return t;
      const matchedRoute = routes.find((r) => r.id === t.routeId);
      const estMin = matchedRoute?.estMinutes || 360;
      const plannedDur = diffMinutesUtc(t.outbound.etdUtc, t.outbound.etaUtc) || estMin;
      const nextEtaIso = addMinutesUtc(atdIso, plannedDur);
      return {
        ...t,
        status: 'OUTBOUND' as const,
        outboundCrewRole: crewRole,
        updatedAtUtc: new Date().toISOString(),
        outbound: {
          ...t.outbound,
          atdUtc: atdIso,
          etaUtc: nextEtaIso,
          routeString: routeString.trim(),
          airacCycle: airac.trim() || '2612',
          remarks: remarks.trim(),
          aircraftReg: outboundAircraftReg || t.outbound.aircraftReg || t.aircraftReg,
          aircraftType: swappedAc?.type || t.outbound.aircraftType || t.aircraftType,
          crewRole,
        },
      };
    });
    updateDispatches(next);
    showToast('去程航班已推出起飞，状态切换为【去程执飞中】');
  };

  const handleLandOutbound = (
    taskId: string,
    ataIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    crewRole: CrewRole,
    outboundAircraftReg?: string
  ) => {
    const target = dispatches.find((t) => t.id === taskId);
    if (!target || !target.outbound) return;

    if (isMultiLegTask(target)) {
      const swappedAcMl = outboundAircraftReg
        ? fleet.find((a) => a.registration === outboundAircraftReg)
        : undefined;
      const curMl = getCurrentMultiLeg(target);
      const preUpdated =
        curMl && (outboundAircraftReg || crewRole)
          ? updateMultiLegTaskField(target, curMl.index, {
              aircraftReg: outboundAircraftReg || curMl.leg.aircraftReg,
              aircraftType: swappedAcMl?.type || curMl.leg.aircraftType,
              role: crewRole || curMl.leg.role,
            })
          : target;
      const landed = landMultiLegTask(preUpdated, {
        ataUtc: ataIso,
        routeString,
        notes: remarks,
        airlineIcao: profile.airlineIcao || 'CPA',
        customAirports,
      });
      const nextLogs = [landed.logEntry, ...logs];
      updateLogs(nextLogs);

      const unlockedRoutes = ensureRouteUnlockedOnLanding(
        routes,
        landed.logEntry,
        target,
        profile,
        customAirports
      );
      if (unlockedRoutes !== routes) {
        updateRoutes(unlockedRoutes);
      }

      const nextDispatches = dispatches.map((t) =>
        t.id === taskId ? landed.updatedTask : t
      );
      const locationUpdatedFleet = fleet.map((ac) =>
        ac.registration === landed.landedLeg.aircraftReg
          ? { ...ac, currentLocation: landed.landedLeg.destIcao }
          : ac
      );
      updateFleet(
        reconcileFleetFromLogs(
          locationUpdatedFleet,
          nextLogs,
          nextDispatches,
          profile.homeBase || 'VHHH',
          true
        )
      );
      updateDispatches(nextDispatches);
      showToast(
        landed.completedChain
          ? `联程全程完结！${landed.landedLeg.flightNumber} 已归档于 ${landed.landedLeg.destIcao}`
          : `第 ${landed.logEntry.legSequenceLabel} 段 ${landed.landedLeg.flightNumber} 已落地 ${landed.landedLeg.destIcao}，进入经停准备`
      );
      return;
    }

    const atdIso = target.outbound.atdUtc || target.outbound.etdUtc;
    const duration = diffMinutesUtc(atdIso, ataIso);
    const outstationIcao = target.outbound.arrIcao;
    const legReg = outboundAircraftReg || target.outbound.aircraftReg || target.aircraftReg;
    const swappedAc = fleet.find((a) => a.registration === legReg);
    const legType = swappedAc?.type || target.outbound.aircraftType || target.aircraftType;
    const matchedRoute = routes.find((r) => r.id === target.routeId);
    const estMin = matchedRoute?.estMinutes || 360;

    // 1. Archive Outbound Leg to Flight Logbook
    const nowArchiveIso = new Date().toISOString();
    const outboundMergedOoooI = recomputeOoooIDurations(
      mergeOoooIEvents(
        target.outbound.oooi || target.oooi,
        profile.telemetryEnabled && liveTelemetry ? liveTelemetry.events : undefined,
        false
      )
    );
    const archivedOutOoooI = hasAnyOoooIData(outboundMergedOoooI) ? outboundMergedOoooI : undefined;
    const logEntry: FlightLogEntry = {
      id: `log-${Date.now()}`,
      dispatchId: target.id,
      flightNo: target.outbound.flightNo,
      airlineIcao: inferAirlineIcao(target.outbound.flightNo, fleet, legReg),
      aircraftReg: legReg,
      aircraftType: legType,
      crewRole,
      depIcao: target.outbound.depIcao,
      arrIcao: outstationIcao,
      altnIcao: target.outbound.altnIcao,
      city: target.city,
      airacCycle: airac.trim() || target.outbound.airacCycle || '2612',
      routeString: routeString.trim(),
      routeTag: target.outbound.routeTag,
      atdUtc: atdIso,
      ataUtc: ataIso,
      durationMinutes: duration,
      remarks: remarks.trim(),
      trackPoints: target.outbound.trackPoints,
      oooi: archivedOutOoooI,
      archivedAt: nowArchiveIso,
      createdAtUtc: nowArchiveIso,
    };
    const nextLogs = [logEntry, ...logs];
    updateLogs(nextLogs);

    // Auto-unlock route into Route Book on outbound landing if not yet present (P17)
    const unlockedRoutes = ensureRouteUnlockedOnLanding(
      routes,
      logEntry,
      target,
      profile,
      customAirports
    );
    if (unlockedRoutes !== routes) {
      updateRoutes(unlockedRoutes);
    }

    // 2. Update Outstation Parked Location & Reconcile Fleet SSOT Stats from Logs
    const locationUpdatedFleet = fleet.map((ac) =>
      ac.registration === legReg ? { ...ac, currentLocation: outstationIcao } : ac
    );
    const nextFleet = reconcileFleetFromLogs(
      locationUpdatedFleet,
      nextLogs,
      dispatches,
      profile.homeBase || 'VHHH',
      true
    );
    updateFleet(nextFleet);

    // 3. Transition Task to TURNAROUND (if Round-Trip) or COMPLETED (if One-Way)
    // For overnight long-haul turnarounds (>= 12h), align to next fixed return cycle & auto-swap to a fresh compatible tail
    const isRoundTrip = target.tripType === 'ROUND_TRIP' && Boolean(target.inbound);
    const isOvernightTurn = isRoundTrip && target.turnaroundMinutes >= 12 * 60;
    const overnightSwap =
      isOvernightTurn && target.inbound
        ? resolveOvernightReturnAlignment({
            timetable: livingFleetOverview.timetable,
            outstationIcao,
            homeBaseIcao: target.inbound.arrIcao,
            outboundEtaUtc: ataIso,
            outboundAircraftReg: legReg,
            outboundAircraftType: legType,
            eteMinutes: estMin,
            fleet: nextFleet,
            outboundActualMin: duration,
            customAirports,
          })
        : null;

    const rawNextInboundEtdMs = overnightSwap
      ? Date.parse(overnightSwap.inboundEtdUtc)
      : roundUpToScheduleStep(Date.parse(ataIso) + target.turnaroundMinutes * 60_000, 15);
    const nextInboundEtd = new Date(rawNextInboundEtdMs).toISOString();
    const effectiveTurnaroundMin = overnightSwap
      ? overnightSwap.turnaroundMinutes
      : Math.max(45, Math.round((rawNextInboundEtdMs - Date.parse(ataIso)) / 60_000));
    const nextInboundEta = overnightSwap
      ? overnightSwap.inboundEtaUtc
      : addMinutesUtc(nextInboundEtd, estMin);
    const currentInboundReg = target.inbound?.aircraftReg || legReg;
    const nextInboundReg =
      isOvernightTurn &&
      currentInboundReg.toUpperCase() === legReg.toUpperCase() &&
      overnightSwap?.recommendedAircraftReg
        ? overnightSwap.recommendedAircraftReg
        : currentInboundReg;
    const nextInboundAc = nextFleet.find(
      (a) => a.registration.toUpperCase() === nextInboundReg.toUpperCase()
    );
    const nextInboundType =
      nextInboundAc?.type || overnightSwap?.recommendedAircraftType || legType;
    const ensuredInboundLoadsheet =
      target.inboundLoadsheet ||
      (isRoundTrip && target.inbound
        ? computeLoadsheetForMission(
            nextInboundType,
            estMin,
            '日常客运刚需',
            `in-${outstationIcao}-${target.inbound.flightNo}-${nextInboundType}`
          )
        : undefined);

    const nextDispatches = dispatches.map((t) => {
      if (t.id !== taskId || !t.outbound) return t;
      return {
        ...t,
        status: isRoundTrip ? ('TURNAROUND' as const) : ('COMPLETED' as const),
        outboundCrewRole: crewRole,
        turnaroundMinutes: effectiveTurnaroundMin,
        currentParkedIcao: isRoundTrip ? outstationIcao : undefined,
        inboundLoadsheet: ensuredInboundLoadsheet,
        scheduledInboundSlotId:
          t.scheduledInboundSlotId || overnightSwap?.inboundSlot?.slotId,
        updatedAtUtc: new Date().toISOString(),
        outbound: {
          ...t.outbound,
          atdUtc: atdIso,
          ataUtc: ataIso,
          flightMinutes: duration,
          routeString: routeString.trim(),
          airacCycle: airac.trim() || '2612',
          remarks: remarks.trim(),
          aircraftReg: legReg,
          aircraftType: legType,
          crewRole,
          loggedId: logEntry.id,
        },
        inbound: t.inbound
          ? {
              ...t.inbound,
              aircraftReg: nextInboundReg,
              aircraftType: nextInboundType,
              etdUtc: nextInboundEtd,
              etaUtc: nextInboundEta,
            }
          : undefined,
      };
    });
    updateDispatches(nextDispatches);

    showToast(
      isRoundTrip
        ? `${legReg} 已落地 ${outstationIcao}！进入【外站过站中】`
        : `${target.outbound.flightNo} 单程任务已完成并归档写入日志`
    );
  };

  const handleUpdateActiveLeg = (
    taskId: string,
    legSide: 'outbound' | 'inbound',
    patch: Partial<DispatchLegPlan>
  ) => {
    const swappedAc = patch.aircraftReg
      ? fleet.find((a) => a.registration === patch.aircraftReg)
      : undefined;

    const next = dispatches.map((t) => {
      if (t.id !== taskId) return t;
      if (isMultiLegTask(t)) {
        const cur = getCurrentMultiLeg(t);
        if (!cur) return t;
        return updateMultiLegTaskField(t, cur.index, {
          ...(patch.flightNo !== undefined ? { flightNumber: patch.flightNo } : {}),
          ...(patch.aircraftReg !== undefined ? { aircraftReg: patch.aircraftReg } : {}),
          ...(swappedAc?.type || patch.aircraftType
            ? { aircraftType: swappedAc?.type || patch.aircraftType }
            : {}),
          ...(patch.crewRole !== undefined ? { role: patch.crewRole } : {}),
          ...(patch.etaUtc !== undefined ? { scheduledEtaUtc: patch.etaUtc } : {}),
          ...(patch.atdUtc !== undefined ? { atdUtc: patch.atdUtc } : {}),
          ...(patch.etdUtc !== undefined ? { scheduledEtdUtc: patch.etdUtc } : {}),
          ...(patch.routeString !== undefined ? { routeString: patch.routeString } : {}),
          ...(patch.routeTag !== undefined ? { routeTag: patch.routeTag } : {}),
          ...(patch.remarks !== undefined ? { notes: patch.remarks } : {}),
          ...(patch.trackPoints !== undefined ? { trackPoints: patch.trackPoints } : {}),
          ...(patch.ofpBriefing !== undefined ? { ofpBriefing: patch.ofpBriefing } : {}),
          ...(patch.altnIcao !== undefined ? { altnIcao: patch.altnIcao } : {}),
          ...(patch.oooi !== undefined ? { oooi: patch.oooi } : {}),
        });
      }
      const existingLeg = legSide === 'inbound' ? t.inbound : t.outbound;
      if (!existingLeg) return t;
      const mergedLeg: DispatchLegPlan = {
        ...existingLeg,
        ...patch,
        aircraftType: swappedAc?.type || patch.aircraftType || existingLeg.aircraftType,
      };
      return {
        ...t,
        ...(patch.oooi !== undefined ? { oooi: patch.oooi } : {}),
        updatedAtUtc: new Date().toISOString(),
        ...(legSide === 'inbound'
          ? {
              inbound: mergedLeg,
              ...(patch.crewRole ? { inboundCrewRole: patch.crewRole } : {}),
            }
          : {
              outbound: mergedLeg,
              ...(patch.crewRole ? { outboundCrewRole: patch.crewRole } : {}),
            }),
      };
    });
    updateDispatches(next);
  };

  const handleUpdateTurnaround = (
    taskId: string,
    turnaroundMinutes: number,
    inboundRouteStr: string,
    inboundAirac: string,
    inboundRemarks: string,
    inboundAircraftReg?: string,
    inboundCrewRole?: CrewRole
  ) => {
    const swappedAc = inboundAircraftReg
      ? fleet.find((a) => a.registration === inboundAircraftReg)
      : undefined;
    const next = dispatches.map((t) => {
      if (t.id !== taskId) return t;
      if (isMultiLegTask(t)) {
        const cur = getCurrentMultiLeg(t);
        if (!cur || !t.legs) return t;
        const prevLeg = cur.index > 0 ? t.legs[cur.index - 1] : undefined;
        const baseAta = prevLeg?.ataUtc || new Date().toISOString();
        const recomputedEtd = addMinutesUtc(baseAta, turnaroundMinutes);
        const recomputedEta = addMinutesUtc(recomputedEtd, cur.leg.plannedBlockMin || 360);
        const updated = updateMultiLegTaskField(t, cur.index, {
          scheduledEtdUtc: recomputedEtd,
          scheduledEtaUtc: recomputedEta,
          routeString: inboundRouteStr,
          notes: inboundRemarks,
          aircraftReg: inboundAircraftReg || cur.leg.aircraftReg,
          aircraftType: swappedAc?.type || cur.leg.aircraftType,
          role: inboundCrewRole || cur.leg.role,
        });
        return { ...updated, turnaroundMinutes };
      }
      const matchedRoute = routes.find((r) => r.id === t.routeId);
      const estMin = matchedRoute?.estMinutes || 360;
      const baseAta = t.outbound?.ataUtc || new Date().toISOString();
      const roundedEtdMs = roundUpToScheduleStep(
        Date.parse(baseAta) + turnaroundMinutes * 60_000,
        15
      );
      const recomputedEtd = new Date(roundedEtdMs).toISOString();
      const recomputedEta = addMinutesUtc(recomputedEtd, estMin);

      return {
        ...t,
        turnaroundMinutes: Math.max(
          45,
          Math.round((roundedEtdMs - Date.parse(baseAta)) / 60_000)
        ),
        inboundCrewRole: inboundCrewRole || t.inbound?.crewRole || t.inboundCrewRole,
        updatedAtUtc: new Date().toISOString(),
        inbound: t.inbound
          ? {
              ...t.inbound,
              etdUtc: recomputedEtd,
              etaUtc: recomputedEta,
              routeString: inboundRouteStr,
              airacCycle: inboundAirac || t.inbound.airacCycle,
              remarks: inboundRemarks,
              aircraftReg: inboundAircraftReg || t.inbound.aircraftReg,
              aircraftType: swappedAc?.type || t.inbound.aircraftType,
              crewRole: inboundCrewRole || t.inbound.crewRole,
            }
          : undefined,
      };
    });
    updateDispatches(next);
  };

  /**
   * P19.3 Atomic 7-Day Return Schedule Switcher:
   * Releases previous scheduledInboundSlotId back to AI, locks newly selected slotId,
   * and atomically updates inbound flightNo, aircraftReg/Type, ETD/ETA, turnaroundMinutes,
   * crewRole & inboundLoadsheet (propagating immediately to Hero, Map, SimBrief URL & Supabase).
   */
  const handleSelectReturnFlight = (
    taskId: string,
    option: UpcomingReturnFlightOption,
    crewRole: CrewRole
  ) => {
    const next = dispatches.map((t) => {
      if (t.id !== taskId || !t.inbound) return t;
      const matchedAc = fleet.find(
        (a) => a.registration.toUpperCase() === option.aircraftReg.toUpperCase()
      );
      const nextType =
        matchedAc?.type || option.aircraftType || t.inbound.aircraftType || t.aircraftType || 'A359';
      const nextLoadsheet =
        nextType !== t.inbound.aircraftType || !t.inboundLoadsheet
          ? {
              ...computeLoadsheetForMission(
                nextType,
                option.durationMin,
                '日常客运刚需',
                `ret-pick-${option.slotId}-${nextType}`
              ),
              corridorHint: t.inboundLoadsheet?.corridorHint,
            }
          : t.inboundLoadsheet;

      return {
        ...t,
        turnaroundMinutes: option.turnaroundMinutes,
        inboundCrewRole: crewRole,
        scheduledInboundSlotId: option.slotId,
        inboundLoadsheet: nextLoadsheet,
        updatedAtUtc: new Date().toISOString(),
        inbound: {
          ...t.inbound,
          flightNo: option.flightNumber,
          aircraftReg: matchedAc?.registration || option.aircraftReg,
          aircraftType: nextType,
          etdUtc: option.etdUtc,
          etaUtc: option.etaUtc,
          crewRole,
        },
      };
    });
    updateDispatches(next);
    showToast(
      locale === 'zh-CN'
        ? `已切换返程 ${option.flightNumber} · ${option.aircraftReg} (${option.dayOffsetLabelZh})`
        : `Return updated: ${option.flightNumber} · ${option.aircraftReg}`,
      'info'
    );
  };

  const handleDepartInbound = (
    taskId: string,
    atdIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    inboundAircraftReg?: string,
    inboundCrewRole?: CrewRole
  ) => {
    const targetMl = dispatches.find((t) => t.id === taskId);
    if (targetMl && isMultiLegTask(targetMl)) {
      handleDepartOutbound(
        taskId,
        atdIso,
        routeString,
        airac,
        remarks,
        inboundCrewRole || 'PIC',
        inboundAircraftReg
      );
      return;
    }
    const swappedAc = inboundAircraftReg
      ? fleet.find((a) => a.registration === inboundAircraftReg)
      : undefined;
    const next = dispatches.map((t) => {
      if (t.id !== taskId || !t.inbound) return t;
      const matchedRoute = routes.find((r) => r.id === t.routeId);
      const estMin = matchedRoute?.estMinutes || 360;
      const plannedDur = diffMinutesUtc(t.inbound.etdUtc, t.inbound.etaUtc) || estMin;
      const nextEtaIso = addMinutesUtc(atdIso, plannedDur);
      return {
        ...t,
        status: 'INBOUND' as const,
        inboundCrewRole: inboundCrewRole || t.inbound.crewRole || t.inboundCrewRole || 'PIC',
        currentParkedIcao: undefined,
        updatedAtUtc: new Date().toISOString(),
        inbound: {
          ...t.inbound,
          atdUtc: atdIso,
          etaUtc: nextEtaIso,
          routeString: routeString.trim(),
          airacCycle: airac.trim() || '2612',
          remarks: remarks.trim(),
          aircraftReg: inboundAircraftReg || t.inbound.aircraftReg || t.aircraftReg,
          aircraftType: swappedAc?.type || t.inbound.aircraftType || t.aircraftType,
          crewRole: inboundCrewRole || t.inbound.crewRole || 'PIC',
        },
      };
    });
    updateDispatches(next);
    showToast('回程航班已起飞返港，状态切换为【回程执飞中】');
  };

  const handleLandInbound = (
    taskId: string,
    ataIso: string,
    routeString: string,
    airac: string,
    remarks: string,
    inboundAircraftReg?: string,
    inboundCrewRole?: CrewRole
  ) => {
    const target = dispatches.find((t) => t.id === taskId);
    if (!target) return;
    if (isMultiLegTask(target)) {
      handleLandOutbound(
        taskId,
        ataIso,
        routeString,
        airac,
        remarks,
        inboundCrewRole || 'PIC',
        inboundAircraftReg
      );
      return;
    }
    if (!target.inbound) return;

    const atdIso = target.inbound.atdUtc || target.inbound.etdUtc;
    const duration = diffMinutesUtc(atdIso, ataIso);
    const arrIcao = target.inbound.arrIcao;
    const legReg = inboundAircraftReg || target.inbound.aircraftReg || target.aircraftReg;
    const swappedAc = fleet.find((a) => a.registration === legReg);
    const legType = swappedAc?.type || target.inbound.aircraftType || target.aircraftType;
    const role: CrewRole = inboundCrewRole || target.inbound.crewRole || 'PIC';

    // 1. Archive Inbound Leg to Flight Logbook
    const nowArchiveIso = new Date().toISOString();
    const inboundMergedOoooI = recomputeOoooIDurations(
      mergeOoooIEvents(
        target.inbound.oooi || target.oooi,
        profile.telemetryEnabled && liveTelemetry ? liveTelemetry.events : undefined,
        false
      )
    );
    const archivedInOoooI = hasAnyOoooIData(inboundMergedOoooI) ? inboundMergedOoooI : undefined;
    const logEntry: FlightLogEntry = {
      id: `log-${Date.now()}`,
      dispatchId: target.id,
      flightNo: target.inbound.flightNo,
      airlineIcao: inferAirlineIcao(target.inbound.flightNo, fleet, legReg),
      aircraftReg: legReg,
      aircraftType: legType,
      crewRole: role,
      depIcao: target.inbound.depIcao,
      arrIcao,
      altnIcao: target.inbound.altnIcao,
      city: target.city,
      airacCycle: airac.trim() || target.inbound.airacCycle || '2612',
      routeString: routeString.trim(),
      routeTag: target.inbound.routeTag,
      atdUtc: atdIso,
      ataUtc: ataIso,
      durationMinutes: duration,
      remarks: remarks.trim(),
      trackPoints: target.inbound.trackPoints,
      oooi: archivedInOoooI,
      archivedAt: nowArchiveIso,
      createdAtUtc: nowArchiveIso,
    };
    const nextLogs = [logEntry, ...logs];
    updateLogs(nextLogs);

    // Auto-unlock inbound leg into Route Book if not yet present (P17)
    const unlockedInboundRoutes = ensureRouteUnlockedOnLanding(
      routes,
      logEntry,
      target,
      profile,
      customAirports
    );
    if (unlockedInboundRoutes !== routes) {
      updateRoutes(unlockedInboundRoutes);
    }

    // 2. Return Aircraft Location & Reconcile Fleet SSOT Stats from Logs
    const locationUpdatedFleet = fleet.map((ac) =>
      ac.registration === legReg ? { ...ac, currentLocation: arrIcao } : ac
    );
    const nextFleet = reconcileFleetFromLogs(
      locationUpdatedFleet,
      nextLogs,
      dispatches,
      profile.homeBase || 'VHHH',
      true
    );
    updateFleet(nextFleet);

    // 3. Complete Dispatch Task
    const nextDispatches = dispatches.map((t) => {
      if (t.id !== taskId || !t.inbound) return t;
      return {
        ...t,
        status: 'COMPLETED' as const,
        inboundCrewRole: role,
        currentParkedIcao: undefined,
        updatedAtUtc: new Date().toISOString(),
        inbound: {
          ...t.inbound,
          atdUtc: atdIso,
          ataUtc: ataIso,
          flightMinutes: duration,
          routeString: routeString.trim(),
          airacCycle: airac.trim() || '2612',
          remarks: remarks.trim(),
          aircraftReg: legReg,
          aircraftType: legType,
          crewRole: role,
          loggedId: logEntry.id,
        },
      };
    });
    updateDispatches(nextDispatches);

    showToast(
      `欢迎返抵 ${arrIcao}！${target.inbound.flightNo} 已归档（${legReg}）`
    );
  };

  const handleTerminateAtOutstation = (taskId: string) => {
    const target = dispatches.find((t) => t.id === taskId);
    const next = dispatches.map((t) =>
      t.id === taskId
        ? {
            ...t,
            status: 'COMPLETED' as const,
            currentParkedIcao: undefined,
            updatedAtUtc: new Date().toISOString(),
          }
        : t
    );
    updateDispatches(next);
    if (target) {
      showToast(
        `已在外站完结本次联程任务，${target.aircraftReg} 保持停场于 ${target.outbound?.arrIcao}`
      );
    }
  };

  const handleRevertStep = (taskId: string) => {
    const target = dispatches.find((t) => t.id === taskId);
    if (!target) return;

    if (isMultiLegTask(target)) {
      const reverted = undoMultiLegStep(target);
      if (!reverted) return;
      const nextLogs = reverted.removeLogId
        ? logs.filter((l) => l.id !== reverted.removeLogId)
        : logs;
      if (reverted.removeLogId) {
        updateLogs(nextLogs);
      }
      const nextDispatches = dispatches.map((t) =>
        t.id === taskId ? reverted.updatedTask : t
      );
      updateFleet(
        reconcileFleetFromLogs(
          fleet,
          nextLogs,
          nextDispatches,
          profile.homeBase || 'VHHH',
          false
        )
      );
      updateDispatches(nextDispatches);
      showToast('已回退联程上一步状态', 'info');
      return;
    }

    if (target.status === 'OUTBOUND' && target.outbound) {
      updateDispatches(
        dispatches.map((t) =>
          t.id === taskId && t.outbound
            ? {
                ...t,
                status: 'SCHEDULED' as const,
                updatedAtUtc: new Date().toISOString(),
                outbound: { ...t.outbound, atdUtc: undefined },
              }
            : t
        )
      );
      showToast('已回退至【待执飞】状态', 'info');
      return;
    }

    if (target.status === 'TURNAROUND' && target.outbound) {
      const loggedId = target.outbound.loggedId;
      const depIcao = target.outbound.depIcao;
      const nextLogs = loggedId ? logs.filter((l) => l.id !== loggedId) : logs;
      if (loggedId) {
        updateLogs(nextLogs);
      }
      const nextDispatches = dispatches.map((t) =>
        t.id === taskId && t.outbound
          ? {
              ...t,
              status: 'OUTBOUND' as const,
              currentParkedIcao: undefined,
              updatedAtUtc: new Date().toISOString(),
              outbound: {
                ...t.outbound,
                ataUtc: undefined,
                flightMinutes: undefined,
                loggedId: undefined,
              },
            }
          : t
      );
      const locationRevertedFleet = fleet.map((ac) =>
        ac.registration === (target.outbound?.aircraftReg || target.aircraftReg)
          ? { ...ac, currentLocation: depIcao }
          : ac
      );
      updateFleet(
        reconcileFleetFromLogs(
          locationRevertedFleet,
          nextLogs,
          nextDispatches,
          profile.homeBase || 'VHHH',
          false
        )
      );
      updateDispatches(nextDispatches);
      showToast('已回退至【去程执飞中】并撤销该段工时与日志', 'info');
      return;
    }

    if (target.status === 'INBOUND' && target.inbound) {
      const backToTurnaround = target.tripType === 'ROUND_TRIP' && Boolean(target.outbound?.ataUtc);
      updateDispatches(
        dispatches.map((t) =>
          t.id === taskId && t.inbound
            ? {
                ...t,
                status: backToTurnaround ? ('TURNAROUND' as const) : ('SCHEDULED' as const),
                currentParkedIcao: backToTurnaround ? t.inbound.depIcao : undefined,
                updatedAtUtc: new Date().toISOString(),
                inbound: { ...t.inbound, atdUtc: undefined },
              }
            : t
        )
      );
      showToast(
        backToTurnaround ? '已回退至【外站过站中】' : '已回退至【待执飞】',
        'info'
      );
    }
  };

  const handleDeleteTask = (taskId: string) => {
    updateDispatches(dispatches.filter((d) => d.id !== taskId));
    showToast('签派记录已移除', 'info');
  };

  // --- Backup & Seed Operations ---
  const handleExportBackup = async () => {
    const json = await storageService.exportJsonBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `MyEFB_Backup_${dateTag}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(locale === 'zh-CN' ? '已导出 JSON 完整备份文件' : 'Exported full JSON backup');
  };

  const handleExportLogsCsv = () => {
    const csv = exportFlightLogsToCsv(logs, fleet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `MyEFB_Logbook_${dateTag}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast(
      locale === 'zh-CN'
        ? `已导出 ${logs.length} 条飞行日志 (.csv)`
        : `Exported ${logs.length} flight logs (.csv)`
    );
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const hydrated = await storageService.importJsonBackup(text);
      setProfile(hydrated.profile);
      setFleet(hydrated.fleet);
      setRoutes(hydrated.routes);
      setDispatches(hydrated.dispatches);
      setLogs(hydrated.logs);
      setCustomAirports(hydrated.customAirports);
      showToast(
        `备份导入成功：${hydrated.fleet.length} 架飞机、${hydrated.routes.length} 组航线、${hydrated.logs.length} 条日志`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导入 JSON 失败';
      window.alert(msg);
    }
  };

  const handleResetSeed = async () => {
    const ok = window.confirm(
      '确定重置为初始出厂种子数据吗？这将清空本地执飞任务与飞行日志，并恢复 49 架国泰 A350（全员在 VHHH）与 33 组往返航线。建议先导出 JSON 备份。'
    );
    if (!ok) return;
    const fresh = await storageService.resetToFactorySeed();
    setProfile(fresh.profile);
    setFleet(fresh.fleet);
    setRoutes(fresh.routes);
    setDispatches(fresh.dispatches);
    setLogs(fresh.logs);
    setCustomAirports(fresh.customAirports);
    showToast('已恢复初始种子数据（49 架 A350 均驻港 VHHH + 33 组航线）', 'info');
  };

  if (!isReady) {
    return (
      <div className="min-h-screen bg-[#0B0F19] flex items-center justify-center font-mono text-sm text-[#38BDF8]">
        {t.app.initializing}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F19] efb-grid-bg text-slate-100 flex flex-col">
      <HeaderBar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        profile={profile}
        customAirports={customAirports}
        dispatches={dispatches}
        routesCount={routes.length}
        fleetCount={fleet.length}
        logsCount={logs.length}
        onSelectClockAirport={handleSelectClockAirport}
        onUpdateProfile={updateProfile}
        onOpenHubModal={() => setHubModalOpen(true)}
        syncStatus={syncStatus}
        cloudEmail={cloudUser?.email || null}
        onOpenSyncModal={() => setSyncModalOpen(true)}
        onExportBackup={handleExportBackup}
        onExportLogsCsv={handleExportLogsCsv}
        onImportBackup={handleImportBackup}
        onResetSeed={handleResetSeed}
        liveTelemetry={liveTelemetry}
      />

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-20 md:pb-6">
        {activeTab === 'dispatch' && (
          <DispatchView
            profile={profile}
            fleet={fleet}
            dispatches={dispatches}
            logs={logs}
            routes={routes}
            timetable={livingFleetOverview.timetable}
            liveTelemetry={liveTelemetry}
            customAirports={customAirports}
            onOpenNewDispatch={() => {
              const pilotLoc = getPilotLocationState(
                dispatches,
                logs,
                profile.homeBase || 'VHHH',
                getActiveClockDate(profile, livingFleetTickMs).getTime()
              );
              if (pilotLoc.status === 'AT_OUTSTATION_IDLE' && pilotLoc.isAtOutstation) {
                const outIcao = pilotLoc.currentOrProjectedIcao;
                const matchedOutRoute = routes.find(
                  (r) => r.destIcao.toUpperCase() === outIcao
                );
                setModalOutstationIcao(outIcao);
                if (matchedOutRoute) {
                  setModalRoute(matchedOutRoute);
                  setModalTripType('ONE_WAY_IN');
                } else {
                  setModalRoute(routes[0] || null);
                  setModalTripType('ONE_WAY_IN');
                }
              } else {
                setModalOutstationIcao(null);
                setModalRoute(routes.find((r) => r.destIcao === 'YBCS') || routes[0] || null);
                setModalTripType('ROUND_TRIP');
              }
              setModalAircraftReg(undefined);
              setDispatchModalOpen(true);
            }}
            onOpenOccModal={() => setOccModalOpen(true)}
            onOpenFidsModal={() => setFidsModalOpen(true)}
            onScheduleReturnLeg={handleScheduleReturnLeg}
            onGoToRoutes={() => handleSelectTab('routes')}
            onSaveSimbriefUsername={handleSaveSimbriefUsername}
            onMapSelectRouteForLogbook={(icaoA, icaoB) => {
              setLogbookMapFilter({ mode: 'route', depIcao: icaoA, arrIcao: icaoB });
              handleSelectTab('logbook');
            }}
            onMapSelectBlueprintRoute={(destIcao) => {
              setRoutesMapFilterIcao(destIcao);
              handleSelectTab('routes');
            }}
            onMapSelectAirportDepartures={(icao) => {
              setLogbookMapFilter({ mode: 'departure', depIcao: icao });
              handleSelectTab('logbook');
            }}
            onMapSelectAirportArrivals={(icao) => {
              setLogbookMapFilter({ mode: 'arrival', arrIcao: icao });
              handleSelectTab('logbook');
            }}
            onMapSelectAirportInRoutes={(icao) => {
              setRoutesMapFilterIcao(icao);
              handleSelectTab('routes');
            }}
            onInspectAircraft={(registration) => setInspectedAircraftReg(registration)}
            onDepartOutbound={handleDepartOutbound}
            onLandOutbound={handleLandOutbound}
            onUpdateActiveLeg={handleUpdateActiveLeg}
            onUpdateTurnaround={handleUpdateTurnaround}
            onSelectReturnFlight={handleSelectReturnFlight}
            onDepartInbound={handleDepartInbound}
            onLandInbound={handleLandInbound}
            onRevertStep={handleRevertStep}
            onTerminateAtOutstation={handleTerminateAtOutstation}
            onDeleteTask={handleDeleteTask}
          />
        )}

        {activeTab === 'routes' && (
          <RoutesView
            fleet={fleet}
            routes={routes}
            logs={logs}
            dispatches={dispatches}
            profile={profile}
            customAirports={customAirports}
            externalFilterIcao={routesMapFilterIcao}
            onClearExternalFilter={() => setRoutesMapFilterIcao(null)}
            onSaveSimbriefUsername={handleSaveSimbriefUsername}
            onDispatchRoute={(route, tripType) => {
              setModalOutstationIcao(null);
              setModalRoute(route);
              setModalTripType(tripType);
              setModalAircraftReg(undefined);
              setDispatchModalOpen(true);
            }}
            onGoBidRoute={(entry: CompanyNetworkEntry) => {
              if (entry.isMultiLeg || profile.livingFleetEnabled === false) {
                setOccInitialOptions({
                  multiLegOnly: entry.isMultiLeg,
                  focusDestIcao: entry.destIcao,
                });
                setOccModalOpen(true);
              } else {
                setFidsInitialOptions({
                  searchQuery: entry.destIcao,
                  category: entry.isCargo ? 'CARGO' : 'PAX',
                  windowHours: 24,
                });
                setFidsModalOpen(true);
              }
            }}
            onAddRoute={(newRoute, airportMeta) => {
              const dup = routes.some(
                (r) =>
                  r.hubIcao.toUpperCase() === newRoute.hubIcao.toUpperCase() &&
                  r.destIcao.toUpperCase() === newRoute.destIcao.toUpperCase()
              );
              if (!dup) {
                updateRoutes([newRoute, ...routes]);
              }
              const nextAirports = { ...customAirports, [airportMeta.icao]: airportMeta };
              setCustomAirports(nextAirports);
              void storageService.saveCustomAirports(nextAirports);
              showToast(
                locale === 'zh-CN'
                  ? `已收录航线 ${newRoute.outboundFlightNo}/${newRoute.inboundFlightNo} (${newRoute.city})`
                  : `Saved route ${newRoute.outboundFlightNo}/${newRoute.inboundFlightNo} (${newRoute.city})`
              );
            }}
            onToggleFavoriteRoute={handleToggleFavoriteRoute}
            onPurgeUnflownSeeds={handlePurgeUnflownSeeds}
          />
        )}

        {activeTab === 'fleet' && (
          <FleetView
            fleet={fleet}
            dispatches={dispatches}
            profile={profile}
            customAirports={customAirports}
            livingFleet={livingFleetOverview}
            onToggleLivingFleet={(enabled) => {
              const nextProfile: PilotProfile = { ...profile, livingFleetEnabled: enabled };
              updateProfile(nextProfile);
              showToast(
                locale === 'zh-CN'
                  ? enabled
                    ? '已开启虚拟航司生态（AI 机队实时轮转）'
                    : '已切换为静态个人停场模式'
                  : enabled
                  ? 'Living Fleet AI Operations enabled'
                  : 'Switched to static personal fleet mode',
                'info'
              );
            }}
            onInspectAircraft={(registration) => setInspectedAircraftReg(registration)}
            onSyncFromLogs={handleSyncFleetFromLogs}
            onDispatchWithAircraft={(registration) => {
              setModalRoute(routes[0] || null);
              setModalTripType('ROUND_TRIP');
              setModalAircraftReg(registration);
              setDispatchModalOpen(true);
            }}
            onViewAircraftLogs={(registration) => {
              setLogbookMapFilter({ mode: 'aircraft', aircraftReg: registration });
              handleSelectTab('logbook');
            }}
            onAddAircraft={(ac) => {
              const reconciled = reconcileFleetFromLogs(
                [...fleet, ac],
                logs,
                dispatches,
                profile.homeBase || 'VHHH',
                false
              );
              updateFleet(reconciled);
              showToast(`已将 ${ac.registration} (${ac.type}) 加入机队库`);
            }}
            onRepositionAircraft={(registration, newIcao, simbriefAirframeId) => {
              updateFleet(
                fleet.map((ac) =>
                  ac.registration === registration
                    ? {
                        ...ac,
                        currentLocation: newIcao,
                        simbriefAirframeId,
                      }
                    : ac
                )
              );
              showToast(
                simbriefAirframeId
                  ? `${registration} 停场 ${newIcao} 与 SimBrief Airframe 已保存`
                  : `${registration} 停场位置已更新为 ${newIcao}`,
                'info'
              );
            }}
          />
        )}

        {activeTab === 'logbook' && (
          <LogbookView
            profile={profile}
            logs={logs}
            fleet={fleet}
            routes={routes}
            customAirports={customAirports}
            mapFilter={logbookMapFilter}
            onClearMapFilter={() => setLogbookMapFilter(null)}
            onSaveSimbriefUsername={handleSaveSimbriefUsername}
            onManualAddLog={(entry, syncFleetStats) => {
              const enriched: FlightLogEntry = {
                ...entry,
                airlineIcao:
                  entry.airlineIcao || inferAirlineIcao(entry.flightNo, fleet, entry.aircraftReg),
                archivedAt: entry.archivedAt || entry.createdAtUtc || new Date().toISOString(),
              };
              const nextLogs = [enriched, ...logs];
              updateLogs(nextLogs);
              const baseFleet =
                syncFleetStats && enriched.crewRole !== 'DEADHEAD'
                  ? fleet.map((ac) =>
                      ac.registration === enriched.aircraftReg
                        ? { ...ac, currentLocation: enriched.arrIcao }
                        : ac
                    )
                  : fleet;
              updateFleet(
                reconcileFleetFromLogs(
                  baseFleet,
                  nextLogs,
                  dispatches,
                  profile.homeBase || 'VHHH',
                  true
                )
              );
              showToast(`已归档航班 ${enriched.flightNo}`);
            }}
            onEditLog={(updated) => {
              const nextLogs = logs.map((l) => (l.id === updated.id ? updated : l));
              updateLogs(nextLogs);
              updateFleet(
                reconcileFleetFromLogs(
                  fleet,
                  nextLogs,
                  dispatches,
                  profile.homeBase || 'VHHH',
                  false
                )
              );
              showToast(`已保存 ${updated.flightNo} 日志修改`);
            }}
            onDeleteLog={(logId) => {
              const nextLogs = logs.filter((l) => l.id !== logId);
              updateLogs(nextLogs);
              updateFleet(
                reconcileFleetFromLogs(
                  fleet,
                  nextLogs,
                  dispatches,
                  profile.homeBase || 'VHHH',
                  false
                )
              );
              showToast('已移除该条飞行日志并同步校准机队工时', 'info');
            }}
          />
        )}
      </main>

      {/* Footer Status Strip (Desktop/Tablet + Subtle Mobile Build Version Tag) */}
      <footer className="hidden md:block border-t border-slate-800/80 bg-[#0B0F19]/90 py-3 px-4 sm:px-6 text-[11px] text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 font-mono">
          <span>
            {t.app.footerLeft} · {profile.airlineIcao} ({profile.homeBase}) ·{' '}
            <span className="text-slate-400">
              {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v20.0'} ·{' '}
              {typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev'}
            </span>
          </span>
          <span>
            {t.app.allUtcNote} · FLEET: {fleet.length} · ROUTES: {routes.length} PAIRS ({routes.length * 2} FLIGHTS)
          </span>
        </div>
      </footer>
      <div className="md:hidden text-center pb-20 -mt-3 text-[10px] font-mono text-slate-600 select-none">
        MyEFB {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'v20.0'} ·{' '}
        {typeof __GIT_SHA__ !== 'undefined' ? __GIT_SHA__ : 'dev'} · {fleet.length} ACFT
      </div>

      {/* Airline & Hub Modal */}
      {hubModalOpen && (
        <AirlineHubModal
          profile={profile}
          fleet={fleet}
          routes={routes}
          customAirports={customAirports}
          onClose={() => setHubModalOpen(false)}
          onUpdateProfile={(next) => {
            updateProfile(next);
            showToast(`已更新基地为 ${next.homeBase} (${next.airlineName})`);
          }}
          onUpdateAircraftAirframes={(updates) => {
            const nextFleet = fleet.map((ac) => {
              const key = ac.registration.toUpperCase();
              if (Object.prototype.hasOwnProperty.call(updates, key)) {
                return { ...ac, simbriefAirframeId: updates[key] };
              }
              return ac;
            });
            updateFleet(nextFleet);
            showToast(
              locale === 'zh-CN'
                ? '已更新子机模 SimBrief Airframe 绑定'
                : 'Updated child airframe bindings',
              'info'
            );
          }}
          onImportPreset={handleImportPreset}
          onRemovePreset={handleRemovePreset}
          onResetFleetAndRoutes={handleResetFleetAndRoutes}
          liveTelemetry={liveTelemetry}
          onImportTelemetryReplay={handleImportTelemetryReplay}
          onClearLiveTelemetry={handleClearLiveTelemetry}
          onOpenOnboarding={() => {
            setOnboardingIsReopen(true);
            setOnboardingModalOpen(true);
          }}
        />
      )}

      {/* 10-Second Onboarding Wizard Modal (P17) */}
      {onboardingModalOpen && (
        <OnboardingModal
          currentProfile={profile}
          customAirports={customAirports}
          isReopen={onboardingIsReopen}
          onSkip={handleSkipOnboarding}
          onComplete={handleCompleteOnboarding}
        />
      )}

      {/* Cloud Sync & Auth Modal */}
      {syncModalOpen && (
        <SyncModal
          userEmail={cloudUser?.email || null}
          syncStatus={syncStatus}
          lastSyncedUtc={lastSyncedUtc}
          syncError={syncError}
          conflict={syncConflict}
          onClose={() => setSyncModalOpen(false)}
          onSignedIn={handleSignedIn}
          onSignOut={handleSignOut}
          onPushLocalToCloud={async () => {
            if (cloudUser) {
              await pushCurrentLocalToCloud(cloudUser.id);
              showToast(locale === 'zh-CN' ? '已成功上传覆盖云端快照' : 'Uploaded local snapshot to cloud');
            }
          }}
          onPullCloudToLocal={async () => {
            if (cloudUser) {
              await pullCloudToLocal(cloudUser.id, false);
              showToast(locale === 'zh-CN' ? '已从云端拉取最新数据' : 'Pulled latest cloud snapshot');
            }
          }}
          onResolveConflictUseCloud={async () => {
            if (!syncConflict) return;
            const hydrated = await storageService.hydrateFromCloudSnapshot(
              syncConflict.cloudSnapshot
            );
            applyHydratedSnapshot(hydrated);
            setLastSyncedUtc(syncConflict.cloudUpdatedAt);
            setSyncConflict(null);
            setSyncStatus('synced');
            showToast(locale === 'zh-CN' ? '已采用云端数据覆盖本地' : 'Applied cloud snapshot');
          }}
          onResolveConflictUseLocal={async () => {
            if (!syncConflict) return;
            await pushCurrentLocalToCloud(syncConflict.userId);
            setSyncConflict(null);
            showToast(locale === 'zh-CN' ? '已用本地数据覆盖云端' : 'Uploaded local snapshot to cloud');
          }}
          onExportBackup={handleExportBackup}
        />
      )}

      {/* Airframe Dual-Track Dossier Modal (Living Fleet P16) */}
      {inspectedAircraftReg && (() => {
        const targetAc = fleet.find(
          (a) => a.registration.toUpperCase() === inspectedAircraftReg.toUpperCase()
        );
        if (!targetAc) return null;
        const nowMs = getActiveClockDate(profile).getTime();
        const activeUserTask = dispatches.find(
          (d) => getOccupiedAircraftRegForTask(d, nowMs) === targetAc.registration.toUpperCase()
        );
        return (
          <AircraftDetailModal
            aircraft={targetAc}
            liveSnapshot={livingFleetOverview.byRegistration[targetAc.registration.toUpperCase()]}
            livingFleetEnabled={profile.livingFleetEnabled !== false}
            profile={profile}
            activeTask={activeUserTask}
            customAirports={customAirports}
            onClose={() => setInspectedAircraftReg(null)}
            onViewAircraftLogs={(registration) => {
              setLogbookMapFilter({ mode: 'aircraft', aircraftReg: registration });
              handleSelectTab('logbook');
            }}
            onDispatchWithAircraft={(registration) => {
              setModalOutstationIcao(null);
              setModalRoute(routes[0] || null);
              setModalTripType('ROUND_TRIP');
              setModalAircraftReg(registration);
              setDispatchModalOpen(true);
            }}
            onClaimUpcomingSlot={(upcoming) =>
              handleClaimUpcomingFromDossier(targetAc, upcoming)
            }
            onSaveAirframeId={(registration, airframeId) => {
              updateFleet(
                fleet.map((ac) =>
                  ac.registration === registration ? { ...ac, simbriefAirframeId: airframeId } : ac
                )
              );
              showToast(
                locale === 'zh-CN'
                  ? `已保存 ${registration} 的 SimBrief Airframe ID`
                  : `Saved SimBrief Airframe ID for ${registration}`,
                'info'
              );
            }}
          />
        );
      })()}

      {/* Base FIDS Departures & Arrivals Board Modal (P18.2) */}
      {fidsModalOpen && profile.livingFleetEnabled !== false && (() => {
        const pilotLoc = getPilotLocationState(
          dispatches,
          logs,
          profile.homeBase || 'VHHH',
          getActiveClockDate(profile, livingFleetTickMs).getTime()
        );
        return (
          <FidsBoardModal
            profile={profile}
            timetable={livingFleetOverview.timetable}
            dispatches={dispatches}
            simNowMs={getActiveClockDate(profile, livingFleetTickMs).getTime()}
            pilotOutstationIcao={pilotLoc.isAtOutstation ? pilotLoc.currentOrProjectedIcao : null}
            customAirports={customAirports}
            initialSearchQuery={fidsInitialOptions?.searchQuery}
            initialCategory={fidsInitialOptions?.category}
            initialWindowHours={fidsInitialOptions?.windowHours}
            onClose={() => {
              setFidsModalOpen(false);
              setFidsInitialOptions(null);
            }}
            onClaimSlot={(slot, roundTrip) => handleClaimScheduledSlot(slot, roundTrip)}
            onInspectAircraft={(registration) => {
              setFidsModalOpen(false);
              setFidsInitialOptions(null);
              setInspectedAircraftReg(registration);
            }}
          />
        );
      })()}

      {/* OCC Smart Mission Dispatcher Modal */}
      {occModalOpen && (
        <OccDispatchModal
          profile={profile}
          routes={routes}
          fleet={fleet}
          dispatches={dispatches}
          logs={logs}
          customAirports={customAirports}
          initialMultiLegOnly={occInitialOptions?.multiLegOnly}
          initialFocusDestIcao={occInitialOptions?.focusDestIcao}
          onClose={() => {
            setOccModalOpen(false);
            setOccInitialOptions(null);
          }}
          onAcceptMission={handleAcceptOccMission}
        />
      )}

      {/* Dispatch Creation Modal */}
      {dispatchModalOpen && (
        <DispatchModal
          profile={profile}
          routes={routes}
          fleet={fleet}
          logs={logs}
          customAirports={customAirports}
          initialRoute={modalRoute}
          initialTripType={modalTripType}
          initialAircraftReg={modalAircraftReg}
          pilotOutstationIcao={modalOutstationIcao}
          onSaveSimbriefUsername={handleSaveSimbriefUsername}
          onClose={() => setDispatchModalOpen(false)}
          onCreateDispatch={handleCreateDispatch}
        />
      )}

      {/* PWA Graceful Update Banner (Non-intrusive, positioned cleanly above mobile bottom nav) */}
      {waitingSwReg && !pwaBannerDismissed && (
        <div className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 max-w-md px-3.5 py-2.5 rounded-xl bg-[#0B0F19]/95 backdrop-blur-md border border-[#38BDF8]/60 shadow-2xl flex items-center justify-between gap-3 text-xs text-white">
          <button
            type="button"
            onClick={handleApplyPwaUpdate}
            className="flex items-center gap-2 text-left hover:text-[#38BDF8] transition"
          >
            <RefreshCw className="w-4 h-4 text-[#38BDF8] shrink-0" />
            <span className="font-semibold">{t.pwa.updateAvailable}</span>
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleApplyPwaUpdate}
              className="px-2.5 py-1 rounded-lg bg-[#006564] hover:bg-[#008987] text-[11px] font-semibold text-white transition"
            >
              {t.pwa.refreshNow}
            </button>
            <button
              type="button"
              onClick={() => setPwaBannerDismissed(true)}
              aria-label={t.pwa.dismiss}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Toast Notification (Positioned cleanly above mobile bottom nav bar) */}
      {toast && (
        <div
          className={`fixed ${
            waitingSwReg && !pwaBannerDismissed ? 'bottom-36 md:bottom-20' : 'bottom-20 md:bottom-5'
          } left-3 right-3 sm:left-auto sm:right-5 z-50 max-w-md px-4 py-3 rounded-xl bg-[#111827] border border-[#38BDF8]/50 shadow-2xl flex items-center gap-2.5 text-xs text-white`}
        >
          {toast.tone === 'info' ? (
            <Info className="w-4 h-4 text-[#38BDF8] shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
};

export default App;
