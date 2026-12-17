import React, { useEffect, useMemo, useRef, useState } from 'react';
import { geoNaturalEarth1, geoPath, GeoPermissibleObjects } from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Globe2,
  Layers,
  Lock,
  MapPin,
  Minus,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  RotateCcw,
  Unlock,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  AirportMeta,
  DispatchTask,
  FlightLogEntry,
  PilotProfile,
  RoutePair,
} from '../types/efb';
import {
  calculateGreatCircleNm,
  formatDurationMinutes,
  getAirportLocalParts,
  resolveAirportMeta,
} from '../utils/timeUtils';

interface GlobalRouteMapProps {
  profile: PilotProfile;
  logs: FlightLogEntry[];
  dispatches: DispatchTask[];
  routes: RoutePair[];
  customAirports: Record<string, AirportMeta>;
  onSelectRouteForLogbook: (icaoA: string, icaoB: string) => void;
  onSelectBlueprintRoute: (destIcao: string) => void;
  onSelectAirportDepartures: (icao: string) => void;
  onSelectAirportArrivals: (icao: string) => void;
  onSelectAirportInRoutes: (icao: string) => void;
}

interface RouteSegmentDatum {
  key: string;
  icaoA: string;
  icaoB: string;
  kind: 'flown' | 'active' | 'blueprint';
  flownCount: number;
  distanceNm: number | null;
  label: string;
}

interface AirportNodeDatum {
  icao: string;
  meta: AirportMeta;
  coords: [number, number]; // [x, y] in SVG space
  departures: number;
  arrivals: number;
  isHomeBase: boolean;
  isTurnaround: boolean;
  isFlown: boolean;
}

const SVG_WIDTH = 1000;
const SVG_HEIGHT = 480;
const MAP_COLLAPSED_STORAGE_KEY = 'myefb_map_collapsed_v2';

