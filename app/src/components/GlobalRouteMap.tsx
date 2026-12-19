import React, { useEffect, useMemo, useRef, useState } from 'react';
import { geoNaturalEarth1, geoPath, GeoPermissibleObjects } from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import {
  AlertTriangle,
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
  diffMinutesUtc,
  formatDurationMinutes,
  getActiveClockDate,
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
  trackPoints?: [number, number][];
  isAirborne?: boolean;
  progress?: number; // 0..1 for active airborne legs
  flightNo?: string;
  aircraftReg?: string;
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

type Vec3 = [number, number, number];

function lonLatToVec([lon, lat]: [number, number]): Vec3 {
  const lam = (lon * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const c = Math.cos(phi);
  return [c * Math.cos(lam), c * Math.sin(lam), Math.sin(phi)];
}

function vecToLonLat([x, y, z]: Vec3): [number, number] {
  const lon = (Math.atan2(y, x) * 180) / Math.PI;
  const lat = (Math.asin(Math.max(-1, Math.min(1, z))) * 180) / Math.PI;
  return [lon, lat];
}

function normalizeVec([x, y, z]: Vec3): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function slerpVec(u: Vec3, v: Vec3, t: number): Vec3 {
  const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  const omega = Math.acos(dot);
  if (omega < 1e-6) return u;
  const sinO = Math.sin(omega);
  const w1 = Math.sin((1 - t) * omega) / sinO;
  const w2 = Math.sin(t * omega) / sinO;
  return normalizeVec([
    u[0] * w1 + v[0] * w2,
    u[1] * w1 + v[1] * w2,
    u[2] * w1 + v[2] * w2,
  ]);
}

/**
 * Generates a directed spherical curve from `from` -> `to` with a subtle right-hand-rule
 * lateral offset in 3D unit-sphere space so `A -> B` and `B -> A` cleanly separate into
 * dual lanes without overlapping, even across the North Pole and Antimeridian (±180°).
 */
function buildDirectedSphericalCoords(
  from: [number, number],
  to: [number, number],
  steps = 44
): [number, number][] {
  const u = lonLatToVec(from);
  const v = lonLatToVec(to);
  const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  const omega = Math.acos(dot);

  if (omega < 1e-5) return [from, to];

  // Cross product u × v naturally flips sign when direction reverses (B -> A vs A -> B)
  const cross: Vec3 = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const crossLen = Math.hypot(cross[0], cross[1], cross[2]);
  const hasNormal = crossLen > 1e-6;
  const n: Vec3 = hasNormal
    ? [cross[0] / crossLen, cross[1] / crossLen, cross[2] / crossLen]
    : [0, 0, 0];

  // Subtle lateral bow proportional to arc length, clamped to keep arcs graceful
  const offsetRad = hasNormal ? Math.min(0.052, Math.max(0.015, omega * 0.055)) : 0;

  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const base = slerpVec(u, v, t);
    if (offsetRad > 0 && i > 0 && i < steps) {
      const lateral = Math.sin(Math.PI * t) * offsetRad;
      const shifted = normalizeVec([
        base[0] + n[0] * lateral,
        base[1] + n[1] * lateral,
        base[2] + n[2] * lateral,
      ]);
      coords.push(vecToLonLat(shifted));
    } else {
      coords.push(vecToLonLat(base));
    }
  }
  return coords;
}

/**
 * Samples a [lon, lat] polyline at normalized spherical arc-length fraction `t ∈ [0, 1]`,
 * returning the exact point and splitting into flown & remaining polylines.
 */
function sampleAndSplitPolyline(
  coords: [number, number][],
  progress: number
): {
  point: [number, number];
  beforePoint: [number, number];
  afterPoint: [number, number];
  flownCoords: [number, number][];
  remainingCoords: [number, number][];
} | null {
  if (coords.length < 2) return null;

  const vecs = coords.map(lonLatToVec);
  const cumDist: number[] = [0];
  for (let i = 1; i < vecs.length; i += 1) {
    const u = vecs[i - 1];
    const v = vecs[i];
    const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
    cumDist.push(cumDist[i - 1] + Math.acos(dot));
  }

  const totalDist = cumDist[cumDist.length - 1];
  if (totalDist < 1e-6) {
    return {
      point: coords[0],
      beforePoint: coords[0],
      afterPoint: coords[coords.length - 1],
      flownCoords: [coords[0], coords[0]],
      remainingCoords: coords,
    };
  }

  const sampleAt = (frac: number): { coord: [number, number]; segIdx: number } => {
    const f = Math.max(0, Math.min(1, frac));
    const target = f * totalDist;
    let segIdx = 0;
    while (segIdx < cumDist.length - 2 && cumDist[segIdx + 1] < target) {
      segIdx += 1;
    }
    const segStart = cumDist[segIdx];
    const segLen = cumDist[segIdx + 1] - segStart;
    const localT = segLen > 1e-9 ? (target - segStart) / segLen : 0;
    const v = slerpVec(vecs[segIdx], vecs[segIdx + 1], Math.max(0, Math.min(1, localT)));
    return { coord: vecToLonLat(v), segIdx };
  };

  const p = Math.max(0, Math.min(1, progress));
  const curr = sampleAt(p);
  const before = sampleAt(Math.max(0, p - 0.018));
  const after = sampleAt(Math.min(1, p + 0.018));

  const flownCoords: [number, number][] = [...coords.slice(0, curr.segIdx + 1), curr.coord];
  const remainingCoords: [number, number][] = [curr.coord, ...coords.slice(curr.segIdx + 1)];

  return {
    point: curr.coord,
    beforePoint: before.coord,
    afterPoint: after.coord,
    flownCoords,
    remainingCoords,
  };
}

/**
 * Computes screen-space heading angle (degrees, where 0° = North/Up for SVG aircraft nose-up icon)
 * with antimeridian / map-edge jump guard so the icon never flips wildly near ±180°.
 */
function computeSafeHeadingDeg(
  currPt: [number, number],
  beforePt: [number, number] | null,
  afterPt: [number, number] | null
): number {
  const MAX_EDGE_JUMP = 120;
  const validNext =
    afterPt !== null &&
    Math.hypot(afterPt[0] - currPt[0], afterPt[1] - currPt[1]) > 0.05 &&
    Math.hypot(afterPt[0] - currPt[0], afterPt[1] - currPt[1]) < MAX_EDGE_JUMP;
  const validPrev =
    beforePt !== null &&
    Math.hypot(currPt[0] - beforePt[0], currPt[1] - beforePt[1]) > 0.05 &&
    Math.hypot(currPt[0] - beforePt[0], currPt[1] - beforePt[1]) < MAX_EDGE_JUMP;

  let dx = 1;
  let dy = 0;
  if (validNext && validPrev && afterPt && beforePt) {
    dx = afterPt[0] - beforePt[0];
    dy = afterPt[1] - beforePt[1];
  } else if (validNext && afterPt) {
    dx = afterPt[0] - currPt[0];
    dy = afterPt[1] - currPt[1];
  } else if (validPrev && beforePt) {
    dx = currPt[0] - beforePt[0];
    dy = currPt[1] - beforePt[1];
  }

  return (Math.atan2(dy, dx) * 180) / Math.PI + 90;
}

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
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  const hasAirborneDispatch = dispatches.some(
    (d) => d.status === 'OUTBOUND' || d.status === 'INBOUND'
  );

  useEffect(() => {
    setNowTickMs(Date.now());
  }, [profile.clockMode, profile.simAnchorUtc, profile.realAnchorMs, profile.simRate, profile.simPaused]);

  useEffect(() => {
    if (!hasAirborneDispatch || collapsed) return;
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [hasAirborneDispatch, collapsed]);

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

  const coordsToSvgPath = (coords: [number, number][]): string => {
    if (coords.length < 2) return '';
    const geoFeature: GeoJSON.Feature<GeoJSON.LineString> = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    };
    return pathGen(geoFeature) || '';
  };

  // Aggregate statistics & 3-layer route data
  const {
    blueprintSegments,
    flownSegments,
    activeSegments,
    airportNodes,
    litAirportsCount,
    flownRoutesCount,
    totalDistanceNm,
    totalMinutes,
  } = useMemo(() => {
    const pairKey = (a: string, b: string) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const directedKey = (dep: string, arr: string) => `${dep}->${arr}`;
    const activeClockMs = getActiveClockDate(profile, nowTickMs).getTime();

    const flownDirectedMap = new Map<string, RouteSegmentDatum>();
    const flownUndirectedPairs = new Set<string>();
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

      flownUndirectedPairs.add(pairKey(log.depIcao, log.arrIcao));
      const dKey = directedKey(log.depIcao, log.arrIcao);
      const existing = flownDirectedMap.get(dKey);
      if (existing) {
        existing.flownCount += 1;
        // Prefer latest real trackPoints if available
        if (!existing.trackPoints && log.trackPoints && log.trackPoints.length >= 2) {
          existing.trackPoints = log.trackPoints;
        }
      } else {
        flownDirectedMap.set(dKey, {
          key: `flown-${dKey}`,
          icaoA: log.depIcao,
          icaoB: log.arrIcao,
          kind: 'flown',
          flownCount: 1,
          distanceNm: dist,
          label: `${log.depIcao} → ${log.arrIcao}`,
          trackPoints:
            log.trackPoints && log.trackPoints.length >= 2 ? log.trackPoints : undefined,
        });
      }
    }

    // Active / Turnaround / Scheduled dispatches (Layer 2 & Layer 3)
    const activeList: RouteSegmentDatum[] = [];
    const turnaroundAirports = new Set<string>();
    for (const dsp of dispatches) {
      if (dsp.status === 'COMPLETED') continue;
      if (dsp.status === 'TURNAROUND' && dsp.currentParkedIcao) {
        turnaroundAirports.add(dsp.currentParkedIcao);
      }
      const isReturn =
        dsp.status === 'INBOUND' ||
        dsp.status === 'TURNAROUND' ||
        dsp.tripType === 'ONE_WAY_IN';
      const leg = isReturn ? dsp.inbound || dsp.outbound : dsp.outbound || dsp.inbound;
      if (!leg) continue;

      litSet.add(leg.depIcao);
      litSet.add(leg.arrIcao);

      const isAirborne = dsp.status === 'OUTBOUND' || dsp.status === 'INBOUND';
      let progress = 0;
      if (isAirborne) {
        const matchedRoute = routes.find((r) => r.id === dsp.routeId);
        const estMin = matchedRoute?.estMinutes || 360;
        const atd = leg.atdUtc || leg.etdUtc;
        const eta = leg.etaUtc;
        const atdMs = atd ? new Date(atd).getTime() : NaN;
        const etaMs = eta ? new Date(eta).getTime() : NaN;
        const totalPlannedMs =
          Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs
            ? etaMs - atdMs
            : Math.max(1, diffMinutesUtc(atd, eta) || estMin) * 60_000;
        const elapsedMs = Number.isFinite(atdMs) ? Math.max(0, activeClockMs - atdMs) : 0;
        progress = Math.min(1, Math.max(0, elapsedMs / totalPlannedMs));
      }

      const activeReg = leg.aircraftReg || dsp.aircraftReg;

      activeList.push({
        key: `active-${dsp.id}`,
        icaoA: leg.depIcao,
        icaoB: leg.arrIcao,
        kind: 'active',
        flownCount: 0,
        distanceNm: calculateGreatCircleNm(leg.depIcao, leg.arrIcao, customAirports),
        label: isAirborne
          ? `${leg.flightNo} (${activeReg}) · ${leg.depIcao} → ${leg.arrIcao} · ${Math.round(progress * 100)}%`
          : `${leg.flightNo} (${activeReg}) · ${leg.depIcao} → ${leg.arrIcao}`,
        trackPoints:
          leg.trackPoints && leg.trackPoints.length >= 2 ? leg.trackPoints : undefined,
        isAirborne,
        progress,
        flightNo: leg.flightNo,
        aircraftReg: activeReg,
      });
    }

    // Blueprint routes (if enabled)
    const blueprintList: RouteSegmentDatum[] = [];
    if (showBlueprint) {
      for (const r of routes) {
        const key = pairKey(r.hubIcao, r.destIcao);
        if (flownUndirectedPairs.has(key)) continue;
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

    const flownList = Array.from(flownDirectedMap.values());

    // Collect airport nodes to plot
    const visibleIcaos = new Set<string>([profile.homeBase]);
    for (const seg of [...blueprintList, ...flownList, ...activeList]) {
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
      blueprintSegments: blueprintList,
      flownSegments: flownList,
      activeSegments: activeList,
      airportNodes: nodes,
      litAirportsCount: litSet.size,
      flownRoutesCount: flownUndirectedPairs.size,
      totalDistanceNm: totalDist,
      totalMinutes: totalMins,
    };
  }, [
    logs,
    dispatches,
    routes,
    showBlueprint,
    profile,
    customAirports,
    projection,
    nowTickMs,
  ]);

  const getAirportCoord = (icao: string): [number, number] | null => {
    const meta = resolveAirportMeta(icao, customAirports);
    if (
      meta.lat === undefined ||
      meta.lon === undefined ||
      (meta.lat === 0 && meta.lon === 0)
    ) {
      return null;
    }
    return [meta.lon, meta.lat];
  };

  const getSegmentCoords = (seg: RouteSegmentDatum): [number, number][] | null => {
    const a = getAirportCoord(seg.icaoA);
    const b = getAirportCoord(seg.icaoB);
    if (seg.trackPoints && seg.trackPoints.length >= 2) {
      const pts = [...seg.trackPoints];
      // Ensure partial-coordinate flight plans (e.g. MSFS 2024 .pln with only oceanic lat/lon fixes)
      // stay seamlessly anchored to the departure and arrival airports
      if (a) {
        const first = pts[0];
        if (Math.hypot(first[0] - a[0], first[1] - a[1]) > 0.35) {
          pts.unshift(a);
        }
      }
      if (b) {
        const last = pts[pts.length - 1];
        if (Math.hypot(last[0] - b[0], last[1] - b[1]) > 0.35) {
          pts.push(b);
        }
      }
      return pts;
    }
    if (!a || !b) return null;
    if (seg.kind === 'blueprint') {
      return [a, b];
    }
    // Directed right-hand-rule lateral spherical offset for Layer 1 & Layer 2 fallback
    return buildDirectedSphericalCoords(a, b, 44);
  };

  // Zoom & Pan Handlers (exact SVG translate(x, y) scale(k) bounds so both left & right world edges are always reachable)
  const clampTransform = (k: number, x: number, y: number) => {
    const clampedK = Math.min(8, Math.max(1, k));
    const padX = clampedK <= 1.01 ? 60 : SVG_WIDTH * 0.28;
    const padY = clampedK <= 1.01 ? 40 : SVG_HEIGHT * 0.24;
    const minX = SVG_WIDTH * (1 - clampedK) - padX;
    const maxX = padX;
    const minY = SVG_HEIGHT * (1 - clampedK) - padY;
    const maxY = padY;
    return {
      k: clampedK,
      x: Math.min(maxX, Math.max(minX, x)),
      y: Math.min(maxY, Math.max(minY, y)),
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
      const uniformScale = Math.min(rect.width / SVG_WIDTH, rect.height / SVG_HEIGHT) || 1;
      const offsetLeft = (rect.width - SVG_WIDTH * uniformScale) / 2;
      const offsetTop = (rect.height - SVG_HEIGHT * uniformScale) / 2;
      const mx = (e.clientX - rect.left - offsetLeft) / uniformScale;
      const my = (e.clientY - rect.top - offsetTop) / uniformScale;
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
    const uniformScale = Math.min(rect.width / SVG_WIDTH, rect.height / SVG_HEIGHT) || 1;
    const dx = (e.clientX - dragRef.current.startX) / uniformScale;
    const dy = (e.clientY - dragRef.current.startY) / uniformScale;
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
    ? getAirportLocalParts(
        getActiveClockDate(profile, nowTickMs),
        selectedAirportNode.icao,
        customAirports
      )
    : null;

  const selectedAirportOpsRestriction = useMemo(() => {
    if (!selectedAirportNode) return null;
    const icao = selectedAirportNode.icao.toUpperCase();
    const matched = routes.find(
      (r) =>
        r.opsRestriction &&
        (r.destIcao.toUpperCase() === icao || r.hubIcao.toUpperCase() === icao)
    );
    return matched?.opsRestriction || null;
  }, [selectedAirportNode, routes]);

  // Precompute Layer 3 live aircraft markers for airborne segments
  const liveAircraftMarkers = useMemo(() => {
    const markers: {
      key: string;
      x: number;
      y: number;
      headingDeg: number;
      label: string;
      seg: RouteSegmentDatum;
    }[] = [];

    for (const seg of activeSegments) {
      if (!seg.isAirborne) continue;
      const coords = getSegmentCoords(seg);
      if (!coords) continue;
      const split = sampleAndSplitPolyline(coords, seg.progress ?? 0);
      if (!split) continue;
      const currPt = projection(split.point);
      if (!currPt) continue;
      const beforePt = projection(split.beforePoint);
      const afterPt = projection(split.afterPoint);
      const headingDeg = computeSafeHeadingDeg(currPt, beforePt, afterPt);
      const pct = Math.round((seg.progress ?? 0) * 100);
      markers.push({
        key: `ac-${seg.key}`,
        x: currPt[0],
        y: currPt[1],
        headingDeg,
        label: `${seg.flightNo || seg.icaoB} · ${pct}%`,
        seg,
      });
    }
    return markers;
  }, [activeSegments, customAirports, projection]);

  const handleRouteHover = (e: React.MouseEvent, seg: RouteSegmentDatum) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    setHoveredRoute({
      datum: seg,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleRouteClick = (seg: RouteSegmentDatum) => {
    if (dragRef.current.moved > 5) return;
    if (seg.kind === 'flown') {
      onSelectRouteForLogbook(seg.icaoA, seg.icaoB);
    } else {
      onSelectBlueprintRoute(
        seg.icaoB === profile.homeBase ? seg.icaoA : seg.icaoB
      );
    }
  };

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

              {/* Optional Blueprint Underlay */}
              <g>
                {blueprintSegments.map((seg) => {
                  const coords = getSegmentCoords(seg);
                  if (!coords) return null;
                  const d = coordsToSvgPath(coords);
                  if (!d) return null;
                  return (
                    <g key={seg.key}>
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={9 / transform.k}
                        className="cursor-pointer"
                        onMouseMove={(e) => handleRouteHover(e, seg)}
                        onMouseLeave={() => setHoveredRoute(null)}
                        onClick={() => handleRouteClick(seg)}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke="#7DD3FC"
                        strokeWidth={1.0 / Math.sqrt(transform.k)}
                        strokeOpacity={0.32}
                        strokeDasharray={`${3 / transform.k} ${4 / transform.k}`}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>

              {/* LAYER 1: Historical Flown Routes (Directed Dual-Lane + 3 Clean Frequency Tiers) */}
              <g>
                {flownSegments.map((seg) => {
                  const coords = getSegmentCoords(seg);
                  if (!coords) return null;
                  const d = coordsToSvgPath(coords);
                  if (!d) return null;

                  // 3-tier frequency styling: 1 flight (subtle) | 2-4 (standard) | 5+ (bold bright)
                  const tierWidth =
                    seg.flownCount >= 5 ? 3.0 : seg.flownCount >= 2 ? 2.1 : 1.3;
                  const tierOpacity =
                    seg.flownCount >= 5 ? 0.95 : seg.flownCount >= 2 ? 0.8 : 0.55;

                  return (
                    <g key={seg.key}>
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={10 / transform.k}
                        className="cursor-pointer"
                        onMouseMove={(e) => handleRouteHover(e, seg)}
                        onMouseLeave={() => setHoveredRoute(null)}
                        onClick={() => handleRouteClick(seg)}
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke="#38BDF8"
                        strokeWidth={tierWidth / Math.sqrt(transform.k)}
                        strokeOpacity={tierOpacity}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>

              {/* LAYER 2: Active Airborne / Scheduled Routes (Flown Solid Emerald / Remaining Dashed Amber-White) */}
              <g>
                {activeSegments.map((seg) => {
                  const coords = getSegmentCoords(seg);
                  if (!coords) return null;
                  const fullD = coordsToSvgPath(coords);
                  if (!fullD) return null;

                  const split = seg.isAirborne
                    ? sampleAndSplitPolyline(coords, seg.progress ?? 0)
                    : null;
                  const flownD =
                    split && (seg.progress ?? 0) > 0.005
                      ? coordsToSvgPath(split.flownCoords)
                      : '';
                  const remainingD = split
                    ? (seg.progress ?? 0) < 0.995
                      ? coordsToSvgPath(split.remainingCoords)
                      : ''
                    : fullD;

                  return (
                    <g key={seg.key}>
                      {/* Wide invisible hover/click hit target */}
                      <path
                        d={fullD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={11 / transform.k}
                        className="cursor-pointer"
                        onMouseMove={(e) => handleRouteHover(e, seg)}
                        onMouseLeave={() => setHoveredRoute(null)}
                        onClick={() => handleRouteClick(seg)}
                      />
                      {/* Remaining segment (progress -> 1): soft semi-transparent amber/light-white dashed */}
                      {remainingD && (
                        <path
                          d={remainingD}
                          fill="none"
                          stroke="#FDE68A"
                          strokeWidth={2.0 / Math.sqrt(transform.k)}
                          strokeOpacity={0.72}
                          strokeDasharray={`${5 / transform.k} ${4 / transform.k}`}
                          strokeLinecap="round"
                          pointerEvents="none"
                        />
                      )}
                      {/* Flown segment (0 -> progress): bright emerald solid */}
                      {flownD && (
                        <path
                          d={flownD}
                          fill="none"
                          stroke="#10B981"
                          strokeWidth={2.7 / Math.sqrt(transform.k)}
                          strokeOpacity={0.98}
                          strokeLinecap="round"
                          pointerEvents="none"
                        />
                      )}
                    </g>
                  );
                })}
              </g>

              {/* Airport Markers (with Soft Amber Breathing Ring for Turnaround Stations) */}
              <g>
                {airportNodes.map((node) => {
                  const [cx, cy] = node.coords;
                  const isSelected = selectedAirportIcao === node.icao;
                  const r =
                    (node.isHomeBase ? 5.2 : node.isTurnaround || node.isFlown ? 4.0 : 2.6) /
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

                      {/* Soft Amber Breathing Ring for Outstation Turnaround */}
                      {node.isTurnaround && (
                        <circle
                          r={r * 2.2}
                          fill="none"
                          stroke="#F59E0B"
                          strokeWidth={1.6 / transform.k}
                        >
                          <animate
                            attributeName="r"
                            from={String(r * 1.4)}
                            to={String(r * 3.6)}
                            dur="2.4s"
                            repeatCount="indefinite"
                          />
                          <animate
                            attributeName="stroke-opacity"
                            from="0.85"
                            to="0"
                            dur="2.4s"
                            repeatCount="indefinite"
                          />
                        </circle>
                      )}

                      {(node.isHomeBase || node.isTurnaround || isSelected) && (
                        <circle
                          r={r * 1.85}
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

                      {(node.isHomeBase ||
                        node.isTurnaround ||
                        node.isFlown ||
                        transform.k >= 1.8) && (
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

              {/* LAYER 3: Live Aircraft SVG Icon with Auto-Aligned Heading & Compact Label */}
              <g>
                {liveAircraftMarkers.map((m) => {
                  const invScale = 1 / Math.sqrt(transform.k);
                  return (
                    <g
                      key={m.key}
                      transform={`translate(${m.x}, ${m.y})`}
                      className="cursor-pointer"
                      onMouseMove={(e) => handleRouteHover(e, m.seg)}
                      onMouseLeave={() => setHoveredRoute(null)}
                    >
                      {/* Gentle Emerald Pulse Halo */}
                      <circle
                        r={10 * invScale}
                        fill="#10B981"
                        fillOpacity={0.18}
                      >
                        <animate
                          attributeName="r"
                          values={`${7 * invScale};${15 * invScale};${7 * invScale}`}
                          dur="2.6s"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="fill-opacity"
                          values="0.32;0.04;0.32"
                          dur="2.6s"
                          repeatCount="indefinite"
                        />
                      </circle>

                      {/* Rotated Jetliner SVG Silhouette (default nose points up -Y) */}
                      <g transform={`rotate(${m.headingDeg}) scale(${0.92 * invScale})`}>
                        <path
                          d="M0,-9.5 L2.1,-3 L9.5,1.2 L9.5,3.2 L2.1,1.4 L1.5,6.6 L4.6,8.7 L4.6,10.2 L0,8.7 L-4.6,10.2 L-4.6,8.7 L-1.5,6.6 L-2.1,1.4 L-9.5,3.2 L-9.5,1.2 L-2.1,-3 Z"
                          fill="#10B981"
                          stroke="#06281E"
                          strokeWidth={1.1}
                          strokeLinejoin="round"
                        />
                      </g>

                      {/* Compact Flight & Progress Tag */}
                      <g transform={`translate(0, ${-13 * invScale})`}>
                        <text
                          textAnchor="middle"
                          fill="#ECFDF5"
                          fontSize={8.8 * invScale}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight="700"
                          stroke="#06281E"
                          strokeWidth={2.6 * invScale}
                          paintOrder="stroke"
                          pointerEvents="none"
                        >
                          {m.label}
                        </text>
                      </g>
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
                <span className="text-emerald-300">{t.map.activeLegLabel}</span>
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
          <div className="hidden sm:flex absolute bottom-3 left-3 flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#0B0F19]/85 backdrop-blur border border-slate-800 text-[11px] text-slate-300 max-w-[68%]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#38BDF8] rounded" />
              <span>{t.map.legendFlown}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-[#10B981] rounded" />
              <span>{t.map.legendActiveFlown}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-b-2 border-dashed border-[#FDE68A]" />
              <span>{t.map.legendActiveRemaining}</span>
            </span>
            {showBlueprint && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 border-b border-dashed border-sky-300/60" />
                <span>{t.map.legendBlueprint}</span>
              </span>
            )}
            {!mapInteractive && (
              <span className="hidden lg:inline text-[10px] text-slate-400 border-l border-slate-700 pl-2">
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

              {selectedAirportOpsRestriction && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 flex items-center gap-1.5 text-[11px] text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {t.map.opsRestrictionLabel}: {selectedAirportOpsRestriction}
                  </span>
                </div>
              )}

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
            <span className="w-3 h-0.5 bg-[#10B981] rounded" />
            <span>{t.map.legendActiveFlown}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-b-2 border-dashed border-[#FDE68A]" />
            <span>{t.map.legendActiveRemaining}</span>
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
