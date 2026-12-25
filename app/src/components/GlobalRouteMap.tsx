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
  Radio,
  RotateCcw,
  Unlock,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DispatchTask,
  FlightLogEntry,
  PilotProfile,
  RoutePair,
} from '../types/efb';
import { isCargoAircraftType } from '../utils/aircraftSpecs';
import { buildCorridorFromCoords } from '../utils/airspaceCorridors';
import {
  AircraftLiveSnapshot,
  computeLivingFleetSnapshot,
} from '../utils/livingFleetEngine';
import {
  computeSafeHeadingDeg,
  resolveTrackPolyline,
  sampleAndSplitPolyline,
} from '../utils/mapGeometry';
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
  fleet: Aircraft[];
  logs: FlightLogEntry[];
  dispatches: DispatchTask[];
  routes: RoutePair[];
  customAirports: Record<string, AirportMeta>;
  onSelectRouteForLogbook: (icaoA: string, icaoB: string) => void;
  onSelectBlueprintRoute: (destIcao: string) => void;
  onSelectAirportDepartures: (icao: string) => void;
  onSelectAirportArrivals: (icao: string) => void;
  onSelectAirportInRoutes: (icao: string) => void;
  onInspectAircraft?: (registration: string) => void;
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
  crewRole?: CrewRole;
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
const COMPANY_RADAR_STORAGE_KEY = 'myefb_company_radar_v1';