function getInitialMapCollapsed(): boolean {
  try {
    const saved = window.localStorage.getItem(MAP_COLLAPSED_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return window.innerWidth < 768;
  } catch {
    return false;
  }
}

export const GlobalRouteMap: React.FC<GlobalRouteMapProps> = ({
  profile,
  logs,
  dispatches,
  routes,
  customAirports,
  onSelectRouteForLogbook,
  onSelectBlueprintRoute,
  onSelectAirportDepartures,
  onSelectAirportArrivals,
  onSelectAirportInRoutes,
}) => {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState<boolean>(() => getInitialMapCollapsed());
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(MAP_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };
  // Default blueprint overlay ON when user has no logs yet so the map looks rich immediately
  const [showBlueprint, setShowBlueprint] = useState<boolean>(() => logs.length === 0);
  // Default false: page scroll takes priority; user can unlock map zoom or hold Ctrl/Cmd
  const [mapInteractive, setMapInteractive] = useState<boolean>(false);
  const [selectedAirportIcao, setSelectedAirportIcao] = useState<string | null>(null);
  const [hoveredRoute, setHoveredRoute] = useState<{
    datum: RouteSegmentDatum;
    x: number;
    y: number;
  } | null>(null);

  // Pan & Zoom state
  const [transform, setTransform] = useState<{ k: number; x: number; y: number }>({
    k: 1,
    x: 0,
    y: 0,
  });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: 0 });
  const svgRef = useRef<SVGSVGElement>(null);

  // Build world land GeoJSON + projection once
  const { landPaths, projection, pathGen } = useMemo(() => {
    const topo = worldAtlas as unknown as Parameters<typeof feature>[0] & {
      objects: { countries: Parameters<typeof feature>[1] };
    };
    const countries = feature(topo, topo.objects.countries);
    const proj = geoNaturalEarth1().fitExtent(
      [
        [14, 14],
        [SVG_WIDTH - 14, SVG_HEIGHT - 14],
      ],
      countries as unknown as GeoPermissibleObjects
    );
    const gen = geoPath(proj);
    const feats =
      countries.type === 'FeatureCollection' ? countries.features : [countries];
    const paths = feats.map((f, idx) => ({
      id: (f.id ?? idx) as string | number,
      d: gen(f as unknown as GeoPermissibleObjects) || '',
    }));
    return { landPaths: paths, projection: proj, pathGen: gen };
  }, []);

  // Aggregate statistics & route segments
  const {
    segments,
    airportNodes,
    litAirportsCount,
    flownRoutesCount,
    totalDistanceNm,
    totalMinutes,
  } = useMemo(() => {
    const pairKey = (a: string, b: string) => (a < b ? `${a}-${b}` : `${b}-${a}`);

    const flownMap = new Map<string, RouteSegmentDatum>();
    const depCounts: Record<string, number> = {};
    const arrCounts: Record<string, number> = {};
    const litSet = new Set<string>();
    let totalDist = 0;
    let totalMins = 0;

    for (const log of logs) {
      depCounts[log.depIcao] = (depCounts[log.depIcao] || 0) + 1;
      arrCounts[log.arrIcao] = (arrCounts[log.arrIcao] || 0) + 1;
      litSet.add(log.depIcao);
      litSet.add(log.arrIcao);
      totalMins += log.durationMinutes;

      const dist = calculateGreatCircleNm(log.depIcao, log.arrIcao, customAirports);
      if (dist) totalDist += dist;

      const key = pairKey(log.depIcao, log.arrIcao);
      const existing = flownMap.get(key);
      if (existing) {
        existing.flownCount += 1;
      } else {
        flownMap.set(key, {
          key: `flown-${key}`,
          icaoA: log.depIcao,
          icaoB: log.arrIcao,
          kind: 'flown',
          flownCount: 1,
          distanceNm: dist,
          label: `${log.depIcao} ↔ ${log.arrIcao}`,
        });
      }
    }

    // Active / Turnaround dispatches
    const activeList: RouteSegmentDatum[] = [];
    const turnaroundAirports = new Set<string>();
    for (const dsp of dispatches) {
      if (dsp.status === 'COMPLETED') continue;
      if (dsp.status === 'TURNAROUND' && dsp.currentParkedIcao) {
        turnaroundAirports.add(dsp.currentParkedIcao);
      }
      const leg =
        dsp.status === 'INBOUND' || dsp.status === 'TURNAROUND'
          ? dsp.inbound || dsp.outbound
          : dsp.outbound || dsp.inbound;
      if (!leg) continue;
      litSet.add(leg.depIcao);
      litSet.add(leg.arrIcao);
      activeList.push({
        key: `active-${dsp.id}`,
        icaoA: leg.depIcao,
        icaoB: leg.arrIcao,
        kind: 'active',
        flownCount: 0,
        distanceNm: calculateGreatCircleNm(leg.depIcao, leg.arrIcao, customAirports),
        label: `${leg.flightNo} · ${leg.depIcao} → ${leg.arrIcao}`,
      });
    }

    // Blueprint routes (if enabled)
    const blueprintList: RouteSegmentDatum[] = [];
    if (showBlueprint) {
      for (const r of routes) {
        const key = pairKey(r.hubIcao, r.destIcao);
        if (flownMap.has(key)) continue;
        blueprintList.push({
          key: `bp-${r.id}`,
          icaoA: r.hubIcao,
          icaoB: r.destIcao,
          kind: 'blueprint',
          flownCount: 0,
          distanceNm: r.distanceNm,
          label: `${r.outboundFlightNo}/${r.inboundFlightNo} · ${r.hubIcao} ↔ ${r.destIcao}`,
        });
      }
    }

    const allSegments = [
      ...blueprintList,
      ...Array.from(flownMap.values()),
      ...activeList,
    ];

    // Collect airport nodes to plot
    const visibleIcaos = new Set<string>([profile.homeBase]);
    for (const seg of allSegments) {
      visibleIcaos.add(seg.icaoA);
      visibleIcaos.add(seg.icaoB);
    }

    const nodes: AirportNodeDatum[] = [];
    for (const icao of visibleIcaos) {
      const meta = resolveAirportMeta(icao, customAirports);
      if (
        meta.lat === undefined ||
        meta.lon === undefined ||
        (meta.lat === 0 && meta.lon === 0)
      ) {
        continue;
      }
      const projected = projection([meta.lon, meta.lat]);
      if (!projected) continue;
      nodes.push({
        icao,
        meta,
        coords: projected,
        departures: depCounts[icao] || 0,
        arrivals: arrCounts[icao] || 0,
        isHomeBase: icao === profile.homeBase,
        isTurnaround: turnaroundAirports.has(icao),
        isFlown: litSet.has(icao),
      });
    }

    return {
      segments: allSegments,
      airportNodes: nodes,
      litAirportsCount: litSet.size,
      flownRoutesCount: flownMap.size,
      totalDistanceNm: totalDist,
      totalMinutes: totalMins,
    };
  }, [logs, dispatches, routes, showBlueprint, profile.homeBase, customAirports, projection]);

  const buildArcPath = (icaoA: string, icaoB: string): string => {
    const a = resolveAirportMeta(icaoA, customAirports);
    const b = resolveAirportMeta(icaoB, customAirports);
    if (
      a.lat === undefined ||
      a.lon === undefined ||
      b.lat === undefined ||
      b.lon === undefined
    ) {
      return '';
    }
    const geoFeature: GeoJSON.Feature<GeoJSON.LineString> = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [a.lon, a.lat],
          [b.lon, b.lat],
        ],
      },
    };
    return pathGen(geoFeature) || '';
  };

  // Zoom & Pan Handlers
  const clampTransform = (k: number, x: number, y: number) => {
    const clampedK = Math.min(8, Math.max(1, k));
    const maxOffsetX = (SVG_WIDTH * (clampedK - 1)) / 2 + 120;
    const maxOffsetY = (SVG_HEIGHT * (clampedK - 1)) / 2 + 80;
    return {
      k: clampedK,
      x: Math.min(maxOffsetX, Math.max(-maxOffsetX, x)),
      y: Math.min(maxOffsetY, Math.max(-maxOffsetY, y)),
    };
  };

  // Native non-passive wheel listener to completely prevent page scroll when zooming map
  useEffect(() => {
    const el = svgRef.current;
    if (!el || collapsed) return;

    const onNativeWheel = (e: WheelEvent) => {
      const allowZoom = mapInteractive || e.ctrlKey || e.metaKey;
      if (!allowZoom) return; // Let page scroll naturally

      e.preventDefault();
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * SVG_WIDTH;
      const my = ((e.clientY - rect.top) / rect.height) * SVG_HEIGHT;
      const factor = e.deltaY < 0 ? 1.18 : 0.85;

      setTransform((prev) => {
        const nextK = Math.min(8, Math.max(1, prev.k * factor));
        const ratio = nextK / prev.k;
        const nextX = mx - (mx - prev.x) * ratio;
        const nextY = my - (my - prev.y) * ratio;
        return clampTransform(nextK, nextX, nextY);
      });
    };

    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [mapInteractive, collapsed]);

  const handleZoomStep = (factor: number) => {
    setTransform((prev) => {
      const nextK = Math.min(8, Math.max(1, prev.k * factor));
      const ratio = nextK / prev.k;
      const cx = SVG_WIDTH / 2;
      const cy = SVG_HEIGHT / 2;
      const nextX = cx - (cx - prev.x) * ratio;
      const nextY = cy - (cy - prev.y) * ratio;
      return clampTransform(nextK, nextX, nextY);
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch' && !mapInteractive) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: transform.x,
      origY: transform.y,
      moved: 0,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const dx = ((e.clientX - dragRef.current.startX) / rect.width) * SVG_WIDTH;
    const dy = ((e.clientY - dragRef.current.startY) / rect.height) * SVG_HEIGHT;
    dragRef.current.moved = Math.hypot(
      e.clientX - dragRef.current.startX,
      e.clientY - dragRef.current.startY
    );
    setTransform((prev) =>
      clampTransform(prev.k, dragRef.current.origX + dx, dragRef.current.origY + dy)
    );
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const selectedAirportNode = selectedAirportIcao
    ? airportNodes.find((n) => n.icao === selectedAirportIcao) || {
        icao: selectedAirportIcao,
        meta: resolveAirportMeta(selectedAirportIcao, customAirports),
        coords: [0, 0] as [number, number],
        departures: logs.filter((l) => l.depIcao === selectedAirportIcao).length,
        arrivals: logs.filter((l) => l.arrIcao === selectedAirportIcao).length,
        isHomeBase: selectedAirportIcao === profile.homeBase,
        isTurnaround: false,
        isFlown: false,
      }
    : null;

  const selectedLocalTime = selectedAirportNode
    ? getAirportLocalParts(new Date(), selectedAirportNode.icao, customAirports)
    : null;

  return (
    <section className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden shadow-xl">
      {/* Top Bar: Map Title, Compact Stats & Collapse Toggle */}
      <div className="px-5 py-3 bg-[#0B0F19]/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-[#38BDF8]" />
            <h2 className="text-sm font-bold text-white">{t.map.title}</h2>
          </div>

          {/* Inline Compact Stats */}
          <div className="hidden sm:flex items-center gap-3 text-xs font-mono text-slate-300 border-l border-slate-800 pl-3">
            <span>
              {t.map.litAirports}: <strong className="text-[#38BDF8]">{litAirportsCount}</strong>
            </span>
            <span className="text-slate-700">·</span>
            <span>
              {t.map.flownRoutes}: <strong className="text-emerald-400">{flownRoutesCount}</strong>
            </span>
            <span className="text-slate-700">·</span>
            <span>
              {t.map.totalDistance}:{' '}
              <strong className="text-white">{totalDistanceNm.toLocaleString()} NM</strong>
            </span>
            <span className="text-slate-700">·</span>
            <span>
              {t.map.totalHours}:{' '}
              <strong className="text-amber-300">{formatDurationMinutes(totalMinutes)}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!collapsed && (
            <>
              <button
                type="button"
                onClick={() => setMapInteractive((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition ${
                  mapInteractive
                    ? 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/50 font-semibold'
                    : 'bg-[#0B0F19] text-slate-300 border-slate-700 hover:text-white'
                }`}
              >
                {mapInteractive ? (
                  <Unlock className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>
                  {mapInteractive ? t.map.lockMapZoom : t.map.unlockMapZoom}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowBlueprint((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition ${
                  showBlueprint
                    ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40'
                    : 'bg-[#0B0F19] text-slate-400 border-slate-700 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.map.showBlueprint}</span>
                <span className="sm:hidden">{t.map.legendBlueprint}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleCollapsed}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 transition"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>{t.map.expand}</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>{t.map.collapse}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Interactive SVG Map */}
      {!collapsed && (
        <div className="relative bg-[#0C2340] select-none overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            style={{ touchAction: mapInteractive ? 'none' : 'pan-y' }}
            className="w-full h-[270px] sm:h-[360px] lg:h-[420px] cursor-grab active:cursor-grabbing block"
          >
            {/* Deep Ocean Background */}
            <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill="#0C2340" />

            <g
              transform={`translate(${transform.x}, ${transform.y}) scale(${transform.k})`}
            >
              {/* Landmasses (Clean Green + Subtle Coastline) */}
              <g>
                {landPaths.map((p) => (
                  <path
                    key={p.id}
                    d={p.d}
                    fill="#1E5631"
                    stroke="#348251"
                    strokeWidth={0.55 / transform.k}
                  />
                ))}
              </g>

              {/* Great-Circle Route Arcs */}
              <g>
                {segments.map((seg) => {
                  const d = buildArcPath(seg.icaoA, seg.icaoB);
                  if (!d) return null;

                  const stroke =
                    seg.kind === 'active'
                      ? '#F59E0B'
                      : seg.kind === 'flown'
                      ? '#38BDF8'
                      : '#7DD3FC';

                  const baseWidth =
                    seg.kind === 'flown'
                      ? Math.min(4.2, 1.8 + seg.flownCount * 0.55)
                      : seg.kind === 'active'
                      ? 2.4
                      : 1.1;

                  const strokeOpacity =
                    seg.kind === 'flown' ? 0.9 : seg.kind === 'active' ? 0.95 : 0.35;

                  return (
                    <g key={seg.key}>
                      {/* Invisible wider hit-target for effortless hovering & clicking */}
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={10 / transform.k}
                        className="cursor-pointer"
                        onMouseMove={(e) => {
                          if (!svgRef.current) return;
                          const rect = svgRef.current.getBoundingClientRect();
                          setHoveredRoute({
                            datum: seg,
                            x: e.clientX - rect.left,
                            y: e.clientY - rect.top,
                          });
                        }}
                        onMouseLeave={() => setHoveredRoute(null)}
                        onClick={() => {
                          if (dragRef.current.moved > 5) return;
                          if (seg.kind === 'flown') {
                            onSelectRouteForLogbook(seg.icaoA, seg.icaoB);
                          } else {
                            onSelectBlueprintRoute(
                              seg.icaoB === profile.homeBase ? seg.icaoA : seg.icaoB
                            );
                          }
                        }}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={baseWidth / Math.sqrt(transform.k)}
                        strokeOpacity={strokeOpacity}
                        strokeDasharray={
                          seg.kind === 'active'
                            ? `${5 / transform.k} ${3 / transform.k}`
                            : seg.kind === 'blueprint'
                            ? `${3 / transform.k} ${4 / transform.k}`
                            : undefined
                        }
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>

              {/* Airport Markers */}
              <g>
                {airportNodes.map((node) => {
                  const [cx, cy] = node.coords;
                  const isSelected = selectedAirportIcao === node.icao;
                  const r =
                    (node.isHomeBase ? 5.5 : node.isTurnaround || node.isFlown ? 4.2 : 2.8) /
                    Math.sqrt(transform.k);

                  const fill = node.isHomeBase
                    ? '#10B981'
                    : node.isTurnaround
                    ? '#F59E0B'
                    : node.isFlown
                    ? '#38BDF8'
                    : '#94A3B8';

                  return (
                    <g
                      key={node.icao}
                      transform={`translate(${cx}, ${cy})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragRef.current.moved > 5) return;
                        setSelectedAirportIcao(node.icao);
                      }}
                    >
                      {/* Larger invisible tap target */}
                      <circle r={10 / transform.k} fill="transparent" />

                      {(node.isHomeBase || node.isTurnaround || isSelected) && (
                        <circle
                          r={r * 1.9}
                          fill="none"
                          stroke={isSelected ? '#FFFFFF' : fill}
                          strokeWidth={1.2 / transform.k}
                          strokeOpacity={0.75}
                        />
                      )}

                      <circle
                        r={r}
                        fill={fill}
                        stroke="#0B0F19"
                        strokeWidth={1 / transform.k}
                      />

                      {(node.isHomeBase || node.isTurnaround || node.isFlown || transform.k >= 1.8) && (
                        <text
                          y={-r - 3 / transform.k}
                          textAnchor="middle"
                          fill={node.isHomeBase ? '#6EE7B7' : '#E2E8F0'}
                          fontSize={9 / Math.sqrt(transform.k)}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight="700"
                          stroke="#0B0F19"
                          strokeWidth={2.2 / transform.k}
                          paintOrder="stroke"
                          pointerEvents="none"
                        >
                          {node.icao}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </g>
          </svg>

          {/* Hover Tooltip */}
          {hoveredRoute && (
            <div
              className="pointer-events-none absolute z-20 px-3 py-1.5 rounded-lg bg-[#0B0F19]/95 border border-slate-700 shadow-xl text-xs font-mono text-white whitespace-nowrap"
              style={{
                left: Math.min(hoveredRoute.x + 12, 680),
                top: Math.max(hoveredRoute.y - 36, 8),
              }}
            >
              <span className="text-[#38BDF8] font-bold">{hoveredRoute.datum.label}</span>
              <span className="text-slate-400 mx-1.5">·</span>
              {hoveredRoute.datum.kind === 'flown' ? (
                <span className="text-emerald-300">
                  {hoveredRoute.datum.flownCount} {t.map.flownCountUnit}
                </span>
              ) : hoveredRoute.datum.kind === 'active' ? (
                <span className="text-amber-300">{t.map.activeLegLabel}</span>
              ) : (
                <span className="text-slate-300">{t.map.blueprintLabel}</span>
              )}
              {hoveredRoute.datum.distanceNm && (
                <span className="text-slate-400 ml-1.5">
                  · {hoveredRoute.datum.distanceNm.toLocaleString()} NM
                </span>
              )}
            </div>
          )}

          {/* Desktop Legend Strip & Scroll Hint (Bottom Left, >= 640px) */}
          <div className="hidden sm:flex absolute bottom-3 left-3 flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#0B0F19]/85 backdrop-blur border border-slate-800 text-[11px] text-slate-300 max-w-[65%]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#38BDF8] rounded" />
              <span>{t.map.legendFlown}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-b-2 border-dashed border-amber-400" />
              <span>{t.map.legendActive}</span>
            </span>
            {showBlueprint && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 border-b border-dashed border-sky-300/60" />
                <span>{t.map.legendBlueprint}</span>
              </span>
            )}
            {!mapInteractive && (
              <span className="hidden md:inline text-[10px] text-slate-400 border-l border-slate-700 pl-2">
                {t.map.scrollHintLocked}
              </span>
            )}
          </div>

          {/* Zoom & Reset Controls (Bottom Right) */}
          <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleZoomStep(1.35)}
              className="p-1.5 rounded-lg bg-[#0B0F19]/90 hover:bg-slate-800 border border-slate-700 text-slate-200 transition"
              title="Zoom In"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomStep(0.74)}
              className="p-1.5 rounded-lg bg-[#0B0F19]/90 hover:bg-slate-800 border border-slate-700 text-slate-200 transition"
              title="Zoom Out"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTransform({ k: 1, x: 0, y: 0 })}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B0F19]/90 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-200 transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t.map.resetView}</span>
            </button>
          </div>

          {/* Airport Situation Card Overlay (Right Side when an airport is clicked) */}
          {selectedAirportNode && selectedLocalTime && (
            <div className="absolute top-3 right-3 z-30 w-72 sm:w-80 rounded-xl bg-[#0B0F19]/95 backdrop-blur-md border border-[#38BDF8]/50 shadow-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#38BDF8]" />
                    <span className="font-mono text-base font-bold text-white">
                      {selectedAirportNode.icao}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      ({selectedAirportNode.meta.iata})
                    </span>
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5">
                    {selectedAirportNode.meta.city}{' '}
                    {selectedAirportNode.meta.country
                      ? `· ${selectedAirportNode.meta.country}`
                      : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAirportIcao(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-lg bg-[#111827] border border-slate-800 px-3 py-2 flex items-center justify-between text-xs font-mono">
                <span className="text-slate-400">{t.map.localTimeNow}</span>
                <span className="text-emerald-400 font-semibold">
                  {selectedLocalTime.timeShort} LT ({selectedLocalTime.offsetLabel})
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-[#111827] border border-slate-800 p-2.5">
                  <div className="text-slate-400 flex items-center gap-1 text-[11px]">
                    <PlaneTakeoff className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>{t.map.departuresCount}</span>
                  </div>
                  <div className="font-mono text-base font-bold text-white mt-0.5">
                    {selectedAirportNode.departures}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      {t.map.timesUnit}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-[#111827] border border-slate-800 p-2.5">
                  <div className="text-slate-400 flex items-center gap-1 text-[11px]">
                    <PlaneLanding className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{t.map.arrivalsCount}</span>
                  </div>
                  <div className="font-mono text-base font-bold text-white mt-0.5">
                    {selectedAirportNode.arrivals}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      {t.map.timesUnit}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onSelectAirportDepartures(selectedAirportNode.icao)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[#006564]/40 hover:bg-[#006564] border border-[#006564] text-xs font-medium text-white transition"
                >
                  <span>{t.map.viewDeparturesBtn}</span>
                  <PlaneTakeoff className="w-3.5 h-3.5 text-[#38BDF8]" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectAirportArrivals(selectedAirportNode.icao)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 transition"
                >
                  <span>{t.map.viewArrivalsBtn}</span>
                  <PlaneLanding className="w-3.5 h-3.5 text-emerald-400" />
                </button>
                <button
                  type="button"
                  onClick={() => onSelectAirportInRoutes(selectedAirportNode.icao)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-[#111827] hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-300 transition"
                >
                  <span>{t.map.viewInRoutesBtn}</span>
                  <Compass className="w-3.5 h-3.5 text-[#38BDF8]" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mobile Legend Strip (< 640px, placed neatly below canvas to avoid crowding zoom buttons) */}
      {!collapsed && (
        <div className="sm:hidden px-3 py-2 bg-[#0B0F19]/90 border-t border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#38BDF8] rounded" />
            <span>{t.map.legendFlown}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-b-2 border-dashed border-amber-400" />
            <span>{t.map.legendActive}</span>
          </span>
          {showBlueprint && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-b border-dashed border-sky-300/60" />
              <span>{t.map.legendBlueprint}</span>
            </span>
          )}
        </div>
      )}
    </section>
  );
};
