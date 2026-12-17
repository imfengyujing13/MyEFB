import { BUILTIN_AIRPORTS, SEED_FLEET, SEED_ROUTES } from '../data/seedData';
import {
  Aircraft,
  AirportMeta,
  DispatchTask,
  EfbSnapshot,
  FlightLogEntry,
  RoutePair,
} from '../types/efb';

const STORAGE_KEY = 'myefb_cpa_state_v1';
const SCHEMA_VERSION = 1;

/**
 * Abstract Data Repository Interface
 * Designed so Phase 2 can swap LocalStorageProvider with SupabaseStorageProvider
 * (reading VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from .env.local)
 * without touching any UI component logic.
 */
export interface IEfbDataRepository {
  readonly mode: 'local' | 'supabase';
  loadSnapshot(): Promise<EfbSnapshot>;
  saveFleet(fleet: Aircraft[]): Promise<void>;
  saveRoutes(routes: RoutePair[]): Promise<void>;
  saveDispatches(dispatches: DispatchTask[]): Promise<void>;
  saveLogs(logs: FlightLogEntry[]): Promise<void>;
  saveCustomAirports(airports: Record<string, AirportMeta>): Promise<void>;
  exportJsonBackup(): Promise<string>;
  importJsonBackup(rawJson: string): Promise<EfbSnapshot>;
  resetToFactorySeed(): Promise<EfbSnapshot>;
}

function createInitialSnapshot(): EfbSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAtUtc: new Date().toISOString(),
    source: 'local',
    fleet: structuredClone(SEED_FLEET),
    routes: structuredClone(SEED_ROUTES),
    dispatches: [],
    logs: [],
    customAirports: {},
  };
}

function validateAndHydrateSnapshot(parsed: Partial<EfbSnapshot> | null): EfbSnapshot {
  if (!parsed || typeof parsed !== 'object') {
    return createInitialSnapshot();
  }

  // Ensure all 49 seed aircraft exist unless intentionally managed, preserving existing stats
  const fleet = Array.isArray(parsed.fleet) && parsed.fleet.length > 0
    ? parsed.fleet
    : structuredClone(SEED_FLEET);

  const routes = Array.isArray(parsed.routes) && parsed.routes.length > 0
    ? parsed.routes
    : structuredClone(SEED_ROUTES);

  const dispatches = Array.isArray(parsed.dispatches) ? parsed.dispatches : [];
  const logs = Array.isArray(parsed.logs) ? parsed.logs : [];
  const customAirports =
    parsed.customAirports && typeof parsed.customAirports === 'object'
      ? parsed.customAirports
      : {};

  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAtUtc: new Date().toISOString(),
    source: parsed.source === 'supabase' ? 'supabase' : 'local',
    fleet,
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
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = createInitialSnapshot();
        this.writeStateSync(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw) as Partial<EfbSnapshot>;
      return validateAndHydrateSnapshot(parsed);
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
      exportedAtUtc: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }

  async loadSnapshot(): Promise<EfbSnapshot> {
    return this.readStateSync();
  }

  async saveFleet(fleet: Aircraft[]): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({ ...current, fleet });
  }

  async saveRoutes(routes: RoutePair[]): Promise<void> {
    const current = this.readStateSync();
    this.writeStateSync({ ...current, routes });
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
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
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
