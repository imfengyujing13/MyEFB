import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookMarked,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Globe2,
  Info,
  Map as MapIcon,
  Navigation,
  Plus,
  Radio,
  Search,
  Send,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { getGlobalAirportsCount } from '../data/airportDb';
import { REGIONS } from '../data/seedData';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  DispatchTask,
  FlightLogEntry,
  PilotProfile,
  Region,
  RoutePair,
  TripType,
} from '../types/efb';
import {
  checkFlightNumberConflicts,
  FlightNumberGuardResult,
  getThreeDigitSlotLedger,
} from '../utils/flightNumberGuard';
import { ParsedFlightPlan } from '../utils/flightPlanParser';
import { partitionRouteBook } from '../utils/routeBookUtils';
import { CompanyNetworkEntry } from '../utils/scheduleTimetableEngine';
import {
  calculateGreatCircleNm,
  formatAirportLocal,
  getActiveClockIso,
  resolveAirportMeta,
} from '../utils/timeUtils';
import { CompanyNetworkPanel } from './CompanyNetworkPanel';
import { FlightPlanDropzone } from './FlightPlanDropzone';
import { NetworkExplorerPanel } from './NetworkExplorerPanel';
import { RouteDetailModal } from './RouteDetailModal';

interface RoutesViewProps {
  fleet: Aircraft[];
  routes: RoutePair[];
  logs: FlightLogEntry[];
  dispatches: DispatchTask[];
  profile: PilotProfile;
  customAirports: Record<string, AirportMeta>;
  externalFilterIcao?: string | null;
  onClearExternalFilter?: () => void;
  onSaveSimbriefUsername?: (username: string) => void;
  onDispatchRoute: (route: RoutePair, tripType: TripType) => void;
  onAddRoute: (newRoute: RoutePair, airportMeta: AirportMeta) => void;
  onToggleFavoriteRoute: (routeId: string) => void;
  onPurgeUnflownSeeds: () => void;
  onGoBidRoute?: (entry: CompanyNetworkEntry) => void;
}

function inferRegionFromAirport(meta: AirportMeta): Region {
  const tz = (meta.timezone || '').toLowerCase();
  const icao = (meta.icao || '').toUpperCase();
  const country = (meta.country || '').toUpperCase();

  if (['CN', 'HK', 'MO', 'TW'].includes(country) || /^(Z|VH|VM|RC)/.test(icao)) return '大中华';
  if (['JP', 'KR'].includes(country) || /^(RJ|RO|RK)/.test(icao)) return '日韩';
  if (
    ['SG', 'MY', 'TH', 'VN', 'PH', 'ID', 'KH', 'LA', 'MM', 'BN'].includes(country) ||
    /^(WS|WM|VT|VV|RP|WI|WA|VD|VL|VY)/.test(icao)
  ) {
    return '东南亚';
  }
  if (
    ['AE', 'QA', 'SA', 'OM', 'BH', 'KW', 'IL', 'JO', 'TR'].includes(country) ||
    /^(OM|OT|OE|OO|OB|OK|LL|OJ)/.test(icao)
  ) {
    return '中东';
  }
  if (tz.startsWith('australia/') || tz.startsWith('pacific/auckland') || /^(Y|NZ)/.test(icao)) {
    return '大洋洲';
  }
  if (tz.startsWith('europe/') || /^[ELU]/.test(icao)) return '欧洲';
  if (tz.startsWith('africa/') || /^[FHDG]/.test(icao)) return '非洲';
  if (
    ['BR', 'AR', 'CL', 'CO', 'PE', 'EC', 'UY', 'PY', 'BO', 'VE'].includes(country) ||
    /^S[A-Z]/.test(icao)
  ) {
    return '南美';
  }
  if (tz.startsWith('america/') || /^[KCMP]/.test(icao)) return '北美';
  return '自定义';
}

function suggestReturnFlightNo(outboundNo: string): string {
  const clean = outboundNo.trim().toUpperCase();
  const m = clean.match(/^([A-Z0-9]{2,3}?)(\d+)$/);
  if (!m) return clean;
  const prefix = m[1];
  const rawDigits = m[2];
  const num = Number(rawDigits);
  if (!Number.isFinite(num) || num <= 0) return clean;
  const returnNum = num % 2 === 1 ? Math.max(1, num - 1) : num + 1;
  const padded = String(returnNum).padStart(rawDigits.length, '0');
  return `${prefix}${padded}`;
}

function formatEteRangeDisplay(eteMinutes: number): string {
  const low = Math.max(30, Math.floor((eteMinutes - 15) / 15) * 15);
  const high = Math.max(low + 30, Math.ceil((eteMinutes + 15) / 15) * 15);
  const fmt = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;
  return `${fmt(low)}–${fmt(high)}`;
}

