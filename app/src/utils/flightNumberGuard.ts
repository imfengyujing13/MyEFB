import { RoutePair } from '../types/efb';

export interface RealWorldFlightConflict {
  flightNo: string;
  airlineZh: string;
  airlineEn: string;
  routeZh: string;
  routeEn: string;
  icaoPair: string;
  preferredAlt?: string;
}

export interface FlightNumberGuardResult {
  flightNo: string;
  kind: 'real_world' | 'local_duplicate';
  realWorld?: RealWorldFlightConflict;
  suggestedAlt?: string;
  duplicateRoute?: {
    id: string;
    city: string;
    destIcao: string;
    hubIcao: string;
  };
}

interface RealWorldRule {
  numbers: string[];
  routeZh: string;
  routeEn: string;
  icaoPair: string;
  preferredAlts?: Record<string, string>;
}

const CX_REAL_WORLD_RULES: RealWorldRule[] = [
  // North America
  {
    numbers: ['CX806', 'CX807'],
    routeZh: '香港–芝加哥',
    routeEn: 'Hong Kong–Chicago',
    icaoPair: 'VHHH–KORD',
    preferredAlts: { CX807: 'CX809', CX806: 'CX808' },
  },
  {
    numbers: ['CX811', 'CX812'],
    routeZh: '香港–波士顿',
    routeEn: 'Hong Kong–Boston',
    icaoPair: 'VHHH–KBOS',
    preferredAlts: { CX811: 'CX817', CX812: 'CX818' },
  },
  {
    numbers: ['CX826', 'CX828', 'CX829'],
    routeZh: '香港–多伦多',
    routeEn: 'Hong Kong–Toronto',
    icaoPair: 'VHHH–CYYZ',
  },
  {
    numbers: ['CX830', 'CX831', 'CX840', 'CX841', 'CX844', 'CX845'],
    routeZh: '香港–纽约',
    routeEn: 'Hong Kong–New York',
    icaoPair: 'VHHH–KJFK',
  },
  {
    numbers: ['CX870', 'CX872', 'CX873', 'CX879'],
    routeZh: '香港–旧金山',
    routeEn: 'Hong Kong–San Francisco',
    icaoPair: 'VHHH–KSFO',
  },
  {
    numbers: ['CX880', 'CX881', 'CX882', 'CX883', 'CX884', 'CX885'],
    routeZh: '香港–洛杉矶',
    routeEn: 'Hong Kong–Los Angeles',
    icaoPair: 'VHHH–KLAX',
  },
  {
    numbers: ['CX810', 'CX865', 'CX888', 'CX889'],
    routeZh: '香港–温哥华',
    routeEn: 'Hong Kong–Vancouver',
    icaoPair: 'VHHH–CYVR',
    preferredAlts: { CX888: 'CX848', CX889: 'CX847' },
  },
  // Europe
  {
    numbers: ['CX250', 'CX251', 'CX252', 'CX253', 'CX254', 'CX255', 'CX257'],
    routeZh: '香港–伦敦希思罗',
    routeEn: 'Hong Kong–London Heathrow',
    icaoPair: 'VHHH–EGLL',
  },
  {
    numbers: ['CX260', 'CX261'],
    routeZh: '香港–巴黎戴高乐',
    routeEn: 'Hong Kong–Paris CDG',
    icaoPair: 'VHHH–LFPG',
  },
  {
    numbers: ['CX270', 'CX271'],
    routeZh: '香港–阿姆斯特丹',
    routeEn: 'Hong Kong–Amsterdam',
    icaoPair: 'VHHH–EHAM',
  },
  {
    numbers: ['CX288', 'CX289'],
    routeZh: '香港–法兰克福',
    routeEn: 'Hong Kong–Frankfurt',
    icaoPair: 'VHHH–EDDF',
  },
  {
    numbers: ['CX233', 'CX234'],
    routeZh: '香港–米兰',
    routeEn: 'Hong Kong–Milan',
    icaoPair: 'VHHH–LIMC',
  },
  {
    numbers: ['CX382', 'CX383'],
    routeZh: '香港–苏黎世',
    routeEn: 'Hong Kong–Zurich',
    icaoPair: 'VHHH–LSZH',
  },
  {
    numbers: ['CX315', 'CX320'],
    routeZh: '香港–马德里',
    routeEn: 'Hong Kong–Madrid',
    icaoPair: 'VHHH–LEMD',
  },
  // Oceania
  {
    numbers: ['CX100', 'CX101', 'CX110', 'CX111', 'CX161', 'CX162'],
    routeZh: '香港–悉尼',
    routeEn: 'Hong Kong–Sydney',
    icaoPair: 'VHHH–YSSY',
  },
  {
    numbers: ['CX104', 'CX105', 'CX134', 'CX135', 'CX163', 'CX178'],
    routeZh: '香港–墨尔本',
    routeEn: 'Hong Kong–Melbourne',
    icaoPair: 'VHHH–YMML',
  },
  {
    numbers: ['CX156', 'CX157'],
    routeZh: '香港–布里斯班',
    routeEn: 'Hong Kong–Brisbane',
    icaoPair: 'VHHH–YBBN',
  },
  {
    numbers: ['CX170', 'CX171'],
    routeZh: '香港–珀斯',
    routeEn: 'Hong Kong–Perth',
    icaoPair: 'VHHH–YPPH',
  },
  {
    numbers: ['CX197', 'CX198'],
    routeZh: '香港–奥克兰',
    routeEn: 'Hong Kong–Auckland',
    icaoPair: 'VHHH–NZAA',
    preferredAlts: { CX197: 'CX195', CX198: 'CX196' },
  },
];

