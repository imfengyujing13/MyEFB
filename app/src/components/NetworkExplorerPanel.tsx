import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Compass,
  Dices,
  Globe2,
  Map as MapIcon,
  MapPin,
  Search,
  Send,
  Star,
  X,
} from 'lucide-react';
import { getGlobalAirportsCount, searchGlobalAirports } from '../data/airportDb';
import { useI18n } from '../i18n/I18nContext';
import {
  AirportMeta,
  DispatchTask,
  FlightLogEntry,
  PilotProfile,
  RoutePair,
  TripType,
} from '../types/efb';
import {
  DestinationTierFilter,
  DurationBucket,
  getDestinationTierMeta,
  getPilotLocationState,
  getTierEconomicMeta,
  OCC_DESTINATION_TIERS,
  OCC_DURATION_BUCKETS,
  OCC_REGIONS,
  OccRegion,
  TimeMetric,
} from '../utils/occScheduler';
import {
  ExplorerSortMode,
  queryGlobalNetworkExplorer,
} from '../utils/routeBookUtils';
import {
  formatDurationMinutes,
  getActiveClockDate,
  resolveAirportMeta,
} from '../utils/timeUtils';

interface NetworkExplorerPanelProps {
  profile: PilotProfile;
  routes: RoutePair[];
  dispatches: DispatchTask[];
  logs: FlightLogEntry[];
  customAirports: Record<string, AirportMeta>;
  onCollectRoute: (route: RoutePair, airportMeta: AirportMeta) => void;
  onOpenRouteDetail: (route: RoutePair) => void;
  onDispatchRoute: (route: RoutePair, tripType: TripType) => void;
}

const REGION_EN: Record<OccRegion, string> = {
  中国大陆: 'CN Mainland',
  日韩港台: 'JP/KR/TW',
  东南亚: 'SE Asia',
  大洋洲: 'Oceania',
  欧洲: 'Europe',
  北美: 'N. America',
  '拉美/南美': 'Latin America',
  '中东/非洲': 'ME / Africa',
};

const RANDOM_GLOBAL_HUBS = [
  'VHHH',
  'RJTT',
  'EGLL',
  'EDDF',
  'KJFK',
  'KLAX',
  'OMDB',
  'WSSS',
  'YSSY',
  'LFPG',
  'CYVR',
  'LEMD',
  'OTHH',
  'RKSI',
  'ZBAA',
  'ZSPD',
  'PHNL',
  'NZAA',
];

const BATCH_SIZE = 24;

