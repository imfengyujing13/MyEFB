import { geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { buildCorridorFromCoords, type CorridorId } from './airspaceCorridors';
import { resolveTrackPolyline } from './mapGeometry';

export interface LocalizedRouteMapGeometry {
  centerLon: number;
  centerLat: number;
  isRealTrack: boolean;
  corridorId: CorridorId;
  corridorLabelZh: string;
  corridorLabelEn: string;
  isBypass: boolean;
  initialBearingDeg: number;
  projection: ReturnType<typeof geoNaturalEarth1>;
  pathGenerator: ReturnType<typeof geoPath>;
  routePathD: string;
  originScreen: [number, number] | null;
  destScreen: [number, number] | null;
  waypointScreens: Array<{ coord: [number, number]; screen: [number, number] }>;
  polylineCoords: [number, number][];
}

function computeInitialBearingDeg(from: [number, number], to: [number, number]): number {
  const rad = Math.PI / 180;
  const lat1 = from[1] * rad;
  const lat2 = to[1] * rad;
  const dLon = (to[0] - from[0]) * rad;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return Number.isFinite(brng) ? Math.round(brng) : 0;
}

/**
 * Computes a localized, antimeridian-safe & polar-safe 2D map projection centered on the
 * spherical midpoint of `originCoord -> destCoord` (`projection.rotate([-midLon, 0])`)
 * and fitted with generous geographic margins so surrounding coastlines stay clearly visible.
 */
export function buildLocalizedRouteMapGeometry(params: {
  originCoord: [number, number];
  destCoord: [number, number];
  trackPoints?: [number, number][];
  avoidRussianAirspace?: boolean;
  width?: number;
  height?: number;
  padding?: number;
}): LocalizedRouteMapGeometry {
  const {
    originCoord,
    destCoord,
    trackPoints,
    avoidRussianAirspace = true,
    width = 640,
    height = 300,
    padding = 42,
  } = params;

  const isRealTrack = Boolean(trackPoints && trackPoints.length >= 2);
  const corridor = buildCorridorFromCoords(originCoord, destCoord, {
    avoidRussianAirspace,
    steps: 52,
  });

  // Never alter user-imported real SimBrief/.fpl/.pln trackPoints; otherwise use realistic airspace corridor
  const curveCoords: [number, number][] = isRealTrack
    ? resolveTrackPolyline(originCoord, destCoord, trackPoints, false) || corridor.waypoints
    : corridor.waypoints;

  // Midpoint along the actual corridor/track prevents antimeridian (±180°) tearing and frames bypass arcs naturally
  const midPoint = curveCoords[Math.floor(curveCoords.length / 2)] || originCoord;
  const centerLon = Number.isFinite(midPoint[0]) ? midPoint[0] : 0;
  const centerLat = Number.isFinite(midPoint[1]) ? midPoint[1] : 0;

  // Build bounding MultiPoint including a gentle geographic halo so short legs keep map context
  const haloPoints: [number, number][] = [...curveCoords];
  const haloDeg = 4.5;
  for (const pt of [originCoord, destCoord]) {
    const clampLat = (v: number) => Math.max(-83, Math.min(83, v));
    const wrapLon = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
    haloPoints.push([wrapLon(pt[0] - haloDeg), clampLat(pt[1] - haloDeg * 0.7)]);
    haloPoints.push([wrapLon(pt[0] + haloDeg), clampLat(pt[1] + haloDeg * 0.7)]);
  }

  const fitTarget: GeoPermissibleObjects = {
    type: 'MultiPoint',
    coordinates: haloPoints,
  };

  const projection = geoNaturalEarth1().rotate([-centerLon, 0]);
  projection.fitExtent(
    [
      [padding, padding],
      [width - padding, height - padding],
    ],
    fitTarget
  );

  const pathGenerator = geoPath(projection);
  const routeLineGeo: GeoPermissibleObjects = {
    type: 'LineString',
    coordinates: curveCoords,
  };
  const routePathD = pathGenerator(routeLineGeo) || '';

  const rawOrig = projection(originCoord);
  const rawDest = projection(destCoord);
  const originScreen: [number, number] | null =
    rawOrig && Number.isFinite(rawOrig[0]) && Number.isFinite(rawOrig[1])
      ? [rawOrig[0], rawOrig[1]]
      : null;
  const destScreen: [number, number] | null =
    rawDest && Number.isFinite(rawDest[0]) && Number.isFinite(rawDest[1])
      ? [rawDest[0], rawDest[1]]
      : null;

  // Select ~5–8 evenly spaced intermediate nodes for clean visual waypoint markers
  const waypointScreens: Array<{ coord: [number, number]; screen: [number, number] }> = [];
  if (curveCoords.length > 4) {
    const targetDots = isRealTrack ? Math.min(10, Math.max(4, curveCoords.length - 2)) : 5;
    for (let k = 1; k <= targetDots; k += 1) {
      const idx = Math.round((k * (curveCoords.length - 1)) / (targetDots + 1));
      if (idx <= 0 || idx >= curveCoords.length - 1) continue;
      const coord = curveCoords[idx];
      const sc = projection(coord);
      if (sc && Number.isFinite(sc[0]) && Number.isFinite(sc[1])) {
        waypointScreens.push({ coord, screen: [sc[0], sc[1]] });
      }
    }
  }

  return {
    centerLon,
    centerLat,
    isRealTrack,
    corridorId: corridor.corridorId,
    corridorLabelZh: corridor.corridorLabelZh,
    corridorLabelEn: corridor.corridorLabelEn,
    isBypass: corridor.isBypass,
    initialBearingDeg: computeInitialBearingDeg(originCoord, curveCoords[Math.min(4, curveCoords.length - 1)] || destCoord),
    projection,
    pathGenerator,
    routePathD,
    originScreen,
    destScreen,
    waypointScreens,
    polylineCoords: curveCoords,
  };
}

export interface LocalizedAirportMapGeometry {
  centerLon: number;
  centerLat: number;
  projection: ReturnType<typeof geoNaturalEarth1>;
  pathGenerator: ReturnType<typeof geoPath>;
  airportScreen: [number, number] | null;
}

/**
 * Computes a localized 2D map projection centered around a single parked airport coordinate
 * so surrounding regional coastlines are cleanly visible in the Airframe Dossier modal.
 */
export function buildLocalizedAirportMapGeometry(params: {
  airportCoord: [number, number];
  width?: number;
  height?: number;
  padding?: number;
  haloDeg?: number;
}): LocalizedAirportMapGeometry {
  const {
    airportCoord,
    width = 640,
    height = 240,
    padding = 28,
    haloDeg = 9.5,
  } = params;

  const centerLon = Number.isFinite(airportCoord[0]) ? airportCoord[0] : 113.9146;
  const centerLat = Number.isFinite(airportCoord[1]) ? airportCoord[1] : 22.3089;
  const clampLat = (v: number) => Math.max(-83, Math.min(83, v));
  const wrapLon = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;

  const fitTarget: GeoPermissibleObjects = {
    type: 'MultiPoint',
    coordinates: [
      [centerLon, centerLat],
      [wrapLon(centerLon - haloDeg * 1.4), clampLat(centerLat - haloDeg * 0.75)],
      [wrapLon(centerLon + haloDeg * 1.4), clampLat(centerLat + haloDeg * 0.75)],
      [wrapLon(centerLon - haloDeg * 1.4), clampLat(centerLat + haloDeg * 0.75)],
      [wrapLon(centerLon + haloDeg * 1.4), clampLat(centerLat - haloDeg * 0.75)],
    ],
  };

  const projection = geoNaturalEarth1().rotate([-centerLon, 0]);
  projection.fitExtent(
    [
      [padding, padding],
      [width - padding, height - padding],
    ],
    fitTarget
  );

  const pathGenerator = geoPath(projection);
  const rawPt = projection([centerLon, centerLat]);
  const airportScreen: [number, number] | null =
    rawPt && Number.isFinite(rawPt[0]) && Number.isFinite(rawPt[1])
      ? [rawPt[0], rawPt[1]]
      : null;

  return {
    centerLon,
    centerLat,
    projection,
    pathGenerator,
    airportScreen,
  };
}
