import { RoutePair } from '../types/efb';

export interface RealWorldFlightConflict {
  flightNo: string;
  airlineZh: string;
  airlineEn: string;
  routeZh: string;
  routeEn: string;
  icaoPair: string;
  preferredAlt?: string;
  /** Some legacy built-in seed routes (e.g. LGAV CX367/368, EKCH CX408) are grandfathered in SEED_ROUTES */
  approvedLegacySeedDest?: string;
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
  approvedLegacySeedDests?: Record<string, string>;
}

const CX_REAL_WORLD_RULES: RealWorldRule[] = [
  // Mainland China (Beijing / Shanghai / Major Domestic Hubs)
  {
    numbers: ['CX330', 'CX331', 'CX332', 'CX334', 'CX335', 'CX346', 'CX347', 'CX390', 'CX391'],
    routeZh: '香港–北京首都',
    routeEn: 'Hong Kong–Beijing Capital',
    icaoPair: 'VHHH–ZBAA',
  },
  {
    numbers: ['CX360', 'CX364', 'CX365', 'CX367', 'CX368', 'CX369', 'CX380'],
    routeZh: '香港–上海浦东',
    routeEn: 'Hong Kong–Shanghai Pudong',
    icaoPair: 'VHHH–ZSPD',
    approvedLegacySeedDests: { CX367: 'LGAV', CX368: 'LGAV' },
  },
  {
    numbers: ['CX990', 'CX991'],
    routeZh: '香港–福州/内地干线',
    routeEn: 'Hong Kong–Mainland China Trunk',
    icaoPair: 'VHHH–ZSFZ',
  },
  // Taiwan / Japan / Korea
  {
    numbers: ['CX400', 'CX402', 'CX406', 'CX408', 'CX450', 'CX464', 'CX466', 'CX494', 'CX495'],
    routeZh: '香港–台北桃园',
    routeEn: 'Hong Kong–Taipei Taoyuan',
    icaoPair: 'VHHH–RCTP',
    approvedLegacySeedDests: { CX408: 'EKCH' },
  },
  {
    numbers: ['CX410'],
    routeZh: '香港–首尔仁川',
    routeEn: 'Hong Kong–Seoul Incheon',
    icaoPair: 'VHHH–RKSI',
  },
  {
    numbers: ['CX500', 'CX504', 'CX520', 'CX542', 'CX548', 'CX549'],
    routeZh: '香港–东京成田/羽田',
    routeEn: 'Hong Kong–Tokyo Narita/Haneda',
    icaoPair: 'VHHH–RJAA/RJTT',
  },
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
      approvedLegacySeedDest: rule.approvedLegacySeedDests?.[num],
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

export interface SafeFlightPair {
  outboundFlightNo: string;
  inboundFlightNo: string;
}

function getRegionalNumericRanges(region: string, isCargo = false): Array<[number, number]> {
  if (isCargo || region === 'CARGO' || region === '货运') {
    return [
      [2001, 2099],
      [2101, 2199],
      [2201, 2299],
    ];
  }
  switch (region) {
    case '大洋洲':
      return [
        [115, 199],
        [107, 113],
      ];
    case '中国大陆':
    case '大中华':
      return [
        [911, 987],
        [301, 313],
        [901, 909],
      ];
    case '欧洲':
      return [
        [201, 297],
        [301, 399],
      ];
    case '日韩':
    case '日韩港台':
      return [
        [481, 493],
        [501, 597],
        [411, 479],
      ];
    case '东南亚':
      return [
        [601, 729],
        [751, 797],
      ];
    case '非洲':
    case '中东':
    case '中东/非洲':
      return [
        [731, 797],
        [701, 729],
      ];
    case '北美':
    case '南美':
    case '拉美/南美':
      return [
        [801, 897],
        [813, 869],
      ];
    default:
      return [
        [301, 399],
        [601, 699],
        [901, 987],
      ];
  }
}

function simpleHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Allocates a strictly odd-outbound / even-inbound round-trip flight number pair
 * following airline regional numbering conventions, guaranteed to avoid:
 * 1) Every real-world mainline blacklist entry (REAL_WORLD_CX_BLACKLIST)
 * 2) Every flight number in `existingRoutes`
 * 3) Any extra reserved flight numbers passed in `extraUsed`
 */
export function suggestSafeFlightPair(
  airlinePrefix: string,
  region: string,
  existingRoutes: RoutePair[] = [],
  options?: {
    isCargo?: boolean;
    seedKey?: string;
    extraUsed?: Iterable<string>;
  }
): SafeFlightPair {
  const cleanPrefix = (airlinePrefix || 'CX').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'CX';
  const normalizedPrefix = cleanPrefix === 'CPA' ? 'CX' : cleanPrefix;

  const usedSet = new Set<string>();
  for (const r of existingRoutes) {
    const outNorm = normalizeFlightNumber(r.outboundFlightNo);
    const inNorm = normalizeFlightNumber(r.inboundFlightNo);
    if (outNorm) usedSet.add(outNorm);
    if (inNorm) usedSet.add(inNorm);
  }
  if (options?.extraUsed) {
    for (const item of options.extraUsed) {
      const norm = normalizeFlightNumber(item);
      if (norm) usedSet.add(norm);
    }
  }

  const ranges = getRegionalNumericRanges(region, Boolean(options?.isCargo));
  const candidates: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const firstOdd = start % 2 === 1 ? start : start + 1;
    for (let outNum = firstOdd; outNum + 1 <= end; outNum += 2) {
      candidates.push([outNum, outNum + 1]);
    }
  }

  const offset =
    options?.seedKey && candidates.length > 0 ? simpleHash(options.seedKey) % candidates.length : 0;

  for (let i = 0; i < candidates.length; i += 1) {
    const [outNum, inNum] = candidates[(offset + i) % candidates.length];
    const outStr = `${normalizedPrefix}${outNum}`;
    const inStr = `${normalizedPrefix}${inNum}`;
    if (usedSet.has(outStr) || usedSet.has(inStr)) continue;
    if (normalizedPrefix === 'CX') {
      if (REAL_WORLD_CX_BLACKLIST[outStr] || REAL_WORLD_CX_BLACKLIST[inStr]) continue;
    }
    return {
      outboundFlightNo: outStr,
      inboundFlightNo: inStr,
    };
  }

  // Absolute fallback in 29xx non-conflict band
  for (let outNum = 2901; outNum < 2999; outNum += 2) {
    const outStr = `${normalizedPrefix}${outNum}`;
    const inStr = `${normalizedPrefix}${outNum + 1}`;
    if (!usedSet.has(outStr) && !usedSet.has(inStr)) {
      return { outboundFlightNo: outStr, inboundFlightNo: inStr };
    }
  }
  return { outboundFlightNo: `${normalizedPrefix}2991`, inboundFlightNo: `${normalizedPrefix}2992` };
}