export const NetworkExplorerPanel: React.FC<NetworkExplorerPanelProps> = ({
  profile,
  routes,
  dispatches,
  logs,
  customAirports,
  onCollectRoute,
  onOpenRouteDetail,
  onDispatchRoute,
}) => {
  const { locale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const totalDbCount = useMemo(() => getGlobalAirportsCount(), []);

  const pilotLoc = useMemo(
    () => getPilotLocationState(dispatches, logs, profile.homeBase || 'VHHH'),
    [dispatches, logs, profile.homeBase]
  );

  const [originIcao, setOriginIcao] = useState<string>(
    profile.pilotMode === 'FREELANCE'
      ? pilotLoc.currentOrProjectedIcao || profile.homeBase || 'VHHH'
      : profile.homeBase || 'VHHH'
  );
  const [originPickerOpen, setOriginPickerOpen] = useState<boolean>(false);
  const [originSearch, setOriginSearch] = useState<string>('');

  const [durationBucket, setDurationBucket] = useState<DurationBucket>('ALL');
  const [timeMetric, setTimeMetric] = useState<TimeMetric>('FLIGHT');
  const [occRegion, setOccRegion] = useState<'ALL' | OccRegion>('ALL');
  const [destinationTier, setDestinationTier] = useState<DestinationTierFilter>('ALL');
  const [onlyUnsaved, setOnlyUnsaved] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<ExplorerSortMode>('TIER_PRIORITY');
  const [limit, setLimit] = useState<number>(BATCH_SIZE);

  const originMeta = resolveAirportMeta(originIcao, customAirports);
  const originMatches = useMemo(
    () => (originPickerOpen ? searchGlobalAirports(originSearch, customAirports, 10) : []),
    [originPickerOpen, originSearch, customAirports]
  );

  const simNowDate = getActiveClockDate(profile);

  const { totalMatches, items } = useMemo(
    () =>
      queryGlobalNetworkExplorer(
        {
          originIcao,
          durationBucket,
          timeMetric,
          occRegion,
          destinationTier,
          onlyUnsaved,
          searchQuery,
          sortBy,
          limit,
        },
        routes,
        profile,
        simNowDate,
        customAirports
      ),
    [
      originIcao,
      durationBucket,
      timeMetric,
      occRegion,
      destinationTier,
      onlyUnsaved,
      searchQuery,
      sortBy,
      limit,
      routes,
      profile,
      simNowDate,
      customAirports,
    ]
  );

  const handleRandomHub = () => {
    const others = RANDOM_GLOBAL_HUBS.filter((h) => h !== originIcao);
    const next = others[Math.floor(Math.random() * others.length)] || 'EGLL';
    setOriginIcao(next);
    setLimit(BATCH_SIZE);
  };

  return (
    <div className="space-y-4">
      {/* Top Origin Selector + Quick Jump Bar */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400">{t.explorer.originLabel}:</span>
            <button
              type="button"
              onClick={() => setOriginPickerOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0B0F19] hover:bg-slate-800 border border-[#38BDF8]/45 text-xs font-mono text-white transition"
            >
              <MapPin className="w-3.5 h-3.5 text-[#38BDF8]" />
              <strong className="text-[#38BDF8]">{originMeta.icao}</strong>
              <span className="font-sans text-slate-300">{originMeta.city}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOriginIcao(pilotLoc.currentOrProjectedIcao || profile.homeBase || 'VHHH');
                setOriginPickerOpen(false);
                setLimit(BATCH_SIZE);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300 transition whitespace-nowrap"
            >
              <Compass className="w-3 h-3 text-emerald-400" />
              <span>
                {t.explorer.useCurrentLocBtn} ({pilotLoc.currentOrProjectedIcao})
              </span>
            </button>

            <button
              type="button"
              onClick={handleRandomHub}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-[11px] text-slate-300 transition whitespace-nowrap"
            >
              <Dices className="w-3 h-3 text-[#38BDF8]" />
              <span>{t.explorer.randomHubBtn}</span>
            </button>

            {originPickerOpen && (
              <div className="absolute left-0 top-11 z-40 w-72 sm:w-80 rounded-xl bg-[#0B0F19] border border-slate-700 shadow-2xl p-2.5 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    value={originSearch}
                    onChange={(e) => setOriginSearch(e.target.value)}
                    placeholder={t.header.searchAirportPlaceholder}
                    className="w-full h-8 pl-8 pr-7 rounded-lg bg-[#111827] border border-slate-700 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
                  />
                  <button
                    type="button"
                    onClick={() => setOriginPickerOpen(false)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {originMatches.map((ap) => (
                    <button
                      key={ap.icao}
                      type="button"
                      onClick={() => {
                        setOriginIcao(ap.icao);
                        setOriginPickerOpen(false);
                        setOriginSearch('');
                        setLimit(BATCH_SIZE);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-800 flex items-center justify-between text-left text-xs transition"
                    >
                      <span className="font-mono font-bold text-[#38BDF8]">
                        {ap.icao} <span className="text-slate-500 font-normal">({ap.iata})</span>
                      </span>
                      <span className="text-slate-300 truncate ml-2">{ap.city}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
            {t.explorer.matchedCountPrefix}{' '}
            <strong className="text-white">{totalMatches.toLocaleString()}</strong> /{' '}
            {totalDbCount.toLocaleString()} {t.explorer.matchedCountSuffix}
          </div>
        </div>

        {/* Duration Buckets + Flight/Block */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1">
            {OCC_DURATION_BUCKETS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setDurationBucket(b.id);
                  setLimit(BATCH_SIZE);
                }}
                className={`px-2 py-1 rounded-lg text-[11px] font-mono transition whitespace-nowrap ${
                  durationBucket === b.id
                    ? 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/50 font-semibold'
                    : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {isZh ? b.labelZh : b.labelEn}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg bg-[#0B0F19] border border-slate-800 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setTimeMetric('FLIGHT')}
              className={`px-2 py-0.5 rounded-md transition ${
                timeMetric === 'FLIGHT' ? 'bg-slate-700 text-white font-medium' : 'text-slate-400'
              }`}
            >
              {t.occ.metricFlight}
            </button>
            <button
              type="button"
              onClick={() => setTimeMetric('BLOCK')}
              className={`px-2 py-0.5 rounded-md transition ${
                timeMetric === 'BLOCK' ? 'bg-slate-700 text-white font-medium' : 'text-slate-400'
              }`}
            >
              {t.occ.metricBlock}
            </button>
          </div>
        </div>

        {/* Regions + Destination Tiers */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setOccRegion('ALL');
              setLimit(BATCH_SIZE);
            }}
            className={`px-2 py-1 rounded-lg text-[11px] transition whitespace-nowrap ${
              occRegion === 'ALL'
                ? 'bg-[#006564] text-white border border-[#38BDF8]/35'
                : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            {t.occ.allRegions}
          </button>
          {OCC_REGIONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setOccRegion(r);
                setLimit(BATCH_SIZE);
              }}
              className={`px-2 py-1 rounded-lg text-[11px] transition whitespace-nowrap ${
                occRegion === r
                  ? 'bg-[#006564]/75 text-emerald-200 border border-emerald-400/50'
                  : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {isZh ? r : REGION_EN[r]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {OCC_DESTINATION_TIERS.map((tierOpt) => (
              <button
                key={tierOpt.id}
                type="button"
                onClick={() => {
                  setDestinationTier(tierOpt.id);
                  setLimit(BATCH_SIZE);
                }}
                className={`px-2 py-1 rounded-lg text-[11px] transition whitespace-nowrap ${
                  destinationTier === tierOpt.id
                    ? tierOpt.id === 'HIDDEN_GEM'
                      ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/50'
                      : 'bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/50'
                    : 'bg-[#0B0F19] text-slate-400 hover:text-slate-200 border border-slate-800'
                }`}
              >
                {isZh ? tierOpt.labelZh : tierOpt.labelEn}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={onlyUnsaved}
                onChange={(e) => {
                  setOnlyUnsaved(e.target.checked);
                  setLimit(BATCH_SIZE);
                }}
                className="rounded border-slate-600 bg-[#0B0F19] text-[#006564] focus:ring-0"
              />
              <span>{t.explorer.onlyUnsavedLabel}</span>
            </label>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ExplorerSortMode)}
              className="h-8 rounded-lg bg-[#0B0F19] border border-slate-700 px-2.5 text-xs text-slate-200 font-sans"
            >
              <option value="TIER_PRIORITY">{t.explorer.sortTier}</option>
              <option value="DISTANCE_ASC">{t.explorer.sortDistAsc}</option>
              <option value="DISTANCE_DESC">{t.explorer.sortDistDesc}</option>
            </select>

            <div className="relative w-44 sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setLimit(BATCH_SIZE);
                }}
                placeholder={t.explorer.searchPlaceholder}
                className="w-full h-8 pl-8 pr-6 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-mono text-white placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Results Grid (24 per batch) */}
      {items.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] border border-dashed border-slate-800 p-10 text-center text-xs text-slate-400">
          {t.explorer.emptyResult}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {items.map((item) => {
              const tierMeta = getDestinationTierMeta(item.destinationTier);
              const flightTierMeta = getTierEconomicMeta(item.flightTier);
              const shownDuration =
                timeMetric === 'BLOCK' ? item.blockMinutes : item.eteMinutes;

              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#111827] border border-slate-800 hover:border-[#38BDF8]/45 transition p-3.5 flex flex-col justify-between gap-2.5 shadow-md"
                >
                  <div className="space-y-2">
                    {/* Zero-Overlap 2-Line Header */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-mono text-sm sm:text-base font-bold text-white whitespace-nowrap">
                        <span>{item.originIcao}</span>
                        <span className="text-slate-500">↔</span>
                        <span className="text-[#38BDF8]">{item.destIcao}</span>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#38BDF8] whitespace-nowrap shrink-0">
                        {item.outboundFlightNo}
                        <span className="text-slate-400">
                          /{item.inboundFlightNo.replace(/^[A-Z]+/, '')}
                        </span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-medium text-slate-200 whitespace-nowrap">
                        {item.city}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        ~{item.distanceNm.toLocaleString()} NM ·{' '}
                        <strong className="text-slate-200">
                          {formatDurationMinutes(shownDuration)}
                        </strong>
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border whitespace-nowrap ${
                          item.destinationTier === 'HIDDEN_GEM'
                            ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {isZh ? tierMeta.labelZh : tierMeta.labelEn}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#0B0F19] text-slate-400 border border-slate-800 whitespace-nowrap">
                        {isZh ? flightTierMeta.shortZh : flightTierMeta.shortEn}
                      </span>
                    </div>

                    <div className="rounded-lg bg-[#0B0F19] border border-slate-800/80 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <Globe2 className="w-3 h-3 text-slate-500" />
                        <span>{item.destIcao}</span>
                      </span>
                      <span className="text-slate-200 whitespace-nowrap">
                        <Clock className="w-3 h-3 inline mr-1 text-[#38BDF8]" />
                        {item.destLocalTime24} ({item.destOffsetLabel})
                      </span>
                    </div>
                  </div>

                  {/* 3 Clean Actions: Collect / Details (2D Map) / Dispatch */}
                  <div className="pt-2 border-t border-slate-800/80 grid grid-cols-3 gap-1.5">
                    {item.isSaved ? (
                      <span className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/35 text-[11px] font-medium text-emerald-300 whitespace-nowrap">
                        <Check className="w-3 h-3" />
                        <span>{t.explorer.savedBadge}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const destMeta = resolveAirportMeta(item.destIcao, customAirports);
                          onCollectRoute(
                            {
                              ...item.asRoutePair,
                              id: `explore-${item.originIcao.toLowerCase()}-${item.destIcao.toLowerCase()}-${Date.now()}`,
                              source: 'EXPLORE',
                              isFavorite: true,
                              isCustom: true,
                            },
                            destMeta
                          );
                        }}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-amber-500/15 border border-slate-700 hover:border-amber-400/50 text-[11px] font-medium text-amber-300 transition whitespace-nowrap"
                      >
                        <Star className="w-3 h-3" />
                        <span>{t.explorer.saveBtn}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenRouteDetail(item.asRoutePair)}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-[11px] font-medium text-slate-200 transition whitespace-nowrap"
                    >
                      <MapIcon className="w-3 h-3 text-[#38BDF8]" />
                      <span>{t.explorer.detailsBtn}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDispatchRoute(item.asRoutePair, 'ROUND_TRIP')}
                      className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#006564]/50 hover:bg-[#006564] border border-[#006564] text-[11px] font-semibold text-white transition whitespace-nowrap"
                    >
                      <Send className="w-3 h-3" />
                      <span>{t.explorer.dispatchBtn}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {items.length < totalMatches && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setLimit((prev) => prev + BATCH_SIZE)}
                className="px-5 py-2 rounded-xl bg-[#111827] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-[#38BDF8] transition"
              >
                {t.explorer.loadMoreBtn} ({items.length} / {totalMatches.toLocaleString()})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