export const REAL_WORLD_CX_BLACKLIST: Record<string, RealWorldFlightConflict> = {};

for (const rule of CX_REAL_WORLD_RULES) {
  for (const num of rule.numbers) {
    REAL_WORLD_CX_BLACKLIST[num] = {
      flightNo: num,
      airlineZh: '国泰',
      airlineEn: 'Cathay Pacific',
      routeZh: rule.routeZh,
      routeEn: rule.routeEn,
      icaoPair: rule.icaoPair,
      preferredAlt: rule.preferredAlts?.[num],
    };
  }
}

export function normalizeFlightNumber(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return '';
  // Normalize Cathay ICAO callsign CPAxxx -> CXxxx for conflict lookup
  const cpaMatch = clean.match(/^CPA0*(\d+)$/);
  if (cpaMatch) {
    return `CX${cpaMatch[1]}`;
  }
  const cxZeroMatch = clean.match(/^CX0+(\d+)$/);
  if (cxZeroMatch) {
    return `CX${cxZeroMatch[1]}`;
  }
  return clean;
}

function suggestAlternativeCxFlightNo(
  conflict: RealWorldFlightConflict,
  usedLocalFlightNos: Set<string>
): string | undefined {
  if (
    conflict.preferredAlt &&
    !REAL_WORLD_CX_BLACKLIST[conflict.preferredAlt] &&
    !usedLocalFlightNos.has(conflict.preferredAlt)
  ) {
    return conflict.preferredAlt;
  }

  const m = conflict.flightNo.match(/^CX(\d+)$/);
  if (!m) return conflict.preferredAlt;
  const num = Number(m[1]);
  const parity = num % 2;
  const blockStart = Math.floor(num / 100) * 100;
  const blockEnd = blockStart + 99;

  for (let delta = 2; delta <= 98; delta += 2) {
    for (const candidateNum of [num + delta, num - delta]) {
      if (candidateNum < Math.max(100, blockStart) || candidateNum > blockEnd) continue;
      if (candidateNum % 2 !== parity) continue;
      const cand = `CX${candidateNum}`;
      if (!REAL_WORLD_CX_BLACKLIST[cand] && !usedLocalFlightNos.has(cand)) {
        return cand;
      }
    }
  }
  return conflict.preferredAlt;
}

/**
 * Checks a flight number against:
 * 1) Built-in real-world mainline conflict blacklist (DEC-007 / UX Principle 15)
 * 2) Local route catalog duplicates
 */
export function checkFlightNumberConflicts(
  rawFlightNo: string,
  existingRoutes: RoutePair[] = [],
  excludeRouteId?: string
): FlightNumberGuardResult[] {
  const normalized = normalizeFlightNumber(rawFlightNo);
  if (!normalized || !/^[A-Z0-9]{2,3}\d{1,4}$/.test(normalized)) {
    return [];
  }

  const results: FlightNumberGuardResult[] = [];
  const usedLocalFlightNos = new Set<string>();
  let localMatch: RoutePair | undefined;

  for (const r of existingRoutes) {
    if (excludeRouteId && r.id === excludeRouteId) continue;
    const outNorm = normalizeFlightNumber(r.outboundFlightNo);
    const inNorm = normalizeFlightNumber(r.inboundFlightNo);
    if (outNorm) usedLocalFlightNos.add(outNorm);
    if (inNorm) usedLocalFlightNos.add(inNorm);
    if (!localMatch && (outNorm === normalized || inNorm === normalized)) {
      localMatch = r;
    }
  }

  const realWorldHit = REAL_WORLD_CX_BLACKLIST[normalized];
  if (realWorldHit) {
    results.push({
      flightNo: normalized,
      kind: 'real_world',
      realWorld: realWorldHit,
      suggestedAlt: suggestAlternativeCxFlightNo(realWorldHit, usedLocalFlightNos),
    });
  }

  if (localMatch) {
    results.push({
      flightNo: normalized,
      kind: 'local_duplicate',
      duplicateRoute: {
        id: localMatch.id,
        city: localMatch.city,
        destIcao: localMatch.destIcao,
        hubIcao: localMatch.hubIcao,
      },
    });
  }

  return results;
}