const COMMON_TIMEZONES = [
  { label: 'UTC (标准世界时)', value: 'UTC' },
  { label: 'Asia/Hong_Kong (香港/台北 UTC+8)', value: 'Asia/Hong_Kong' },
  { label: 'Asia/Tokyo (东京/大阪 UTC+9)', value: 'Asia/Tokyo' },
  { label: 'Asia/Seoul (首尔 UTC+9)', value: 'Asia/Seoul' },
  { label: 'Asia/Singapore (新加坡/吉隆坡 UTC+8)', value: 'Asia/Singapore' },
  { label: 'Asia/Bangkok (曼谷/河内 UTC+7)', value: 'Asia/Bangkok' },
  { label: 'Australia/Brisbane (凯恩斯/布里斯班 UTC+10)', value: 'Australia/Brisbane' },
  { label: 'Australia/Sydney (悉尼/墨尔本)', value: 'Australia/Sydney' },
  { label: 'Pacific/Auckland (奥克兰)', value: 'Pacific/Auckland' },
  { label: 'Europe/London (伦敦/都柏林)', value: 'Europe/London' },
  { label: 'Europe/Paris (巴黎/法兰克福/维也纳)', value: 'Europe/Paris' },
  { label: 'Europe/Helsinki (赫尔辛基/雅典)', value: 'Europe/Helsinki' },
  { label: 'Africa/Johannesburg (开普敦/约堡 UTC+2)', value: 'Africa/Johannesburg' },
  { label: 'America/Vancouver (温哥华/西雅图)', value: 'America/Vancouver' },
  { label: 'America/Chicago (达拉斯/奥斯汀/芝加哥)', value: 'America/Chicago' },
  { label: 'America/New_York (纽约/波士顿/多伦多)', value: 'America/New_York' },
];

