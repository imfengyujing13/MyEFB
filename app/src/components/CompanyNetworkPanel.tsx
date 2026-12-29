import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Layers,
  Map as MapIcon,
  Navigation,
  Package,
  Plane,
  Radio,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  PilotProfile,
  Region,
  RoutePair,
} from '../types/efb';
import {
  buildCompanyNetworkDirectory,
  CompanyNetworkCategory,
  CompanyNetworkEntry,
} from '../utils/scheduleTimetableEngine';
import { formatLocalizedAirportCity } from '../utils/airportCityZh';
import { resolveAirportMeta } from '../utils/timeUtils';

interface CompanyNetworkPanelProps {
  fleet: Aircraft[];
  routes: RoutePair[];
  profile: PilotProfile;
  customAirports: Record<string, AirportMeta>;
  onCollectRoute: (newRoute: RoutePair, airportMeta: AirportMeta) => void;
  onOpenRouteDetail: (route: RoutePair) => void;
  onGoBidRoute: (entry: CompanyNetworkEntry) => void;
}

const PAGE_SIZE = 30;

export const CompanyNetworkPanel: React.FC<CompanyNetworkPanelProps> = ({
  fleet,
  routes,
  profile,
  customAirports,
  onCollectRoute,
  onOpenRouteDetail,
  onGoBidRoute,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | CompanyNetworkCategory>('ALL');
  const [regionFilter, setRegionFilter] = useState<'ALL' | Region>('ALL');
  const [aircraftTypeFilter, setAircraftTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  const directory = useMemo(
    () => buildCompanyNetworkDirectory(fleet, routes, profile, customAirports),
    [fleet, routes, profile, customAirports]
  );

  const categoryCounts = useMemo(
    () => ({
      ALL: directory.entries.length,
      PAX: directory.paxDestinationCount,
      CARGO: directory.cargoDestinationCount,
      MULTI_LEG: directory.multiLegChainCount,
    }),
    [directory]
  );

  const availableRegions = useMemo(() => {
    const order: Region[] = [
      '大中华',
      '日韩',
      '东南亚',
      '大洋洲',
      '中东',
      '非洲',
      '欧洲',
      '北美',
      '南美',
      '自定义',
    ];
    return order.filter((reg) => directory.entries.some((e) => e.region === reg));
  }, [directory.entries]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const e of directory.entries) {
      for (const tp of e.preferredTypes) set.add(tp);
    }
    const order = ['A35K', 'A359', 'B77W', 'B773', 'A333', 'A21N', 'B748F', 'B744F'];
    return Array.from(set).sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });
  }, [directory.entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return directory.entries.filter((e) => {
      if (categoryFilter !== 'ALL' && e.category !== categoryFilter) return false;
      if (regionFilter !== 'ALL' && e.region !== regionFilter) return false;
      if (
        aircraftTypeFilter !== 'ALL' &&
        !e.preferredTypes.includes(aircraftTypeFilter)
      ) {
        return false;
      }
      if (!q) return true;
      const localizedDest = formatLocalizedAirportCity(
        e.destIcao,
        e.destCity,
        isZh,
        customAirports
      );
      const localizedVia = e.viaIcao
        ? formatLocalizedAirportCity(e.viaIcao, e.viaCity, isZh, customAirports)
        : '';
      return (
        e.destIcao.toUpperCase().includes(q) ||
        e.destIata.toUpperCase().includes(q) ||
        e.destCity.toUpperCase().includes(q) ||
        localizedDest.toUpperCase().includes(q) ||
        (e.viaIcao && e.viaIcao.toUpperCase().includes(q)) ||
        (e.viaCity && e.viaCity.toUpperCase().includes(q)) ||
        (localizedVia && localizedVia.toUpperCase().includes(q)) ||
        e.outboundFlightNo.toUpperCase().includes(q) ||
        e.inboundFlightNo.toUpperCase().includes(q) ||
        e.preferredTypes.some((tp) => tp.toUpperCase().includes(q))
      );
    });
  }, [directory.entries, categoryFilter, regionFilter, aircraftTypeFilter, searchQuery]);

  const visibleEntries = useMemo(
    () => filteredEntries.slice(0, visibleCount),
    [filteredEntries, visibleCount]
  );

  const handleManualCollect = (entry: CompanyNetworkEntry) => {
    if (entry.inRouteBook) return;
    const destMeta = resolveAirportMeta(entry.destIcao, customAirports);
    const savedRoute: RoutePair = {
      ...entry.routePairPreview,
      id: `${profile.airlineIcao.toLowerCase()}-net-${entry.destIcao.toLowerCase()}-${Date.now()}`,
      source: 'USER',
      isFavorite: true,
    };
    onCollectRoute(savedRoute, {
      icao: entry.destIcao,
      iata: entry.destIata,
      city: entry.destCity,
      country: destMeta.country,
      name: destMeta.name,
      lat: destMeta.lat,
      lon: destMeta.lon,
      timezone: destMeta.timezone,
    });
  };

  const formatFreqLabel = (entry: CompanyNetworkEntry) => {
    if (entry.weeklyFrequency >= 7 && entry.weeklyFrequency % 7 === 0) {
      const perDay = Math.round(entry.weeklyFrequency / 7);
      return isZh ? `每日 ${perDay} 班` : `${perDay}x Daily`;
    }
    return isZh ? `每周 ${entry.weeklyFrequency} 班` : `${entry.weeklyFrequency}x / Wk`;
  };

  const getSourceBadge = (entry: CompanyNetworkEntry) => {
    switch (entry.sourceKind) {
      case 'CORE':
        return {
          label: t.routes.companySrcCore,
          cls: 'bg-[#006564]/35 text-emerald-200 border-[#008987]/60',
        };
      case 'PERSONAL':
        return {
          label: t.routes.companySrcPersonal,
          cls: 'bg-sky-500/18 text-sky-200 border-sky-400/45',
        };
      case 'BACKGROUND':
        return {
          label: t.routes.companySrcBackground,
          cls: 'bg-slate-800 text-slate-300 border-slate-700',
        };
      case 'CARGO':
        return {
          label: t.routes.companySrcCargo,
          cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        };
      case 'MULTI_LEG':
        return {
          label: t.routes.companySrcMultiLeg,
          cls: 'bg-violet-500/20 text-violet-200 border-violet-400/45',
        };
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Read-Only Network Summary Banner */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-mono font-bold text-[#38BDF8] whitespace-nowrap">
            <Radio className="w-3.5 h-3.5" />
            <span>
              {isZh
                ? `${formatLocalizedAirportCity(directory.hubIcao, directory.hubCity, true, customAirports)} (${directory.hubIcao}) 出发`
                : `${directory.hubIcao} Hub`}
            </span>
          </span>
          <span className="text-slate-300 font-mono text-[11px] sm:text-xs">
            {isZh
              ? `${directory.paxDestinationCount} 个客运航点 · ${directory.cargoDestinationCount} 个货运航点 · ${directory.multiLegChainCount} 条联程 · 日均约 ${directory.avgDailyFlights} 班`
              : `${directory.paxDestinationCount} PAX · ${directory.cargoDestinationCount} Cargo · ${directory.multiLegChainCount} Chains · ~${directory.avgDailyFlights} flts/day`}
          </span>
        </div>
        <span className="text-[11px] text-slate-400 font-mono whitespace-nowrap self-start sm:self-auto">
          {t.routes.companyReadOnlyHint}
        </span>
      </div>

      {/* Filters Toolbar (Category + Region + Aircraft Type + Search, Zero Select Icon Overlap) */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 p-3.5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          {/* Category Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL' as const, label: t.routes.companyCatAll },
                { id: 'PAX' as const, label: t.routes.companyCatPax },
                { id: 'CARGO' as const, label: t.routes.companyCatCargo },
                { id: 'MULTI_LEG' as const, label: t.routes.companyCatMultiLeg },
              ] as const
            ).map((c) => {
              const active = categoryFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(c.id);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 whitespace-nowrap border ${
                    active
                      ? 'bg-[#006564] text-white border-[#38BDF8]/40 shadow'
                      : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border-slate-800'
                  }`}
                >
                  <span>{c.label}</span>
                  <span
                    className={`font-mono text-[10px] px-1 rounded ${
                      active ? 'bg-black/30 text-[#38BDF8]' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {categoryCounts[c.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Aircraft Type Select + Search Input */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <select
              value={aircraftTypeFilter}
              onChange={(e) => {
                setAircraftTypeFilter(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label={t.routes.companyTypeAll}
              className="h-9 rounded-xl bg-[#0B0F19] border border-slate-700/80 px-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-[#38BDF8]"
            >
              <option value="ALL">{t.routes.companyTypeAll}</option>
              {availableTypes.map((tp) => (
                <option key={tp} value={tp}>
                  {tp}
                </option>
              ))}
            </select>

            <div className="relative min-w-[210px] flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
                placeholder={t.routes.companySearchPlaceholder}
                className="w-full h-9 pl-9 pr-8 rounded-xl bg-[#0B0F19] border border-slate-700/80 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Region Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => {
              setRegionFilter('ALL');
              setVisibleCount(PAGE_SIZE);
            }}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition whitespace-nowrap border ${
              regionFilter === 'ALL'
                ? 'bg-[#38BDF8]/18 text-[#38BDF8] border-[#38BDF8]/40'
                : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border-slate-800'
            }`}
          >
            {t.routes.allRegions}
          </button>
          {availableRegions.map((reg) => {
            const active = regionFilter === reg;
            return (
              <button
                key={reg}
                type="button"
                onClick={() => {
                  setRegionFilter(reg);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition whitespace-nowrap border ${
                  active
                    ? 'bg-[#38BDF8]/18 text-[#38BDF8] border-[#38BDF8]/40'
                    : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border-slate-800'
                }`}
              >
                {reg}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cards Grid */}
      {filteredEntries.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-8 text-center text-xs text-slate-400">
          {t.routes.noMatch}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {visibleEntries.map((entry) => {
              const srcBadge = getSourceBadge(entry);
              const corridorLabel = isZh ? entry.corridorLabelZh : entry.corridorLabelEn;
              return (
                <div
                  key={entry.id}
                  className="rounded-2xl bg-[#111827] border border-slate-800 hover:border-[#38BDF8]/45 transition p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    {/* Line 1: Route Pair + Flight Numbers (Zero Overlap) */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-mono text-sm sm:text-base font-bold text-white min-w-0 truncate">
                        <span>{entry.hubIcao}</span>
                        {entry.isMultiLeg && entry.viaIcao ? (
                          <>
                            <span className="text-slate-500">→</span>
                            <span className="text-violet-300">{entry.viaIcao}</span>
                            <span className="text-slate-500">→</span>
                          </>
                        ) : (
                          <span className="text-slate-500">↔</span>
                        )}
                        <span className="text-[#38BDF8]">{entry.destIcao}</span>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#38BDF8] whitespace-nowrap shrink-0">
                        {entry.outboundFlightNo}/
                        {entry.inboundFlightNo.replace(/^[A-Z]+/, '')}
                      </span>
                    </div>

                    {/* Line 2: City + Distance/Time + Badges (flex-wrap safe at 390px) */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-medium text-slate-100 whitespace-nowrap">
                        {entry.isMultiLeg && entry.viaIcao
                          ? `${isZh ? '经' : 'Via'} ${formatLocalizedAirportCity(
                              entry.viaIcao,
                              entry.viaCity,
                              isZh,
                              customAirports
                            )} · ${formatLocalizedAirportCity(
                              entry.destIcao,
                              entry.destCity,
                              isZh,
                              customAirports
                            )}`
                          : `${formatLocalizedAirportCity(
                              entry.destIcao,
                              entry.destCity,
                              isZh,
                              customAirports
                            )} (${entry.destIata})`}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded border whitespace-nowrap ${srcBadge.cls}`}
                      >
                        {srcBadge.label}
                      </span>
                      {entry.inRouteBook && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border bg-emerald-500/15 text-emerald-300 border-emerald-500/35 whitespace-nowrap">
                          {t.routes.companyInBookBadge}
                        </span>
                      )}
                      {corridorLabel && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border bg-sky-500/15 text-sky-300 border-sky-500/35 whitespace-nowrap">
                          {corridorLabel}
                        </span>
                      )}
                    </div>

                    {/* Line 3: Distance, ETE, Frequency & Preferred Fleet */}
                    <div className="rounded-xl bg-[#0B0F19] border border-slate-800/90 px-3 py-2 space-y-1.5 text-[11px] font-mono">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-slate-300">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Navigation className="w-3 h-3 text-[#38BDF8] shrink-0" />
                          <span>~{entry.distanceNm.toLocaleString()} NM</span>
                        </span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                          <span>{entry.estFlightTimeDisplay}</span>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1 border-t border-slate-800/70">
                        <span className="text-emerald-300 whitespace-nowrap">
                          {formatFreqLabel(entry)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-300 whitespace-nowrap">
                          {entry.isCargo ? (
                            <Package className="w-3 h-3 text-amber-400 shrink-0" />
                          ) : entry.isMultiLeg ? (
                            <Layers className="w-3 h-3 text-violet-300 shrink-0" />
                          ) : (
                            <Plane className="w-3 h-3 text-slate-400 shrink-0" />
                          )}
                          <span>{entry.preferredTypes.slice(0, 3).join('/')}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Action Row: Details | ★ Collect | Bid */}
                  <div className="pt-2 border-t border-slate-800/80 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenRouteDetail(entry.routePairPreview)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0B0F19] hover:bg-slate-800 border border-slate-700/80 text-xs font-medium text-slate-200 transition whitespace-nowrap"
                    >
                      <MapIcon className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                      <span>{t.routes.companyDetailBtn}</span>
                    </button>

                    <button
                      type="button"
                      disabled={entry.inRouteBook}
                      onClick={() => handleManualCollect(entry)}
                      className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition whitespace-nowrap ${
                        entry.inRouteBook
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 cursor-default'
                          : 'bg-[#0B0F19] hover:bg-amber-500/15 border-slate-700/80 hover:border-amber-400/50 text-amber-200'
                      }`}
                    >
                      {entry.inRouteBook ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Star className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {entry.inRouteBook
                          ? t.routes.companyCollectedBtn
                          : t.routes.companyCollectBtn}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onGoBidRoute(entry)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#006564] hover:bg-[#008987] border border-[#38BDF8]/35 text-xs font-semibold text-white transition whitespace-nowrap"
                    >
                      <Radio className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.routes.companyBidBtn}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {visibleCount < filteredEntries.length && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="px-4 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-mono text-slate-200 transition"
              >
                {isZh
                  ? `加载更多 (${visibleEntries.length} / ${filteredEntries.length})`
                  : `Load More (${visibleEntries.length} / ${filteredEntries.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
