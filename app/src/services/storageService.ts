import { DEFAULT_PILOT_PROFILE } from '../data/airlinePresets';
import {
  BUILTIN_AIRPORTS,
  LEGACY_CPA_SEED_FLIGHT_PAIRS,
  SEED_CATALOG_VERSION,
  SEED_FLEET,
  SEED_ROUTES,
} from '../data/seedData';
import { normalizeFlightNumber } from '../utils/flightNumberGuard';
import {
  Aircraft,
  AirportMeta,
  DispatchTask,
  EfbSnapshot,
  FlightLogEntry,
  PilotProfile,
  RoutePair,
} from '../types/efb';
import { reconcileFleetFromLogs } from '../utils/fleetReconcile';

const STORAGE_KEY_V2 = 'myefb_v2_state';
const STORAGE_KEY_V1_LEGACY = 'myefb_cpa_state_v1';
const SCHEMA_VERSION = 2;

/**
 * Abstract Data Repository Interface
 * Designed so Phase 2 can swap LocalStorageProvider with SupabaseStorageProvider
 * (reading VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from .env.local)
 * without touching any UI component logic.
 */
export interface IEfbDataRepository {
  readonly mode: 'local' | 'supabase';
  loadSnapshot(): Promise<EfbSnapshot>;
  saveProfile(profile: PilotProfile): Promise<void>;
  saveFleet(fleet: Aircraft[]): Promise<void>;
  saveRoutes(routes: RoutePair[], purgedSeedRoutes?: boolean): Promise<void>;
  saveDispatches(dispatches: DispatchTask[]): Promise<void>;
  saveLogs(logs: FlightLogEntry[]): Promise<void>;
  saveCustomAirports(airports: Record<string, AirportMeta>): Promise<void>;
  exportJsonBackup(): Promise<string>;
  importJsonBackup(rawJson: string): Promise<EfbSnapshot>;
  hydrateFromCloudSnapshot(cloudSnapshot: EfbSnapshot): Promise<EfbSnapshot>;
  resetToFactorySeed(): Promise<EfbSnapshot>;
}

function createInitialSnapshot(): EfbSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    syncedSeedCatalogVersion: SEED_CATALOG_VERSION,
    purgedSeedRoutes: false,
    exportedAtUtc: new Date().toISOString(),
    source: 'local',
    profile: structuredClone(DEFAULT_PILOT_PROFILE),
    fleet: structuredClone(SEED_FLEET).map((a) => ({
      ...a,
      airlineIcao: 'CPA',
      airlineName: 'Cathay Pacific',
    })),
    routes: structuredClone(SEED_ROUTES).map((r) => ({
      ...r,
      airlineIcao: 'CPA',
      source: 'SEED',
    })),
    dispatches: [],
    logs: [],
    customAirports: {},
  };
}