export const RoutesView: React.FC<RoutesViewProps> = ({
  fleet,
  routes,
  logs,
  dispatches,
  profile,
  customAirports,
  externalFilterIcao,
  onClearExternalFilter,
  onSaveSimbriefUsername,
  onDispatchRoute,
  onAddRoute,
  onToggleFavoriteRoute,
  onPurgeUnflownSeeds,
  onGoBidRoute,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const totalGlobalAirports = useMemo(() => getGlobalAirportsCount(), []);
  const showCompanyNetwork =
    profile.pilotMode !== 'FREELANCE' || profile.livingFleetEnabled !== false;
  const [activeSubTab, setActiveSubTab] = useState<'BOOK' | 'COMPANY' | 'EXPLORE'>('BOOK');
  const effectiveSubTab =
    activeSubTab === 'COMPANY' && !showCompanyNetwork ? 'BOOK' : activeSubTab;

  const routePartition = useMemo(() => partitionRouteBook(routes, logs), [routes, logs]);
  const [bookBucket, setBookBucket] = useState<'FLOWN_FAV' | 'UNFLOWN_SEED' | 'ALL'>(() =>
    routePartition.flownOrFav.length > 0 || routePartition.unflownSeed.length === 0
      ? 'FLOWN_FAV'
      : 'ALL'
  );
  const [confirmPurgeOpen, setConfirmPurgeOpen] = useState<boolean>(false);

  const [selectedRegion, setSelectedRegion] = useState<'ALL' | Region>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showSlotLedger, setShowSlotLedger] = useState<boolean>(false);
  const [cardDirections, setCardDirections] = useState<Record<string, 'outbound' | 'inbound'>>({});
  const [detailTarget, setDetailTarget] = useState<{
    route: RoutePair;
    direction: 'outbound' | 'inbound';
  } | null>(null);

  const slotLedger = useMemo(() => getThreeDigitSlotLedger(routes), [routes]);
  const showCxLedger = useMemo(
    () =>
      (profile.callsignPrefix || '').toUpperCase() === 'CX' ||
      routes.some((r) => (r.airlineIcao || 'CPA').toUpperCase() === 'CPA'),
    [profile.callsignPrefix, routes]
  );

  React.useEffect(() => {
    if (externalFilterIcao) {
      setActiveSubTab('BOOK');
      setBookBucket('ALL');
      setSelectedRegion('ALL');
      setSearchQuery(externalFilterIcao);
    }
  }, [externalFilterIcao]);

  const hubMeta = resolveAirportMeta(profile.homeBase, customAirports);

  // Add Route Form State
  const [originIcao, setOriginIcao] = useState<string>(profile.homeBase || 'VHHH');
  const [region, setRegion] = useState<Region>('欧洲');
  const [city, setCity] = useState<string>('');
  const [destIcao, setDestIcao] = useState<string>('');
  const [destIata, setDestIata] = useState<string>('');
  const [destTimezone, setDestTimezone] = useState<string>('Europe/London');
  const [outboundNo, setOutboundNo] = useState<string>(profile.callsignPrefix || 'CX');
  const [inboundNo, setInboundNo] = useState<string>(profile.callsignPrefix || 'CX');
  const [distanceNm, setDistanceNm] = useState<number>(5000);
  const [estTimeStr, setEstTimeStr] = useState<string>('12h30–13h30');
  const [estHours, setEstHours] = useState<number>(13);
  const [notes, setNotes] = useState<string>('');
  const [opsRestriction, setOpsRestriction] = useState<string>('');
  const [parseHint, setParseHint] = useState<string | null>(null);

  const outboundConflicts = useMemo(
    () => checkFlightNumberConflicts(outboundNo, routes, undefined, destIcao),
    [outboundNo, routes, destIcao]
  );
  const inboundConflicts = useMemo(
    () => checkFlightNumberConflicts(inboundNo, routes, undefined, destIcao),
    [inboundNo, routes, destIcao]
  );
  const flightNoWarnings = useMemo(() => {
    const merged: FlightNumberGuardResult[] = [...outboundConflicts];
    for (const item of inboundConflicts) {
      if (
        !merged.some(
          (m) => m.flightNo === item.flightNo && m.kind === item.kind && m.severity === item.severity
        )
      ) {
        merged.push(item);
      }
    }
    return merged;
  }, [outboundConflicts, inboundConflicts]);

  const formatConflictWarning = (w: FlightNumberGuardResult): string => {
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
      return w.suggestedAlt
        ? `${base}${t.routes.conflictSuggestAlt} ${w.suggestedAlt}`
        : base;
    }
    if (w.kind === 'local_duplicate' && w.duplicateRoute) {
      const target = isZh
        ? `（${w.duplicateRoute.city} ${w.duplicateRoute.destIcao}）`
        : ` (${w.duplicateRoute.destIcao})`;
      return `${w.flightNo} ${t.routes.conflictLocalDupPrefix}${target}${t.routes.conflictLocalDupSuffix}`;
    }
    return w.flightNo;
  };

  const handleDestIcaoChange = (val: string, overrideOriginIcao?: string) => {
    const clean = val.toUpperCase();
    setDestIcao(clean);
    if (clean.length === 4) {
      const baseIcao = (overrideOriginIcao || originIcao || profile.homeBase || 'VHHH').toUpperCase();
      const meta = resolveAirportMeta(clean, customAirports);
      if (meta.iata) setDestIata(meta.iata);
      if (meta.city && meta.city !== clean) setCity(meta.city);
      if (meta.timezone) setDestTimezone(meta.timezone);
      setRegion(inferRegionFromAirport(meta));
      const gcNm = calculateGreatCircleNm(baseIcao, clean, customAirports);
      if (gcNm !== null) {
        setDistanceNm(gcNm);
        const estMin = Math.round((gcNm / 460 + 0.5) * 60);
        setEstHours(Number((estMin / 60).toFixed(2)));
        setEstTimeStr(formatEteRangeDisplay(estMin));
      }
    }
  };

  const handleParsedFlightPlanForNewRoute = (parsed: ParsedFlightPlan) => {
    const dep = parsed.depIcao.toUpperCase();
    const arr = parsed.arrIcao.toUpperCase();
    setOriginIcao(dep);
    handleDestIcaoChange(arr, dep);

    if (parsed.flightNo) {
      setOutboundNo(parsed.flightNo);
      setInboundNo(suggestReturnFlightNo(parsed.flightNo));
    }

    if (parsed.eteMinutes && parsed.eteMinutes > 0) {
      setEstHours(Number((parsed.eteMinutes / 60).toFixed(2)));
      setEstTimeStr(formatEteRangeDisplay(parsed.eteMinutes));
    }

    const notePieces: string[] = [];
    if (parsed.altnIcao) notePieces.push(`ALTN ${parsed.altnIcao}`);
    if (parsed.remarksSummary) notePieces.push(parsed.remarksSummary);
    if (notePieces.length > 0) {
      setNotes(notePieces.join(' · '));
    }

    setParseHint(
      isZh
        ? `已自动填充 ${dep} ↔ ${arr}${parsed.flightNo ? ` (${parsed.flightNo} / ${suggestReturnFlightNo(parsed.flightNo)})` : ''}，可微调后保存`
        : `Auto-filled ${dep} ↔ ${arr}${parsed.flightNo ? ` (${parsed.flightNo} / ${suggestReturnFlightNo(parsed.flightNo)})` : ''}. Review and save.`
    );
  };

  const bucketRoutes = useMemo(() => {
    if (bookBucket === 'FLOWN_FAV') return routePartition.flownOrFav;
    if (bookBucket === 'UNFLOWN_SEED') return routePartition.unflownSeed;
    return routes;
  }, [bookBucket, routePartition, routes]);

  const activeRegions = useMemo(() => {
    const allRegs: Region[] = [...REGIONS, '中东', '大中华', '南美', '自定义'];
    return allRegs.filter((reg) => bucketRoutes.some((r) => r.region === reg));
  }, [bucketRoutes]);

  const regionCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: bucketRoutes.length };
    for (const r of activeRegions) {
      counts[r] = bucketRoutes.filter((item) => item.region === r).length;
    }
    return counts;
  }, [bucketRoutes, activeRegions]);

  const filteredRoutes = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return bucketRoutes.filter((r) => {
      if (selectedRegion !== 'ALL' && r.region !== selectedRegion) return false;
      if (!q) return true;
      return (
        r.city.toUpperCase().includes(q) ||
        r.destIcao.toUpperCase().includes(q) ||
        r.destIata.toUpperCase().includes(q) ||
        r.outboundFlightNo.toUpperCase().includes(q) ||
        r.inboundFlightNo.toUpperCase().includes(q) ||
        r.notes.toUpperCase().includes(q)
      );
    });
  }, [bucketRoutes, selectedRegion, searchQuery]);

  const nowIso = getActiveClockIso(profile);

  const handleCreateRoute = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOrigin = (originIcao || hubMeta.icao).trim().toUpperCase();
    const originMeta = resolveAirportMeta(cleanOrigin, customAirports);
    const cleanIcao = destIcao.trim().toUpperCase();
    const cleanIata = destIata.trim().toUpperCase() || cleanIcao.slice(1);
    const cleanCity = city.trim();
    if (!cleanIcao || !cleanCity) return;

    const newRoute: RoutePair = {
      id: `${profile.airlineIcao.toLowerCase()}-custom-${cleanIcao.toLowerCase()}-${Date.now()}`,
      airlineIcao: profile.airlineIcao,
      region,
      city: cleanCity,
      hubIcao: originMeta.icao,
      hubIata: originMeta.iata,
      destIcao: cleanIcao,
      destIata: cleanIata,
      destTimezone,
      outboundFlightNo: outboundNo.trim().toUpperCase(),
      inboundFlightNo: inboundNo.trim().toUpperCase(),
      distanceNm: Number(distanceNm) || 1000,
      distanceDisplay: `~${Number(distanceNm) || 1000} NM`,
      estFlightTimeDisplay: estTimeStr.trim() || `${estHours}h00`,
      estMinutes: Math.round((Number(estHours) || 3) * 60),
      notes: notes.trim() || '自定义扩展航线',
      opsRestriction: opsRestriction.trim() || undefined,
      source: 'USER',
      isCustom: true,
    };

    const resolvedDestMeta = resolveAirportMeta(cleanIcao, customAirports);
    onAddRoute(newRoute, {
      icao: cleanIcao,
      iata: cleanIata,
      city: cleanCity,
      country: resolvedDestMeta.country,
      name: resolvedDestMeta.name,
      lat: resolvedDestMeta.lat,
      lon: resolvedDestMeta.lon,
      timezone: destTimezone,
    });

    setShowAddModal(false);
    setOriginIcao(profile.homeBase || 'VHHH');
    setCity('');
    setDestIcao('');
    setDestIata('');
    setOutboundNo(profile.callsignPrefix || 'CX');
    setInboundNo(profile.callsignPrefix || 'CX');
    setNotes('');
    setOpsRestriction('');
    setParseHint(null);
  };

  return (
    <div className="space-y-5">
      {/* Page Title, Dual Sub-Tab Switch & Add Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              {t.routes.title}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5 font-mono">
              {t.routes.baseLabel} <span className="text-[#38BDF8]">{hubMeta.icao}</span> ·{' '}
              <span className="text-white font-semibold">{routes.length}</span> {t.routes.pairsLabel}
            </p>
          </div>

          {/* Segmented Sub-Tab: My Route Book | Company Network | Explore Network (390px Single-Line Safe) */}
          <div className="inline-flex rounded-xl bg-[#111827] border border-slate-800 p-1 text-[11px] sm:text-xs max-w-full">
            <button
              type="button"
              onClick={() => setActiveSubTab('BOOK')}
              className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-semibold transition whitespace-nowrap ${
                effectiveSubTab === 'BOOK'
                  ? 'bg-[#006564] text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BookMarked className="w-3.5 h-3.5 shrink-0" />
              <span>{t.routes.tabMyRouteBook}</span>
              <span className="hidden sm:inline font-mono text-[10px] opacity-80">
                ({routes.length})
              </span>
            </button>
            {showCompanyNetwork && (
              <button
                type="button"
                onClick={() => setActiveSubTab('COMPANY')}
                className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-semibold transition whitespace-nowrap ${
                  effectiveSubTab === 'COMPANY'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span>{t.routes.tabCompanyNetwork}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSubTab('EXPLORE')}
              className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg font-semibold transition whitespace-nowrap ${
                effectiveSubTab === 'EXPLORE'
                  ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>{t.routes.tabExploreNetwork}</span>
              <span className="hidden sm:inline font-mono text-[10px] opacity-80">
                ({totalGlobalAirports.toLocaleString()})
              </span>
            </button>
          </div>
        </div>

        <button
          onClick={() => {
            setOriginIcao(profile.homeBase || 'VHHH');
            setOutboundNo(profile.callsignPrefix || 'CX');
            setInboundNo(profile.callsignPrefix || 'CX');
            setParseHint(null);
            setShowAddModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-100 transition self-start sm:self-auto"
        >
          <Plus className="w-4 h-4 text-[#38BDF8]" />
          <span>{t.routes.addRouteBtn}</span>
        </button>
      </div>

      {effectiveSubTab === 'EXPLORE' ? (
        <NetworkExplorerPanel
          profile={profile}
          routes={routes}
          dispatches={dispatches}
          logs={logs}
          customAirports={customAirports}
          onCollectRoute={onAddRoute}
          onOpenRouteDetail={(route) => setDetailTarget({ route, direction: 'outbound' })}
          onDispatchRoute={onDispatchRoute}
        />
      ) : effectiveSubTab === 'COMPANY' ? (
        <CompanyNetworkPanel
          fleet={fleet}
          routes={routes}
          profile={profile}
          customAirports={customAirports}
          onCollectRoute={onAddRoute}
          onOpenRouteDetail={(route) => setDetailTarget({ route, direction: 'outbound' })}
          onGoBidRoute={(entry) => {
            if (onGoBidRoute) {
              onGoBidRoute(entry);
            } else {
              onDispatchRoute(entry.routePairPreview, 'ROUND_TRIP');
            }
          }}
        />
      ) : (
        <>
          {/* Three-Tier Route Book Layer Bar + Optional Purge Seed Button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'FLOWN_FAV' as const,
                    label: t.routes.bucketFlownFav,
                    count: routePartition.flownOrFav.length,
                  },
                  {
                    id: 'UNFLOWN_SEED' as const,
                    label: t.routes.bucketUnflownSeed,
                    count: routePartition.unflownSeed.length,
                  },
                  {
                    id: 'ALL' as const,
                    label: t.routes.bucketAll,
                    count: routes.length,
                  },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setBookBucket(b.id);
                    setSelectedRegion('ALL');
                    setConfirmPurgeOpen(false);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition whitespace-nowrap ${
                    bookBucket === b.id
                      ? 'bg-[#006564]/45 text-white border-[#38BDF8]/45'
                      : 'bg-[#111827] text-slate-400 border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {b.label}{' '}
                  <span className="font-mono text-[11px] opacity-80">({b.count})</span>
                </button>
              ))}
            </div>

            {bookBucket === 'UNFLOWN_SEED' && routePartition.unflownSeed.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmPurgeOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/35 text-xs font-medium text-rose-300 transition whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.routes.purgeSeedBtn}</span>
              </button>
            )}
          </div>

          {confirmPurgeOpen && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-rose-200">{t.routes.purgeSeedConfirmTitle}</div>
                <div className="text-[11px] text-rose-200/80">{t.routes.purgeSeedConfirmDesc}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmPurgeOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 hover:text-white"
                >
                  {isZh ? '取消' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPurgeUnflownSeeds();
                    setConfirmPurgeOpen(false);
                    setBookBucket('FLOWN_FAV');
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-xs font-bold text-slate-950 transition"
                >
                  {t.routes.purgeSeedConfirmBtn}
                </button>
              </div>
            </div>
          )}

          {/* Region Pills & Search Input */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-[#111827] p-3.5 rounded-2xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...activeRegions] as const).map((r) => {
            const active = selectedRegion === r;
            const label = r === 'ALL' ? t.routes.allRegions : r;
            return (
              <button
                key={r}
                onClick={() => setSelectedRegion(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#006564] text-white border border-[#38BDF8]/40 shadow'
                    : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`font-mono text-[11px] px-1.5 rounded ${
                    active ? 'bg-black/30 text-[#38BDF8]' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {regionCounts[r] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (externalFilterIcao && onClearExternalFilter) onClearExternalFilter();
            }}
            placeholder={t.routes.searchPlaceholder}
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#0B0F19] border border-slate-700/80 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                if (onClearExternalFilter) onClearExternalFilter();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible 3-Digit Flagship Slot Ledger (Default Collapsed) */}
      {showCxLedger && (
        <div className="rounded-xl bg-[#111827] border border-slate-800/90 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowSlotLedger((prev) => !prev)}
            className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-slate-800/50 transition"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {showSlotLedger ? (
                <ChevronDown className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              )}
              <span className="font-medium text-slate-200 truncate">
                {t.routes.slotLedgerTitle}
              </span>
              <span className="font-mono text-[11px] text-[#38BDF8] whitespace-nowrap">
                {isZh ? '（' : ' ('}
                {t.routes.slotLedgerAllocated} {slotLedger.totalUsedPairs} / {slotLedger.totalCapacity}{' '}
                {t.routes.slotLedgerPairsUnit}
                {isZh ? '）' : ')'}
              </span>
            </div>
            <span className="font-mono text-[11px] text-emerald-300 whitespace-nowrap shrink-0">
              {t.routes.slotLedgerRemaining} {slotLedger.totalRemainingPairs}
            </span>
          </button>

          {showSlotLedger && (
            <div className="px-3.5 pb-3 pt-2 border-t border-slate-800/80 space-y-2">
              <div className="text-[11px] text-slate-400">
                {t.routes.slotLedgerSubtitle}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {slotLedger.bands.map((b) => {
                  const pct =
                    b.totalCapacity > 0
                      ? Math.min(100, Math.round((b.usedPairs / b.totalCapacity) * 100))
                      : 0;
                  return (
                    <div
                      key={b.key}
                      className="rounded-lg bg-[#0B0F19] border border-slate-800 px-2.5 py-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-slate-200 truncate">
                          {isZh ? b.labelZh : b.labelEn}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                          {b.bandRangeLabel}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between font-mono text-[11px]">
                        <span className="text-[#38BDF8] font-bold">{b.usedPairs}</span>
                        <span className="text-slate-400">
                          {t.routes.slotLedgerRemaining}{' '}
                          <strong className="text-emerald-300">{b.remainingPairs}</strong>
                        </span>
                      </div>
                      <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#38BDF8]"
                          style={{ width: `${Math.max(pct, b.usedPairs > 0 ? 6 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Map Airport Filter Chip */}
      {externalFilterIcao && (
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setSearchQuery('');
              if (onClearExternalFilter) onClearExternalFilter();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition"
          >
            <span>ICAO: {externalFilterIcao}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Routes Cards Grid */}
      {filteredRoutes.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-8 sm:p-10 text-center space-y-3">
          {bookBucket === 'FLOWN_FAV' && !searchQuery ? (
            <>
              <div className="text-sm font-semibold text-white">{t.routes.emptyFlownFavTitle}</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {t.routes.emptyFlownFavDesc}
              </p>
              <button
                type="button"
                onClick={() => setActiveSubTab('EXPLORE')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/40 text-xs font-semibold text-white transition"
              >
                <Compass className="w-4 h-4 text-[#38BDF8]" />
                <span>{t.routes.goToExploreBtn}</span>
              </button>
            </>
          ) : (
            <div className="text-sm text-slate-400">{t.routes.noMatch}</div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredRoutes.map((route) => {
            const dir = cardDirections[route.id] || 'outbound';
            const isInbound = dir === 'inbound';
            const flownCount = routePartition.flownCountByRouteId[route.id] || 0;
            const fromIcao = isInbound ? route.destIcao : route.hubIcao;
            const fromIata = isInbound ? route.destIata : route.hubIata;
            const fromCity = isInbound
              ? route.city
              : resolveAirportMeta(route.hubIcao, customAirports).city;
            const toIcao = isInbound ? route.hubIcao : route.destIcao;
            const toIata = isInbound ? route.hubIata : route.destIata;
            const toCity = isInbound
              ? resolveAirportMeta(route.hubIcao, customAirports).city
              : route.city;

            return (
              <div
                key={route.id}
                className="group rounded-2xl bg-[#111827] border border-slate-800 hover:border-[#38BDF8]/50 transition flex flex-col justify-between p-5 shadow-lg"
              >
                <div>
                  {/* Top Row: Region + Flown Count + Distance + Favorite Star */}
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#006564]/25 text-emerald-300 border border-[#006564]/60 whitespace-nowrap">
                        {route.region}
                      </span>
                      {flownCount > 0 && (
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35 whitespace-nowrap">
                          {t.routes.flownCountBadge} {flownCount}
                          {isZh ? ' 次' : 'x'}
                        </span>
                      )}
                      {route.source === 'EXPLORE' && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30">
                          EXPLORE
                        </span>
                      )}
                      {profile.livingFleetEnabled !== false && profile.pilotMode !== 'FREELANCE' && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-300/90 border border-emerald-500/30 whitespace-nowrap">
                          {t.routes.aiHostedBadge}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1 font-mono text-xs text-slate-400">
                        <Navigation className="w-3 h-3 text-[#38BDF8]" />
                        <span>{route.distanceDisplay}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleFavoriteRoute(route.id)}
                        title={isZh ? '收藏/取消收藏' : 'Toggle favorite'}
                        className={`p-1 rounded-lg border transition ${
                          route.isFavorite
                            ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                            : 'bg-[#0B0F19] border-slate-800 text-slate-500 hover:text-amber-300'
                        }`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${route.isFavorite ? 'fill-amber-300' : ''}`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Airport Codes & Clickable Direction Flight No Pills */}
                  <div className="flex items-center justify-between bg-[#0B0F19] rounded-xl px-3.5 py-3 border border-slate-800/90 gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-lg font-bold text-white">{fromIcao}</div>
                      <div className="text-xs text-slate-400 truncate">
                        <span className="whitespace-nowrap">{fromCity}</span> ·{' '}
                        <span className="font-mono">{fromIata}</span>
                      </div>
                    </div>

                    <div className="flex flex-col items-center shrink-0">
                      <div className="inline-flex items-center rounded-lg bg-[#111827] border border-slate-800 p-0.5 font-mono text-xs font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            setCardDirections((prev) => ({ ...prev, [route.id]: 'outbound' }))
                          }
                          title={isZh ? '切换为去程视角' : 'Outbound view'}
                          className={`px-2 py-0.5 rounded-md transition whitespace-nowrap ${
                            !isInbound
                              ? 'bg-[#006564] text-[#38BDF8] shadow'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {route.outboundFlightNo}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCardDirections((prev) => ({ ...prev, [route.id]: 'inbound' }))
                          }
                          title={isZh ? '切换为回程视角' : 'Inbound view'}
                          className={`px-2 py-0.5 rounded-md transition whitespace-nowrap ${
                            isInbound
                              ? 'bg-[#006564] text-[#38BDF8] shadow'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {route.inboundFlightNo}
                        </button>
                      </div>
                      <div className="flex items-center gap-1 mt-1 text-[10px] text-slate-400">
                        <ArrowRight className="w-3 h-3 text-[#38BDF8]" />
                        <span className="whitespace-nowrap">
                          {isInbound ? t.routes.dirInboundLabel : t.routes.dirOutboundLabel}
                        </span>
                      </div>
                    </div>

                    <div className="text-right min-w-0">
                      <div className="font-mono text-lg font-bold text-[#38BDF8]">{toIcao}</div>
                      <div className="text-xs text-slate-200 font-medium truncate">
                        <span className="whitespace-nowrap">{toCity}</span> ·{' '}
                        <span className="font-mono text-slate-400">{toIata}</span>
                      </div>
                    </div>
                  </div>

                  {/* Flight Time & Dynamic Arrival 24h Local Clock */}
                  <div className="mt-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                        <span>{t.routes.estTime}</span>
                      </span>
                      <span className="font-mono text-slate-200 font-medium">
                        {route.estFlightTimeDisplay}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Globe2 className="w-3.5 h-3.5 text-slate-500" />
                        <span>
                          {isInbound ? t.routes.arrBaseLocalNow : t.routes.destLocalNow} ({toIcao})
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-300">
                        {formatAirportLocal(nowIso, toIcao, customAirports)}
                      </span>
                    </div>
                  </div>

                  {route.opsRestriction && (
                    <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>{route.opsRestriction}</span>
                    </div>
                  )}

                  {route.notes && (
                    <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-[#0B0F19]/60 border border-slate-800/80 text-[11px] text-slate-400">
                      {isZh ? '备注：' : 'Note: '}
                      {route.notes}
                    </div>
                  )}
                </div>

                {/* Consolidated Action Buttons: Dispatch Mission + Route Details */}
                <div className="mt-4 pt-3 border-t border-slate-800/90 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onDispatchRoute(route, isInbound ? 'ONE_WAY_IN' : 'ROUND_TRIP')
                    }
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white border border-[#38BDF8]/30 transition"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t.routes.dispatchTaskBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTarget({ route, direction: dir })}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B0F19] hover:bg-slate-800 text-xs font-medium text-slate-200 border border-slate-700/80 transition whitespace-nowrap"
                  >
                    <MapIcon className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>{t.routes.routeDetailsBtn}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* Add Custom Route Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl bg-[#111827] border border-slate-700 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                {t.routes.addRouteBtn} ({hubMeta.icao} · {t.routes.greatCircleAuto})
              </h2>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateRoute} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* SimBrief & .fpl/.pln Auto-Fill Dropzone */}
              <div className="space-y-1.5">
                <FlightPlanDropzone
                  compact
                  simbriefUsername={profile.simbriefUsername}
                  onSaveSimbriefUsername={onSaveSimbriefUsername}
                  onParsed={handleParsedFlightPlanForNewRoute}
                />
                {parseHint && (
                  <div className="text-[11px] font-mono text-emerald-300 px-1">
                    {parseHint}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '始发基地 (ICAO)' : 'Origin ICAO'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={originIcao}
                    onChange={(e) => {
                      const nextOrigin = e.target.value.toUpperCase();
                      setOriginIcao(nextOrigin);
                      if (nextOrigin.length === 4 && destIcao.length === 4) {
                        const gcNm = calculateGreatCircleNm(nextOrigin, destIcao, customAirports);
                        if (gcNm !== null) setDistanceNm(gcNm);
                      }
                    }}
                    placeholder="VHHH"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '所属区域' : 'Region'}
                  </label>
                  <select
                    value={region}
                    onChange={(e) => setRegion(e.target.value as Region)}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
                  >
                    {[...REGIONS, '中东', '大中华', '南美', '自定义'].map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {isZh ? '目的地城市' : 'Dest City'}
                  </label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="如: 伦敦希思罗"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">机场四字码 (ICAO · 自动识别时区与大圆距离)</label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={destIcao}
                    onChange={(e) => handleDestIcaoChange(e.target.value)}
                    placeholder="EGLL"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-[#38BDF8] uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">机场三字码 (IATA)</label>
                  <input
                    type="text"
                    required
                    maxLength={3}
                    value={destIata}
                    onChange={(e) => setDestIata(e.target.value.toUpperCase())}
                    placeholder="LHR"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">目的站时区 (用于自动换算当地时间)</label>
                <select
                  value={destTimezone}
                  onChange={(e) => setDestTimezone(e.target.value)}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                >
                  {!COMMON_TIMEZONES.some((tz) => tz.value === destTimezone) && destTimezone && (
                    <option value={destTimezone}>{destTimezone} (Auto)</option>
                  )}
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      {isZh
                        ? `去程航班号 (${originIcao || hubMeta.icao} 出港)`
                        : `Outbound Flight No (${originIcao || hubMeta.icao} Dep)`}
                    </label>
                    <input
                      type="text"
                      required
                      value={outboundNo}
                      onChange={(e) => setOutboundNo(e.target.value.toUpperCase())}
                      placeholder="CX351"
                      className={`w-full rounded-lg bg-[#0B0F19] border px-3 py-2 text-xs font-mono text-white ${
                        outboundConflicts.some((w) => w.severity === 'conflict')
                          ? 'border-amber-500/70 focus:border-amber-400'
                          : 'border-slate-700'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      {isZh
                        ? `回程航班号 (返抵 ${originIcao || hubMeta.icao})`
                        : `Inbound Flight No (Return ${originIcao || hubMeta.icao})`}
                    </label>
                    <input
                      type="text"
                      required
                      value={inboundNo}
                      onChange={(e) => setInboundNo(e.target.value.toUpperCase())}
                      placeholder="CX352"
                      className={`w-full rounded-lg bg-[#0B0F19] border px-3 py-2 text-xs font-mono text-white ${
                        inboundConflicts.some((w) => w.severity === 'conflict')
                          ? 'border-amber-500/70 focus:border-amber-400'
                          : 'border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                {flightNoWarnings.length > 0 && (
                  <div className="space-y-1">
                    {flightNoWarnings.map((w) => {
                      const isInfo = w.severity === 'same_route_info';
                      return (
                        <div
                          key={`${w.flightNo}-${w.kind}-${w.severity}`}
                          role={isInfo ? 'status' : 'alert'}
                          className={`rounded-lg px-3 py-2 flex items-start gap-1.5 text-[11px] leading-snug border ${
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
                          <span>{formatConflictWarning(w)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">大圆距离 (NM)</label>
                  <input
                    type="number"
                    min={50}
                    value={distanceNm}
                    onChange={(e) => setDistanceNm(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">参考航时区间</label>
                  <input
                    type="text"
                    value={estTimeStr}
                    onChange={(e) => setEstTimeStr(e.target.value)}
                    placeholder="13h30–14h30"
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">均值小时数</label>
                  <input
                    type="number"
                    step="0.25"
                    min={0.5}
                    value={estHours}
                    onChange={(e) => setEstHours(Number(e.target.value))}
                    className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {t.routes.opsRestrictionLabel}
                </label>
                <input
                  type="text"
                  value={opsRestriction}
                  onChange={(e) => setOpsRestriction(e.target.value)}
                  placeholder={t.routes.opsRestrictionPlaceholder}
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-amber-200 placeholder:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">运行备注</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="例如: 欧洲干线 / 宵禁时间提示"
                  className="w-full rounded-lg bg-[#0B0F19] border border-slate-700 px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="pt-2 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-xs text-slate-300"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#006564] hover:bg-[#008987] text-xs font-semibold text-white"
                >
                  保存航线
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Localized 2D Route Detail Modal */}
      {detailTarget && (
        <RouteDetailModal
          mode="route"
          route={detailTarget.route}
          initialDirection={detailTarget.direction}
          logs={logs}
          profile={profile}
          customAirports={customAirports}
          onClose={() => setDetailTarget(null)}
          onDispatchRoute={onDispatchRoute}
        />
      )}
    </div>
  );
};
