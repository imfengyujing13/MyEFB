type Vec3 = [number, number, number];

export function lonLatToVec([lon, lat]: [number, number]): Vec3 {
  const lam = (lon * Math.PI) / 180;
  const phi = (lat * Math.PI) / 180;
  const c = Math.cos(phi);
  return [c * Math.cos(lam), c * Math.sin(lam), Math.sin(phi)];
}

export function vecToLonLat([x, y, z]: Vec3): [number, number] {
  const lon = (Math.atan2(y, x) * 180) / Math.PI;
  const lat = (Math.asin(Math.max(-1, Math.min(1, z))) * 180) / Math.PI;
  return [lon, lat];
}

function normalizeVec([x, y, z]: Vec3): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

export function slerpVec(u: Vec3, v: Vec3, t: number): Vec3 {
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
export function buildDirectedSphericalCoords(
  from: [number, number],
  to: [number, number],
  steps = 48
): [number, number][] {
  const u = lonLatToVec(from);
  const v = lonLatToVec(to);
  const dot = Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]));
  const omega = Math.acos(dot);

  if (omega < 1e-5) return [from, to];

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
export function sampleAndSplitPolyline(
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

  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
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
export function computeSafeHeadingDeg(
  currPt: [number, number],
  beforePt: [number, number] | null,
  afterPt: [number, number] | null
): number {
  const MAX_EDGE_JUMP = 120;
  const validNext =
    afterPt !== null &&
    Number.isFinite(afterPt[0]) &&
    Number.isFinite(afterPt[1]) &&
    Math.hypot(afterPt[0] - currPt[0], afterPt[1] - currPt[1]) > 0.05 &&
    Math.hypot(afterPt[0] - currPt[0], afterPt[1] - currPt[1]) < MAX_EDGE_JUMP;
  const validPrev =
    beforePt !== null &&
    Number.isFinite(beforePt[0]) &&
    Number.isFinite(beforePt[1]) &&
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

  const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  return Number.isFinite(deg) ? deg : 90;
}

/**
 * Anchors a trackPoint sequence to departure & arrival coordinates, or falls back to
 * directed spherical great-circle interpolation (fully antimeridian-safe).
 */
export function resolveTrackPolyline(
  depCoord: [number, number] | null,
  arrCoord: [number, number] | null,
  trackPoints?: [number, number][],
  useDirectedOffset = true
): [number, number][] | null {
  if (trackPoints && trackPoints.length >= 2) {
    const validPts = trackPoints.filter(
      (pt) =>
        Array.isArray(pt) &&
        pt.length >= 2 &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1])
    );
    if (validPts.length >= 2) {
      const pts = [...validPts];
      if (depCoord) {
        const first = pts[0];
        if (Math.hypot(first[0] - depCoord[0], first[1] - depCoord[1]) > 0.35) {
          pts.unshift(depCoord);
        }
      }
      if (arrCoord) {
        const last = pts[pts.length - 1];
        if (Math.hypot(last[0] - arrCoord[0], last[1] - arrCoord[1]) > 0.35) {
          pts.push(arrCoord);
        }
      }
      return pts;
    }
  }
  if (!depCoord || !arrCoord) return null;
  return useDirectedOffset
    ? buildDirectedSphericalCoords(depCoord, arrCoord, 48)
    : [depCoord, arrCoord];
}