export function validateAndHydrateSnapshot(parsed: Partial<EfbSnapshot> | null): EfbSnapshot {
  if (!parsed || typeof parsed !== 'object') {
    return createInitialSnapshot();
  }

  const profile: PilotProfile = {
    ...DEFAULT_PILOT_PROFILE,
    ...(parsed.profile && typeof parsed.profile === 'object' ? parsed.profile : {}),
  };

  if (!profile.clockAirportIcao) {
    profile.clockAirportIcao = profile.homeBase || 'VHHH';
  }
  if (!profile.clockMode) profile.clockMode = 'SIM';
  if (!profile.simAnchorUtc) profile.simAnchorUtc = new Date().toISOString();
  if (!Number.isFinite(profile.realAnchorMs)) profile.realAnchorMs = Date.now();
  if (!Number.isFinite(profile.simRate) || profile.simRate <= 0) profile.simRate = 1;
  if (typeof profile.simPaused !== 'boolean') profile.simPaused = false;
  if (profile.pilotDivision !== 'PAX' && profile.pilotDivision !== 'CARGO' && profile.pilotDivision !== 'ALL') {
    profile.pilotDivision = 'ALL';
  }
  if (!Array.isArray(profile.typeRatings)) {
    profile.typeRatings = [];
  }
  if (profile.simbriefUnits !== 'KGS' && profile.simbriefUnits !== 'LBS') {
    profile.simbriefUnits = 'KGS';
  }
  if (!profile.simbriefAirframesByType || typeof profile.simbriefAirframesByType !== 'object') {
    profile.simbriefAirframesByType = {};
  }
  if (typeof profile.livingFleetEnabled !== 'boolean') {
    profile.livingFleetEnabled = true;
  }
  if (typeof profile.avoidRussianAirspace !== 'boolean') {
    profile.avoidRussianAirspace = true;
  }
  if (typeof profile.telemetryEnabled !== 'boolean') {
    profile.telemetryEnabled = false;
  }
  if (typeof profile.telemetryAutoSyncSimTime !== 'boolean') {
    profile.telemetryAutoSyncSimTime = false;
  }
  if (
    profile.telemetryMode !== 'OFF' &&
    profile.telemetryMode !== 'LOCAL_POLL' &&
    profile.telemetryMode !== 'SUPABASE' &&
    profile.telemetryMode !== 'REPLAY'
  ) {
    profile.telemetryMode = profile.telemetryEnabled ? 'LOCAL_POLL' : 'OFF';
  }
  if (
    typeof profile.telemetryLocalPort !== 'number' ||
    !Number.isFinite(profile.telemetryLocalPort) ||
    profile.telemetryLocalPort < 1024 ||
    profile.telemetryLocalPort > 65535
  ) {
    profile.telemetryLocalPort = 18765;
  }
  if (profile.pilotMode !== 'CAREER' && profile.pilotMode !== 'FREELANCE') {
    profile.pilotMode = 'CAREER';
  }
  // Existing saved snapshots without explicit onboardingCompleted are existing users -> NEVER interrupt them
  if (typeof parsed.profile?.onboardingCompleted !== 'boolean') {
    profile.onboardingCompleted = true;
  }

  const purgedSeedRoutes = Boolean(parsed.purgedSeedRoutes);

  const fleetBase =
    Array.isArray(parsed.fleet) && parsed.fleet.length > 0
      ? parsed.fleet.map((ac) => ({
          ...ac,
          airlineIcao: ac.airlineIcao || 'CPA',
          airlineName: ac.airlineName || 'Cathay Pacific',
        }))
      : createInitialSnapshot().fleet;

  const seedOpsByDest = new Map<string, string>();
  const seedIds = new Set<string>();
  for (const sr of SEED_ROUTES) {
    seedIds.add(sr.id);
    if (sr.opsRestriction) seedOpsByDest.set(sr.destIcao, sr.opsRestriction);
  }

  // Respect explicit empty routes array (e.g. Blank Start or Purged Seed Routes in P17)
  const routesBase: RoutePair[] = Array.isArray(parsed.routes)
    ? parsed.routes.map((r) => {
        const inferredSource: RoutePair['source'] =
          r.source ||
          (r.id.startsWith('occ-route-')
            ? 'OCC'
            : r.isCustom
            ? 'USER'
            : seedIds.has(r.id) || /^(cpa|ana|dlh|uae|csn|cca|ces|eva|sjx|sia|pal|baw|qtr|qfa)-/i.test(r.id)
            ? 'SEED'
            : 'USER');
        return {
          ...r,
          airlineIcao: r.airlineIcao || 'CPA',
          source: inferredSource,
          opsRestriction: r.opsRestriction || seedOpsByDest.get(r.destIcao),
        };
      })
    : createInitialSnapshot().routes;

  // Idempotent incremental sync of newly added CPA built-in seed routes & aircraft
  const prevCatalogVersion =
    typeof parsed.syncedSeedCatalogVersion === 'number' &&
    Number.isFinite(parsed.syncedSeedCatalogVersion)
      ? parsed.syncedSeedCatalogVersion
      : 0;

  let routes = routesBase;
  let fleet = fleetBase;
  const hasCpaLoaded =
    (profile.airlineIcao || '').toUpperCase() === 'CPA' ||
    profile.activeAirlineId === 'cpa' ||
    fleetBase.some((a) => (a.airlineIcao || '').toUpperCase() === 'CPA') ||
    routesBase.some((r) => (r.airlineIcao || '').toUpperCase() === 'CPA');

  if (prevCatalogVersion < SEED_CATALOG_VERSION && hasCpaLoaded) {
    if (!purgedSeedRoutes) {
      const existingPairs = new Set(
        routesBase.map(
          (r) => `${(r.hubIcao || '').toUpperCase()}->${(r.destIcao || '').toUpperCase()}`
        )
      );
      const routeAdditions: RoutePair[] = [];
      for (const seedRoute of SEED_ROUTES) {
        const key = `${seedRoute.hubIcao.toUpperCase()}->${seedRoute.destIcao.toUpperCase()}`;
        if (!existingPairs.has(key)) {
          routeAdditions.push({
            ...structuredClone(seedRoute),
            airlineIcao: 'CPA',
            source: 'SEED',
          });
          existingPairs.add(key);
        }
      }
      if (routeAdditions.length > 0) {
        routes = [...routesBase, ...routeAdditions];
      }
    }

    // Incremental CPA fleet sync (deduplicated by registration, preserving all existing hours/locations)
    const existingRegs = new Set(
      fleetBase.map((a) => (a.registration || '').toUpperCase())
    );
    const fleetAdditions: Aircraft[] = [];
    for (const seedAc of SEED_FLEET) {
      const regKey = seedAc.registration.toUpperCase();
      if (!existingRegs.has(regKey)) {
        fleetAdditions.push({
          ...structuredClone(seedAc),
          airlineIcao: 'CPA',
          airlineName: 'Cathay Pacific',
        });
        existingRegs.add(regKey);
      }
    }
    if (fleetAdditions.length > 0) {
      fleet = [...fleetBase, ...fleetAdditions];
    }
  }

  let dispatches = Array.isArray(parsed.dispatches) ? parsed.dispatches : [];
  const logs = Array.isArray(parsed.logs) ? parsed.logs : [];
  const customAirports =
    parsed.customAirports && typeof parsed.customAirports === 'object'
      ? parsed.customAirports
      : {};

  // P14.1 v4 & P14.2 v5 idempotent migrations:
  // - v4 (< 4): fix active/pending PHNL CX807/CPA807 -> CX809/CX808
  // - v5 (< 5): smoothly upgrade unmodified CPA seed routes (matching v1–v4 defaults)
  //   to the 4-Tier Flight Numbering Charter (Tier 1 3-digit / Tier 3 1xxx) and attach flightTier.
  // NEVER modifies PHNL CX809/808, YBCS CX147/146, user-customized routes, active tasks (on v4->v5),
  // or ANY archived Logbook entries.
  if (prevCatalogVersion < 5) {
    const seedRouteByDest = new Map<string, RoutePair>();
    for (const sr of SEED_ROUTES) {
      seedRouteByDest.set(sr.destIcao.toUpperCase(), sr);
    }

    routes = routes.map((r) => {
      const destUpper = (r.destIcao || '').toUpperCase();
      const outNorm = normalizeFlightNumber(r.outboundFlightNo || '');
      const inNorm = normalizeFlightNumber(r.inboundFlightNo || '');
      const latestSeed = seedRouteByDest.get(destUpper);

      // Explicit PHNL CX807 hotfix (for snapshots < v4)
      if (destUpper === 'PHNL' && outNorm === 'CX807') {
        return {
          ...r,
          outboundFlightNo: 'CX809',
          inboundFlightNo: 'CX808',
          flightTier: 'TIER1_FLAGSHIP',
        };
      }

      // Preserve PHNL CX809/808 & YBCS CX147/146 while attaching flightTier
      if (
        (destUpper === 'PHNL' && outNorm === 'CX809' && inNorm === 'CX808') ||
        (destUpper === 'YBCS' && outNorm === 'CX147' && inNorm === 'CX146')
      ) {
        return {
          ...r,
          flightTier: r.flightTier || latestSeed?.flightTier || 'TIER1_FLAGSHIP',
        };
      }

      // Smoothly upgrade unmodified legacy (v1–v4) built-in CPA seed routes
      const isCpaRoute = (r.airlineIcao || 'CPA').toUpperCase() === 'CPA';
      const legacyPairs = LEGACY_CPA_SEED_FLIGHT_PAIRS[destUpper];
      if (isCpaRoute && latestSeed) {
        const matchesLegacyDefault =
          legacyPairs?.some(([legOut, legIn]) => outNorm === legOut && inNorm === legIn) ?? false;
        if (matchesLegacyDefault) {
          return {
            ...r,
            outboundFlightNo: latestSeed.outboundFlightNo,
            inboundFlightNo: latestSeed.inboundFlightNo,
            flightTier: latestSeed.flightTier,
          };
        }
        // Already on v5 seed numbers -> ensure flightTier is attached
        if (
          outNorm === normalizeFlightNumber(latestSeed.outboundFlightNo) &&
          inNorm === normalizeFlightNumber(latestSeed.inboundFlightNo) &&
          !r.flightTier
        ) {
          return {
            ...r,
            flightTier: latestSeed.flightTier,
          };
        }
      }
      return r;
    });

    if (prevCatalogVersion < 4) {
      dispatches = dispatches.map((task) => {
        if (task.status === 'COMPLETED') return task;
        const outDep = (task.outbound?.depIcao || '').toUpperCase();
        const outArr = (task.outbound?.arrIcao || '').toUpperCase();
        const inDep = (task.inbound?.depIcao || '').toUpperCase();
        const inArr = (task.inbound?.arrIcao || '').toUpperCase();
        const involvesPhnl =
          outDep === 'PHNL' || outArr === 'PHNL' || inDep === 'PHNL' || inArr === 'PHNL';
        if (!involvesPhnl) return task;

        let changed = false;
        let nextOutbound = task.outbound;
        let nextInbound = task.inbound;

        if (nextOutbound) {
          const outNorm = normalizeFlightNumber(nextOutbound.flightNo || '');
          if (outNorm === 'CX807') {
            nextOutbound = { ...nextOutbound, flightNo: 'CX809' };
            changed = true;
          }
        }

        if (nextInbound) {
          const inNorm = normalizeFlightNumber(nextInbound.flightNo || '');
          if (!inNorm || inNorm === 'CX807') {
            nextInbound = { ...nextInbound, flightNo: 'CX808' };
            changed = true;
          }
        }

        if (!changed) return task;
        return {
          ...task,
          outbound: nextOutbound,
          inbound: nextInbound,
          updatedAtUtc: new Date().toISOString(),
        };
      });
    }
  }

  const syncedSeedCatalogVersion = Math.max(prevCatalogVersion, SEED_CATALOG_VERSION);

  // SSOT Reconciliation: always derive fleet hours/cycles/lastFlight from logs on load/import
  const reconciledFleet = reconcileFleetFromLogs(
    fleet,
    logs,
    dispatches,
    profile.homeBase || 'VHHH'
  );

  return {
    schemaVersion: SCHEMA_VERSION,
    syncedSeedCatalogVersion,
    purgedSeedRoutes,
    exportedAtUtc: new Date().toISOString(),
    source: parsed.source === 'supabase' ? 'supabase' : 'local',
    profile,
    fleet: reconciledFleet,
    routes,
    dispatches,
    logs,
    customAirports,
  };
}