function getInitialCompanyRadar(): boolean {
  try {
    return window.localStorage.getItem(COMPANY_RADAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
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
  fleet,
  logs,
  dispatches,
  routes,
  customAirports,
  onSelectRouteForLogbook,
  onSelectBlueprintRoute,
  onSelectAirportDepartures,
  onSelectAirportArrivals,
  onSelectAirportInRoutes,
  onInspectAircraft,
}) => {
  const { t } = useI18n();
  const livingEnabled = profile.livingFleetEnabled !== false;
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
  // Optional Company Live Radar layer (defaults OFF, persisted in localStorage)
  const [showCompanyRadar, setShowCompanyRadar] = useState<boolean>(() => getInitialCompanyRadar());
  const toggleCompanyRadar = () => {
    setShowCompanyRadar((prev) => {
      const next = !prev;
      if (!next) {
        setHoveredAiReg(null);
        setSelectedAiReg(null);
      }
      try {
        window.localStorage.setItem(COMPANY_RADAR_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [hoveredAiReg, setHoveredAiReg] = useState<string | null>(null);
  const [selectedAiReg, setSelectedAiReg] = useState<string | null>(null);
  const [radarFilter, setRadarFilter] = useState<string>('ALL');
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
  const radarActive = livingEnabled && showCompanyRadar;

  useEffect(() => {
    setNowTickMs(Date.now());
  }, [profile.clockMode, profile.simAnchorUtc, profile.realAnchorMs, profile.simRate, profile.simPaused]);

  useEffect(() => {
    if ((!hasAirborneDispatch && !radarActive) || collapsed) return;
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [hasAirborneDispatch, radarActive, collapsed]);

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

    // Active / Turnaround / Scheduled dispatches (Layer 2 & Layer 3, including P19 MULTI_LEG chains)
    const activeList: RouteSegmentDatum[] = [];
    const turnaroundAirports = new Set<string>();
    for (const dsp of dispatches) {
      if (dsp.status === 'COMPLETED') continue;
      if (dsp.status === 'TURNAROUND' && dsp.currentParkedIcao) {
        turnaroundAirports.add(dsp.currentParkedIcao);
      }

      if (dsp.missionPattern === 'MULTI_LEG' && dsp.legs && dsp.legs.length > 0) {
        const curIdx = Math.max(0, Math.min(dsp.legs.length - 1, dsp.currentLegIndex ?? 0));
        for (const mLeg of dsp.legs) {
          litSet.add(mLeg.originIcao);
          litSet.add(mLeg.destIcao);
          if (mLeg.status === 'COMPLETED') {
            // Render completed chain legs as solid flown path if not already in logs map
            const dKey = directedKey(mLeg.originIcao, mLeg.destIcao);
            if (!flownDirectedMap.has(dKey)) {
              flownDirectedMap.set(dKey, {
                key: `chain-done-${dsp.id}-${mLeg.legIndex}`,
                icaoA: mLeg.originIcao,
                icaoB: mLeg.destIcao,
                kind: 'flown',
                flownCount: 1,
                distanceNm: calculateGreatCircleNm(mLeg.originIcao, mLeg.destIcao, customAirports),
                label: `${mLeg.flightNumber} · ${mLeg.originIcao} → ${mLeg.destIcao}`,
                trackPoints:
                  mLeg.trackPoints && mLeg.trackPoints.length >= 2 ? mLeg.trackPoints : undefined,
              });
            }
            continue;
          }
          const isCurLeg = mLeg.legIndex === curIdx;
          const isAirborne = isCurLeg && mLeg.status === 'IN_FLIGHT';
          let progress = 0;
          if (isAirborne) {
            const atd = mLeg.atdUtc || mLeg.scheduledEtdUtc;
            const eta = mLeg.scheduledEtaUtc;
            const atdMs = atd ? new Date(atd).getTime() : NaN;
            const etaMs = eta ? new Date(eta).getTime() : NaN;
            const totalPlannedMs =
              Number.isFinite(atdMs) && Number.isFinite(etaMs) && etaMs > atdMs
                ? etaMs - atdMs
                : Math.max(1, mLeg.plannedBlockMin || 360) * 60_000;
            const elapsedMs = Number.isFinite(atdMs) ? Math.max(0, activeClockMs - atdMs) : 0;
            progress = Math.min(1, Math.max(0, elapsedMs / totalPlannedMs));
          }
          const roleSuffix = mLeg.role === 'DEADHEAD' ? ' [DH]' : '';
          activeList.push({
            key: `active-ml-${dsp.id}-${mLeg.legIndex}`,
            icaoA: mLeg.originIcao,
            icaoB: mLeg.destIcao,
            kind: 'active',
            flownCount: 0,
            distanceNm: calculateGreatCircleNm(mLeg.originIcao, mLeg.destIcao, customAirports),
            label: isAirborne
              ? `${mLeg.flightNumber}${roleSuffix} (${mLeg.aircraftReg}) · ${mLeg.originIcao} → ${mLeg.destIcao} · ${Math.round(progress * 100)}%`
              : `[${mLeg.legIndex + 1}/${dsp.legs.length}] ${mLeg.flightNumber}${roleSuffix} (${mLeg.aircraftReg}) · ${mLeg.originIcao} → ${mLeg.destIcao}`,
            trackPoints:
              mLeg.trackPoints && mLeg.trackPoints.length >= 2 ? mLeg.trackPoints : undefined,
            isAirborne,
            progress,
            flightNo: mLeg.flightNumber,
            aircraftReg: mLeg.aircraftReg,
            crewRole: mLeg.role,
          });
        }
        continue;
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
      const activeRole: CrewRole =
        leg.crewRole || (isReturn ? dsp.inboundCrewRole : dsp.outboundCrewRole) || 'PIC';
      const roleSuffix = activeRole === 'DEADHEAD' ? ' [DH]' : '';

      activeList.push({
        key: `active-${dsp.id}`,
        icaoA: leg.depIcao,
        icaoB: leg.arrIcao,
        kind: 'active',
        flownCount: 0,
        distanceNm: calculateGreatCircleNm(leg.depIcao, leg.arrIcao, customAirports),
        label: isAirborne
          ? `${leg.flightNo}${roleSuffix} (${activeReg}) · ${leg.depIcao} → ${leg.arrIcao} · ${Math.round(progress * 100)}%`
          : `${leg.flightNo}${roleSuffix} (${activeReg}) · ${leg.depIcao} → ${leg.arrIcao}`,
        trackPoints:
          leg.trackPoints && leg.trackPoints.length >= 2 ? leg.trackPoints : undefined,
        isAirborne,
        progress,
        flightNo: leg.flightNo,
        aircraftReg: activeReg,
        crewRole: activeRole,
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

  const avoidRussianAirspace = profile.avoidRussianAirspace !== false;

  const getSegmentCoords = (seg: RouteSegmentDatum): [number, number][] | null => {
    const a = getAirportCoord(seg.icaoA);
    const b = getAirportCoord(seg.icaoB);
    // Preserve user-imported real SimBrief/.fpl/.pln trackPoints verbatim
    if (seg.trackPoints && seg.trackPoints.length >= 2) {
      return resolveTrackPolyline(a, b, seg.trackPoints, false);
    }
    if (!a || !b) return null;
    if (avoidRussianAirspace) {
      const corridor = buildCorridorFromCoords(a, b, {
        avoidRussianAirspace: true,
        steps: 52,
      });
      if (corridor.isBypass) {
        return corridor.waypoints;
      }
    }
    return resolveTrackPolyline(a, b, undefined, seg.kind !== 'blueprint');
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
      const isDh = seg.crewRole === 'DEADHEAD';
      markers.push({
        key: `ac-${seg.key}`,
        x: currPt[0],
        y: currPt[1],
        headingDeg,
        label: isDh
          ? `${seg.flightNo || seg.icaoB} · DH · ${pct}%`
          : `${seg.flightNo || seg.icaoB} · ${pct}%`,
        seg,
      });
    }
    return markers;
  }, [activeSegments, customAirports, projection]);

  // Optional Company Live Radar markers (same-airline AI_IN_FLIGHT aircraft only; low-noise, zero web of lines)
  const companyRadarData = useMemo(() => {
    if (!radarActive || collapsed) {
      return {
        blips: [] as Array<{
          snap: AircraftLiveSnapshot;
          x: number;
          y: number;
          headingDeg: number;
          routeD: string;
        }>,
      };
    }
    const activeAirline = (profile.airlineIcao || 'CPA').toUpperCase();
    const activeClockMs = getActiveClockDate(profile, nowTickMs).getTime();
    const overview = computeLivingFleetSnapshot(
      fleet,
      dispatches,
      logs,
      routes,
      profile,
      activeClockMs,
      customAirports
    );

    const blips: Array<{
      snap: AircraftLiveSnapshot;
      x: number;
      y: number;
      headingDeg: number;
      routeD: string;
    }> = [];

    for (const snap of overview.aiAirborneList) {
      if (snap.airlineIcao.toUpperCase() !== activeAirline) continue;
      const f = snap.activeAiFlight;
      if (!f) continue;
      const oCoord = getAirportCoord(f.originIcao);
      const dCoord = getAirportCoord(f.destIcao);
      if (!oCoord || !dCoord) continue;
      const aiCorridor = buildCorridorFromCoords(oCoord, dCoord, {
        avoidRussianAirspace: profile.avoidRussianAirspace !== false,
        steps: 48,
      });
      const poly = aiCorridor.isBypass
        ? aiCorridor.waypoints
        : resolveTrackPolyline(oCoord, dCoord, undefined, true);
      if (!poly) continue;
      const split = sampleAndSplitPolyline(poly, f.progress);
      if (!split) continue;
      const currPt = projection(split.point);
      if (!currPt || !Number.isFinite(currPt[0]) || !Number.isFinite(currPt[1])) continue;
      const beforePt = projection(split.beforePoint);
      const afterPt = projection(split.afterPoint);
      const headingDeg = computeSafeHeadingDeg(currPt, beforePt, afterPt);
      const routeD = coordsToSvgPath(poly);
      blips.push({
        snap,
        x: currPt[0],
        y: currPt[1],
        headingDeg,
        routeD,
      });
    }
    return { blips };
  }, [radarActive, collapsed, fleet, dispatches, logs, routes, profile, nowTickMs, customAirports, projection]);

  const { radarPaxCount, radarCargoCount, radarTypeChips, filteredRadarBlips } = useMemo(() => {
    let pax = 0;
    let cargo = 0;
    const typeCounts: Record<string, number> = {};
    for (const b of companyRadarData.blips) {
      const tp = (b.snap.aircraftType || '').toUpperCase();
      if (isCargoAircraftType(tp)) cargo += 1;
      else pax += 1;
      if (tp) typeCounts[tp] = (typeCounts[tp] || 0) + 1;
    }
    const chips = Object.entries(typeCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([type, count]) => ({ type, count }));

    const filtered = companyRadarData.blips.filter((b) => {
      if (radarFilter === 'ALL') return true;
      const tp = (b.snap.aircraftType || '').toUpperCase();
      if (radarFilter === 'PAX') return !isCargoAircraftType(tp);
      if (radarFilter === 'CARGO') return isCargoAircraftType(tp);
      return tp === radarFilter;
    });

    return {
      radarPaxCount: pax,
      radarCargoCount: cargo,
      radarTypeChips: chips,
      filteredRadarBlips: filtered,
    };
  }, [companyRadarData.blips, radarFilter]);

  const focusedAiReg = selectedAiReg || hoveredAiReg;
  const focusedAiBlip = focusedAiReg
    ? filteredRadarBlips.find((b) => b.snap.registration === focusedAiReg) || null
    : null;
  const selectedAiBlip = selectedAiReg
    ? filteredRadarBlips.find((b) => b.snap.registration === selectedAiReg) || null
    : null;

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

              {livingEnabled && (
                <button
                  type="button"
                  onClick={toggleCompanyRadar}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border transition ${
                    showCompanyRadar
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50 font-medium'
                      : 'bg-[#0B0F19] text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <Radio
                    className={`w-3.5 h-3.5 ${showCompanyRadar ? 'text-sky-300' : 'text-slate-500'}`}
                  />
                  <span>{t.map.companyRadarToggle}</span>
                  {showCompanyRadar && (
                    <span className="font-mono text-[10px] px-1 py-0.2 rounded bg-sky-400/20 text-sky-300">
                      {radarFilter === 'ALL'
                        ? companyRadarData.blips.length
                        : `${filteredRadarBlips.length}/${companyRadarData.blips.length}`}
                    </span>
                  )}
                </button>
              )}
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

      {/* Compact Horizontally-Scrollable Company Radar Multi-Type De-Clutter Bar */}
      {!collapsed && radarActive && companyRadarData.blips.length > 0 && (
        <div className="px-4 py-1.5 bg-[#0B0F19]/90 border-b border-slate-800/90 flex items-center gap-1.5 overflow-x-auto">
          <Radio className="w-3 h-3 text-sky-400 shrink-0" />
          {(
            [
              { id: 'ALL', label: `${t.map.radarFilterAll} (${companyRadarData.blips.length})` },
              { id: 'PAX', label: `${t.map.radarFilterPax} (${radarPaxCount})` },
              ...(radarCargoCount > 0
                ? [{ id: 'CARGO', label: `${t.map.radarFilterCargo} (${radarCargoCount})` }]
                : []),
              ...radarTypeChips.map((c) => ({ id: c.type, label: `${c.type} (${c.count})` })),
            ] as { id: string; label: string }[]
          ).map((chip) => {
            const active = radarFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setRadarFilter(chip.id);
                  setSelectedAiReg(null);
                  setHoveredAiReg(null);
                }}
                className={`px-2 py-0.5 rounded-md font-mono text-[10px] border transition whitespace-nowrap shrink-0 ${
                  active
                    ? chip.id === 'CARGO' || isCargoAircraftType(chip.id)
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/45 font-semibold'
                      : 'bg-sky-500/20 text-sky-200 border-sky-400/50 font-semibold'
                    : 'bg-[#111827] text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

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

                  const isDh = seg.crewRole === 'DEADHEAD';
                  const flownStroke = isDh ? '#A78BFA' : '#10B981';
                  const remStroke = isDh ? '#C4B5FD' : '#FDE68A';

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
                      {/* Remaining segment (progress -> 1): soft dashed */}
                      {remainingD && (
                        <path
                          d={remainingD}
                          fill="none"
                          stroke={remStroke}
                          strokeWidth={2.0 / Math.sqrt(transform.k)}
                          strokeOpacity={0.76}
                          strokeDasharray={`${5 / transform.k} ${4 / transform.k}`}
                          strokeLinecap="round"
                          pointerEvents="none"
                        />
                      )}
                      {/* Flown segment (0 -> progress): bright emerald (PIC) or soft violet (DEADHEAD) solid */}
                      {flownD && (
                        <path
                          d={flownD}
                          fill="none"
                          stroke={flownStroke}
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

              {/* LAYER 3B: Optional Low-Noise Company Live Radar (AI_IN_FLIGHT blips only; single arc on hover/select) */}
              {radarActive && (
                <g>
                  {focusedAiBlip && focusedAiBlip.routeD && (
                    <path
                      d={focusedAiBlip.routeD}
                      fill="none"
                      stroke="#7DD3FC"
                      strokeWidth={1.6 / Math.sqrt(transform.k)}
                      strokeOpacity={0.72}
                      strokeDasharray={`${4 / transform.k} ${4 / transform.k}`}
                      strokeLinecap="round"
                      pointerEvents="none"
                    />
                  )}
                  {filteredRadarBlips.map((b) => {
                    const invScale = 1 / Math.sqrt(transform.k);
                    const isFocused = focusedAiReg === b.snap.registration;
                    return (
                      <g
                        key={`ai-blip-${b.snap.registration}`}
                        transform={`translate(${b.x}, ${b.y})`}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredAiReg(b.snap.registration)}
                        onMouseLeave={() =>
                          setHoveredAiReg((prev) => (prev === b.snap.registration ? null : prev))
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          if (dragRef.current.moved > 5) return;
                          setSelectedAirportIcao(null);
                          setSelectedAiReg(b.snap.registration);
                        }}
                      >
                        <circle r={9 * invScale} fill="transparent" />
                        {isFocused && (
                          <circle
                            r={9 * invScale}
                            fill="none"
                            stroke="#7DD3FC"
                            strokeWidth={1.2 * invScale}
                            strokeOpacity={0.85}
                          />
                        )}
                        <g
                          transform={`rotate(${b.headingDeg}) scale(${(isFocused ? 0.74 : 0.48) * invScale})`}
                          opacity={isFocused ? 0.96 : 0.52}
                        >
                          <path
                            d="M0,-9.5 L2.1,-3 L9.5,1.2 L9.5,3.2 L2.1,1.4 L1.5,6.6 L4.6,8.7 L4.6,10.2 L0,8.7 L-4.6,10.2 L-4.6,8.7 L-1.5,6.6 L-2.1,1.4 L-9.5,3.2 L-9.5,1.2 L-2.1,-3 Z"
                            fill="#93C5FD"
                            stroke="#0B0F19"
                            strokeWidth={1.1}
                            strokeLinejoin="round"
                          />
                        </g>
                      </g>
                    );
                  })}
                </g>
              )}

              {/* LAYER 3: Live Aircraft SVG Icon with Auto-Aligned Heading & Compact Label */}
              <g>
                {liveAircraftMarkers.map((m) => {
                  const invScale = 1 / Math.sqrt(transform.k);
                  const isDh = m.seg.crewRole === 'DEADHEAD';
                  const accentFill = isDh ? '#A78BFA' : '#10B981';
                  const accentStroke = isDh ? '#1E1B4B' : '#06281E';
                  const labelFill = isDh ? '#F5F3FF' : '#ECFDF5';
                  return (
                    <g
                      key={m.key}
                      transform={`translate(${m.x}, ${m.y})`}
                      className="cursor-pointer"
                      onMouseMove={(e) => handleRouteHover(e, m.seg)}
                      onMouseLeave={() => setHoveredRoute(null)}
                    >
                      {/* Gentle Pulse Halo */}
                      <circle
                        r={10 * invScale}
                        fill={accentFill}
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
                          fill={accentFill}
                          stroke={accentStroke}
                          strokeWidth={1.1}
                          strokeLinejoin="round"
                        />
                      </g>

                      {/* Compact Flight & Progress Tag */}
                      <g transform={`translate(0, ${-13 * invScale})`}>
                        <text
                          textAnchor="middle"
                          fill={labelFill}
                          fontSize={8.8 * invScale}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight="700"
                          stroke={accentStroke}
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
            {activeSegments.some((s) => s.isAirborne && s.crewRole === 'DEADHEAD') && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#A78BFA] rounded" />
                <span>{t.map.legendActiveDh}</span>
              </span>
            )}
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
            {radarActive && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-sky-300/75" />
                <span>
                  {t.map.legendCompanyRadar} ({filteredRadarBlips.length})
                </span>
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

          {/* Company Radar Hover / Click Tag Card (Top Left when an AI aircraft blip is focused) */}
          {radarActive && focusedAiBlip && focusedAiBlip.snap.activeAiFlight && (
            <div className="absolute top-3 left-3 z-30 max-w-[300px] sm:max-w-xs rounded-xl bg-[#0B0F19]/95 backdrop-blur-md border border-sky-400/50 shadow-2xl px-3.5 py-2.5 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-mono">
                    <Radio className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="font-bold text-white">
                      {focusedAiBlip.snap.registration}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 border border-slate-700">
                      {focusedAiBlip.snap.aircraftType}
                    </span>
                    <span className="text-[11px] font-bold text-sky-300">
                      {focusedAiBlip.snap.activeAiFlight.flightNumber}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-200 mt-1">
                    {focusedAiBlip.snap.activeAiFlight.originIcao} →{' '}
                    {focusedAiBlip.snap.activeAiFlight.destIcao} ·{' '}
                    <span className="text-emerald-300">
                      {Math.round(focusedAiBlip.snap.activeAiFlight.progress * 100)}%
                    </span>{' '}
                    · <span className="text-slate-400">{focusedAiBlip.snap.activeAiFlight.cruiseFl}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate mt-0.5">
                    {focusedAiBlip.snap.activeAiFlight.crewLabel}
                  </div>
                </div>
                {selectedAiBlip && (
                  <button
                    type="button"
                    onClick={() => setSelectedAiReg(null)}
                    className="p-0.5 rounded text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {onInspectAircraft && (
                <button
                  type="button"
                  onClick={() => onInspectAircraft(focusedAiBlip.snap.registration)}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-[#006564]/50 hover:bg-[#006564] border border-sky-400/35 text-[11px] font-semibold text-white transition"
                >
                  {t.map.radarInspectDossier}
                </button>
              )}
            </div>
          )}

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
          {radarActive && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-300/75" />
              <span>
                {t.map.legendCompanyRadar} ({filteredRadarBlips.length})
              </span>
            </span>
          )}
        </div>
      )}
    </section>
  );
};