class LocalStorageEfbRepository implements IEfbDataRepository {
  public readonly mode = 'local' as const;

  private readStateSync(): EfbSnapshot {
    try {
      const rawV2 = window.localStorage.getItem(STORAGE_KEY_V2);
      if (rawV2) {
        const parsed = JSON.parse(rawV2) as Partial<EfbSnapshot>;
        const hydrated = validateAndHydrateSnapshot(parsed);
        if (
          (parsed.syncedSeedCatalogVersion ?? 0) < (hydrated.syncedSeedCatalogVersion ?? 0)
        ) {
          this.writeStateSync(hydrated);
        }
        return hydrated;
      }

      // Smooth migration from Phase 0 / Phase 1 (myefb_cpa_state_v1)
      const rawV1 = window.localStorage.getItem(STORAGE_KEY_V1_LEGACY);
      if (rawV1) {
        const migrated = validateAndHydrateSnapshot(JSON.parse(rawV1) as Partial<EfbSnapshot>);
        this.writeStateSync(migrated);
        return migrated;
      }

      const seeded = createInitialSnapshot();
      this.writeStateSync(seeded);
      return seeded;
    } catch (err) {
      console.error('[MyEFB] Failed to parse local storage, falling back to seed:', err);
      const seeded = createInitialSnapshot();
      this.writeStateSync(seeded);
      return seeded;
    }
  }

  private writeStateSync(snapshot: EfbSnapshot): void {
    const updated: EfbSnapshot = {
      ...snapshot,
      schemaVersion: SCHEMA_VERSION,
      syncedSeedCatalogVersion: snapshot.syncedSeedCatalogVersion ?? SEED_CATALOG_VERSION,
      exportedAtUtc: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(updated));
  }

  async loadSnapshot(): Promise<EfbSnapshot> {
    return this.readStateSync();
  }

  async saveProfile(profile: PilotProfile): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({ ...current, profile });
  }

  async saveFleet(fleet: Aircraft[]): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({ ...current, fleet });
  }

  async saveRoutes(routes: RoutePair[], purgedSeedRoutes?: boolean): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({
      ...current,
      routes,
      ...(typeof purgedSeedRoutes === 'boolean' ? { purgedSeedRoutes } : {}),
    });
  }

  async saveDispatches(dispatches: DispatchTask[]): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({ ...current, dispatches });
  }

  async saveLogs(logs: FlightLogEntry[]): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({ ...current, logs });
  }

  async saveCustomAirports(customAirports: Record<string, AirportMeta>): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({ ...current, customAirports });
  }

  async exportJsonBackup(): Promise<string> {
    const snapshot = this.readStateSync();
    return JSON.stringify(
      {
        ...snapshot,
        exportedAtUtc: new Date().toISOString(),
      },
      null,
      2
    );
  }

  async importJsonBackup(rawJson: string): Promise<EfbSnapshot> {
    let parsed: Partial<EfbSnapshot>;
    try {
      parsed = JSON.parse(rawJson) as Partial<EfbSnapshot>;
    } catch {
      throw new Error('JSON 格式无效，请检查备份文件是否完整。');
    }

    if (!parsed || (!Array.isArray(parsed.fleet) && !Array.isArray(parsed.routes))) {
      throw new Error('未识别到有效的 MyEFB 备份数据结构（缺少 fleet 或 routes 字段）。');
    }

    const hydrated = validateAndHydrateSnapshot(parsed);
    this.writeStateSync(hydrated);
    return hydrated;
  }

  async hydrateFromCloudSnapshot(cloudSnapshot: EfbSnapshot): Promise<EfbSnapshot> {
    const hydrated = validateAndHydrateSnapshot({
      ...cloudSnapshot,
      source: 'supabase',
    });
    this.writeStateSync(hydrated);
    return hydrated;
  }

  async resetToFactorySeed(): Promise<EfbSnapshot> {
    const fresh = createInitialSnapshot();
    this.writeStateSync(fresh);
    return fresh;
  }
}

/**
 * Environment-driven Supabase config placeholder for Phase 2 (never hardcode keys!)
 */
export const supabaseEnvConfig = {
  url: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  anonKey: ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)) as
    | string
    | undefined,
  get isConfigured(): boolean {
    return Boolean(this.url && this.anonKey);
  },
};

export const storageService: IEfbDataRepository = new LocalStorageEfbRepository();

export function getAllAirportsMap(
  customAirports: Record<string, AirportMeta>
): Record<string, AirportMeta> {
  return {
    ...BUILTIN_AIRPORTS,
    ...customAirports,
  };
}
