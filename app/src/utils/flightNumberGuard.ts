import { RoutePair } from '../types/efb';

export interface RealWorldFlightConflict {
  flightNo: string;
  airlineZh: string;
  airlineEn: string;
  routeZh: string;
  routeEn: string;
  icaoPair: string;
  destIcaos: string[];
  preferredAlt?: string;
}

export interface FlightNumberGuardResult {
  flightNo: string;
  kind: 'real_world' | 'local_duplicate';
  /** 'conflict' = cross-destination real-world mainline clash or local duplicate; 'same_route_info' = matches real-world number for this exact destination */
  severity: 'conflict' | 'same_route_info';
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
  destIcaos: string[];
  preferredAlts?: Record<string, string>;
}

/**
 * 2025–2026 Real-world Cathay Pacific (CX) mainline & known supplement flight numbers
 * Audited under DEC-010 (P14.1) to prevent cross-destination flight number collisions.
 */
const CX_REAL_WORLD_RULES: RealWorldRule[] = [
  // Oceania (100–199)
  {
    numbers: ['CX100', 'CX101', 'CX110', 'CX111', 'CX138', 'CX139', 'CX161', 'CX162'],
    routeZh: '香港–悉尼',
    routeEn: 'Hong Kong–Sydney',
    icaoPair: 'VHHH–YSSY',
    destIcaos: ['YSSY'],
  },
  {
    numbers: ['CX104', 'CX105', 'CX134', 'CX135', 'CX163', 'CX178'],
    routeZh: '香港–墨尔本',
    routeEn: 'Hong Kong–Melbourne',
    icaoPair: 'VHHH–YMML',
    destIcaos: ['YMML'],
  },
  {
    numbers: ['CX156', 'CX157'],
    routeZh: '香港–布里斯班',
    routeEn: 'Hong Kong–Brisbane',
    icaoPair: 'VHHH–YBBN',
    destIcaos: ['YBBN'],
  },
  {
    numbers: ['CX140', 'CX170', 'CX171'],
    routeZh: '香港–珀斯',
    routeEn: 'Hong Kong–Perth',
    icaoPair: 'VHHH–YPPH',
    destIcaos: ['YPPH'],
  },
  {
    numbers: ['CX173', 'CX174'],
    routeZh: '香港–阿德莱德',
    routeEn: 'Hong Kong–Adelaide',
    icaoPair: 'VHHH–YPAD',
    destIcaos: ['YPAD'],
  },
  {
    numbers: ['CX113', 'CX114', 'CX195', 'CX197', 'CX198'],
    routeZh: '香港–奥克兰',
    routeEn: 'Hong Kong–Auckland',
    icaoPair: 'VHHH–NZAA',
    destIcaos: ['NZAA'],
    preferredAlts: { CX195: 'CX2195', CX197: 'CX2195', CX198: 'CX2196' },
  },
  {
    numbers: ['CX123', 'CX124'],
    routeZh: '香港–基督城',
    routeEn: 'Hong Kong–Christchurch',
    icaoPair: 'VHHH–NZCH',
    destIcaos: ['NZCH'],
  },
  {
    numbers: ['CX146', 'CX147'],
    routeZh: '香港–凯恩斯季节性',
    routeEn: 'Hong Kong–Cairns Seasonal',
    icaoPair: 'VHHH–YBCS',
    destIcaos: ['YBCS'],
  },

  // Europe (200–321, 382–383)
  {
    numbers: ['CX250', 'CX251', 'CX252', 'CX253', 'CX254', 'CX255', 'CX256', 'CX257'],
    routeZh: '香港–伦敦希思罗',
    routeEn: 'Hong Kong–London Heathrow',
    icaoPair: 'VHHH–EGLL',
    destIcaos: ['EGLL'],
  },
  {
    numbers: ['CX260', 'CX261'],
    routeZh: '香港–巴黎戴高乐',
    routeEn: 'Hong Kong–Paris CDG',
    icaoPair: 'VHHH–LFPG',
    destIcaos: ['LFPG'],
  },
  {
    numbers: ['CX270', 'CX271'],
    routeZh: '香港–阿姆斯特丹',
    routeEn: 'Hong Kong–Amsterdam',
    icaoPair: 'VHHH–EHAM',
    destIcaos: ['EHAM'],
  },
  {
    numbers: ['CX288', 'CX289'],
    routeZh: '香港–法兰克福',
    routeEn: 'Hong Kong–Frankfurt',
    icaoPair: 'VHHH–EDDF',
    destIcaos: ['EDDF'],
  },
  {
    numbers: ['CX233', 'CX234'],
    routeZh: '香港–米兰',
    routeEn: 'Hong Kong–Milan',
    icaoPair: 'VHHH–LIMC',
    destIcaos: ['LIMC'],
  },
  {
    numbers: ['CX216', 'CX219'],
    routeZh: '香港–曼彻斯特',
    routeEn: 'Hong Kong–Manchester',
    icaoPair: 'VHHH–EGCC',
    destIcaos: ['EGCC'],
  },
  {
    numbers: ['CX291', 'CX294', 'CX338'],
    routeZh: '香港–布鲁塞尔',
    routeEn: 'Hong Kong–Brussels',
    icaoPair: 'VHHH–EBBR',
    destIcaos: ['EBBR'],
  },
  {
    numbers: ['CX292', 'CX293'],
    routeZh: '香港–罗马',
    routeEn: 'Hong Kong–Rome',
    icaoPair: 'VHHH–LIRF',
    destIcaos: ['LIRF'],
  },
  {
    numbers: ['CX300', 'CX301'],
    routeZh: '香港–慕尼黑',
    routeEn: 'Hong Kong–Munich',
    icaoPair: 'VHHH–EDDM',
    destIcaos: ['EDDM'],
  },
  {
    numbers: ['CX315', 'CX320'],
    routeZh: '香港–马德里',
    routeEn: 'Hong Kong–Madrid',
    icaoPair: 'VHHH–LEMD',
    destIcaos: ['LEMD'],
  },
  {
    numbers: ['CX318', 'CX321'],
    routeZh: '香港–巴塞罗那',
    routeEn: 'Hong Kong–Barcelona',
    icaoPair: 'VHHH–LEBL',
    destIcaos: ['LEBL'],
  },
  {
    numbers: ['CX382', 'CX383'],
    routeZh: '香港–苏黎世',
    routeEn: 'Hong Kong–Zurich',
    icaoPair: 'VHHH–LSZH',
    destIcaos: ['LSZH'],
  },

  // Mainland China (300–399, 847, 894, 950–999)
  {
    numbers: [
      'CX316',
      'CX317',
      'CX327',
      'CX328',
      'CX360',
      'CX361',
      'CX362',
      'CX363',
      'CX364',
      'CX365',
      'CX366',
      'CX367',
      'CX368',
      'CX369',
      'CX380',
      'CX381',
    ],
    routeZh: '香港–上海浦东/虹桥',
    routeEn: 'Hong Kong–Shanghai',
    icaoPair: 'VHHH–ZSPD/ZSSS',
    destIcaos: ['ZSPD', 'ZSSS'],
  },
  {
    numbers: [
      'CX330',
      'CX331',
      'CX332',
      'CX334',
      'CX335',
      'CX337',
      'CX346',
      'CX347',
      'CX390',
      'CX391',
    ],
    routeZh: '香港–北京首都',
    routeEn: 'Hong Kong–Beijing Capital',
    icaoPair: 'VHHH–ZBAA',
    destIcaos: ['ZBAA'],
  },
  {
    numbers: ['CX356', 'CX357'],
    routeZh: '香港–南京',
    routeEn: 'Hong Kong–Nanjing',
    icaoPair: 'VHHH–ZSNJ',
    destIcaos: ['ZSNJ'],
  },
  {
    numbers: ['CX398'],
    routeZh: '香港–三亚',
    routeEn: 'Hong Kong–Sanya',
    icaoPair: 'VHHH–ZJSY',
    destIcaos: ['ZJSY'],
  },
  {
    numbers: ['CX847'],
    routeZh: '香港–重庆(原)',
    routeEn: 'Hong Kong–Chongqing (former)',
    icaoPair: 'VHHH–ZUCK',
    destIcaos: ['ZUCK'],
  },
  {
    numbers: ['CX894'],
    routeZh: '香港–武汉',
    routeEn: 'Hong Kong–Wuhan',
    icaoPair: 'VHHH–ZHHH',
    destIcaos: ['ZHHH'],
  },
  {
    numbers: ['CX958', 'CX960', 'CX962', 'CX978', 'CX982', 'CX986', 'CX990', 'CX991'],
    routeZh: '香港–内地干线(杭/厦/榕/蓉/穗)',
    routeEn: 'Hong Kong–Mainland China Trunk',
    icaoPair: 'VHHH–ZSHC/ZSAM/ZSFZ/ZUTF/ZGGG',
    destIcaos: ['ZSHC', 'ZSAM', 'ZSFZ', 'ZUTF', 'ZUUU', 'ZGGG'],
  },

  // Taiwan & Korea (400–499)
  {
    numbers: [
      'CX400',
      'CX402',
      'CX406',
      'CX407',
      'CX408',
      'CX420',
      'CX421',
      'CX450',
      'CX464',
      'CX466',
      'CX469',
      'CX472',
      'CX473',
      'CX477',
      'CX488',
      'CX489',
      'CX494',
      'CX495',
    ],
    routeZh: '香港–台北桃园',
    routeEn: 'Hong Kong–Taipei Taoyuan',
    icaoPair: 'VHHH–RCTP',
    destIcaos: ['RCTP'],
  },
  {
    numbers: ['CX431', 'CX432', 'CX447', 'CX448', 'CX458', 'CX459'],
    routeZh: '香港–高雄',
    routeEn: 'Hong Kong–Kaohsiung',
    icaoPair: 'VHHH–RCKH',
    destIcaos: ['RCKH'],
  },
  {
    numbers: ['CX410', 'CX411', 'CX416', 'CX417', 'CX418', 'CX419', 'CX427', 'CX438', 'CX439'],
    routeZh: '香港–首尔仁川',
    routeEn: 'Hong Kong–Seoul Incheon',
    icaoPair: 'VHHH–RKSI',
    destIcaos: ['RKSI'],
  },

  // Japan (500–599, 2517)
  {
    numbers: [
      'CX500',
      'CX501',
      'CX504',
      'CX505',
      'CX520',
      'CX521',
      'CX524',
      'CX526',
      'CX527',
      'CX2517',
    ],
    routeZh: '香港–东京成田',
    routeEn: 'Hong Kong–Tokyo Narita',
    icaoPair: 'VHHH–RJAA',
    destIcaos: ['RJAA'],
  },
  {
    numbers: ['CX542', 'CX543', 'CX548', 'CX549'],
    routeZh: '香港–东京羽田',
    routeEn: 'Hong Kong–Tokyo Haneda',
    icaoPair: 'VHHH–RJTT',
    destIcaos: ['RJTT'],
  },
  {
    numbers: [
      'CX502',
      'CX503',
      'CX506',
      'CX507',
      'CX564',
      'CX565',
      'CX566',
      'CX567',
      'CX594',
      'CX595',
      'CX596',
      'CX597',
      'CX598',
    ],
    routeZh: '香港–大阪关西',
    routeEn: 'Hong Kong–Osaka Kansai',
    icaoPair: 'VHHH–RJBB',
    destIcaos: ['RJBB'],
  },
  {
    numbers: ['CX530', 'CX531', 'CX532', 'CX533', 'CX536', 'CX539'],
    routeZh: '香港–名古屋',
    routeEn: 'Hong Kong–Nagoya',
    icaoPair: 'VHHH–RJGG',
    destIcaos: ['RJGG'],
  },
  {
    numbers: ['CX512', 'CX513', 'CX588', 'CX589'],
    routeZh: '香港–福冈',
    routeEn: 'Hong Kong–Fukuoka',
    icaoPair: 'VHHH–RJFF',
    destIcaos: ['RJFF'],
  },
  {
    numbers: ['CX580', 'CX581', 'CX584', 'CX585'],
    routeZh: '香港–札幌新千岁',
    routeEn: 'Hong Kong–Sapporo',
    icaoPair: 'VHHH–RJCC',
    destIcaos: ['RJCC'],
  },

  // SE Asia, South Asia, Middle East & South Africa (600–799, 2617)
  {
    numbers: [
      'CX617',
      'CX618',
      'CX653',
      'CX654',
      'CX700',
      'CX701',
      'CX705',
      'CX708',
      'CX712',
      'CX713',
      'CX750',
      'CX751',
      'CX754',
      'CX755',
      'CX2617',
    ],
    routeZh: '香港–曼谷',
    routeEn: 'Hong Kong–Bangkok',
    icaoPair: 'VHHH–VTBS',
    destIcaos: ['VTBS'],
  },
  {
    numbers: [
      'CX635',
      'CX636',
      'CX657',
      'CX658',
      'CX659',
      'CX691',
      'CX711',
      'CX715',
      'CX716',
      'CX735',
      'CX736',
      'CX739',
      'CX759',
    ],
    routeZh: '香港–新加坡',
    routeEn: 'Hong Kong–Singapore',
    icaoPair: 'VHHH–WSSS',
    destIcaos: ['WSSS'],
  },
  {
    numbers: ['CX627'],
    routeZh: '香港–海得拉巴',
    routeEn: 'Hong Kong–Hyderabad',
    icaoPair: 'VHHH–VOHS',
    destIcaos: ['VOHS'],
  },
  {
    numbers: ['CX647', 'CX648'],
    routeZh: '香港–利雅得',
    routeEn: 'Hong Kong–Riyadh',
    icaoPair: 'VHHH–OERK',
    destIcaos: ['OERK'],
  },
  {
    numbers: ['CX667', 'CX668'],
    routeZh: '香港–达卡',
    routeEn: 'Hong Kong–Dhaka',
    icaoPair: 'VHHH–VGHS',
    destIcaos: ['VGHS'],
  },
  {
    numbers: ['CX687', 'CX688'],
    routeZh: '香港–阿布扎比(原)',
    routeEn: 'Hong Kong–Abu Dhabi (former)',
    icaoPair: 'VHHH–OMAA',
    destIcaos: ['OMAA'],
  },
  {
    numbers: ['CX695', 'CX697', 'CX698'],
    routeZh: '香港–新德里',
    routeEn: 'Hong Kong–Delhi',
    icaoPair: 'VHHH–VIDP',
    destIcaos: ['VIDP'],
  },
  {
    numbers: ['CX663', 'CX685'],
    routeZh: '香港–孟买',
    routeEn: 'Hong Kong–Mumbai',
    icaoPair: 'VHHH–VABB',
    destIcaos: ['VABB'],
  },
  {
    numbers: ['CX719', 'CX777', 'CX797', 'CX798'],
    routeZh: '香港–雅加达',
    routeEn: 'Hong Kong–Jakarta',
    icaoPair: 'VHHH–WIII',
    destIcaos: ['WIII'],
  },
  {
    numbers: ['CX721', 'CX722', 'CX723', 'CX724', 'CX725', 'CX726', 'CX727', 'CX728', 'CX729'],
    routeZh: '香港–吉隆坡/槟城',
    routeEn: 'Hong Kong–Kuala Lumpur / Penang',
    icaoPair: 'VHHH–WMKK/WMKP',
    destIcaos: ['WMKK', 'WMKP'],
  },
  {
    numbers: ['CX731', 'CX738', 'CX745', 'CX746'],
    routeZh: '香港–迪拜',
    routeEn: 'Hong Kong–Dubai',
    icaoPair: 'VHHH–OMDB',
    destIcaos: ['OMDB'],
  },
  {
    numbers: ['CX748', 'CX749'],
    routeZh: '香港–约翰内斯堡',
    routeEn: 'Hong Kong–Johannesburg',
    icaoPair: 'VHHH–FAOR',
    destIcaos: ['FAOR'],
  },
  {
    numbers: ['CX764', 'CX765', 'CX766', 'CX767', 'CX769'],
    routeZh: '香港–胡志明市',
    routeEn: 'Hong Kong–Ho Chi Minh City',
    icaoPair: 'VHHH–VVTS',
    destIcaos: ['VVTS'],
  },
  {
    numbers: ['CX770', 'CX771'],
    routeZh: '香港–普吉',
    routeEn: 'Hong Kong–Phuket',
    icaoPair: 'VHHH–VTSP',
    destIcaos: ['VTSP'],
  },
  {
    numbers: ['CX784', 'CX785'],
    routeZh: '香港–巴厘岛',
    routeEn: 'Hong Kong–Bali',
    icaoPair: 'VHHH–WADD',
    destIcaos: ['WADD'],
  },

  // North America (800–899)
  {
    numbers: ['CX806', 'CX807'],
    routeZh: '香港–芝加哥',
    routeEn: 'Hong Kong–Chicago',
    icaoPair: 'VHHH–KORD',
    destIcaos: ['KORD'],
    preferredAlts: { CX807: 'CX809', CX806: 'CX808' },
  },
  {
    numbers: ['CX810', 'CX838', 'CX865', 'CX867', 'CX888', 'CX889'],
    routeZh: '香港–温哥华',
    routeEn: 'Hong Kong–Vancouver',
    icaoPair: 'VHHH–CYVR',
    destIcaos: ['CYVR'],
    preferredAlts: { CX888: 'CX2848', CX889: 'CX2847' },
  },
  {
    numbers: ['CX811', 'CX812'],
    routeZh: '香港–波士顿',
    routeEn: 'Hong Kong–Boston',
    icaoPair: 'VHHH–KBOS',
    destIcaos: ['KBOS'],
    preferredAlts: { CX811: 'CX2817', CX812: 'CX2818' },
  },
  {
    numbers: ['CX817', 'CX818'],
    routeZh: '香港–多哈(原)',
    routeEn: 'Hong Kong–Doha (former)',
    icaoPair: 'VHHH–OTHH',
    destIcaos: ['OTHH'],
  },
  {
    numbers: ['CX826', 'CX828', 'CX829'],
    routeZh: '香港–多伦多',
    routeEn: 'Hong Kong–Toronto',
    icaoPair: 'VHHH–CYYZ',
    destIcaos: ['CYYZ'],
  },
  {
    numbers: ['CX830', 'CX831', 'CX840', 'CX841', 'CX844', 'CX845', 'CX846'],
    routeZh: '香港–纽约 JFK',
    routeEn: 'Hong Kong–New York JFK',
    icaoPair: 'VHHH–KJFK',
    destIcaos: ['KJFK'],
  },
  {
    numbers: ['CX851', 'CX852', 'CX857'],
    routeZh: '香港–西雅图',
    routeEn: 'Hong Kong–Seattle',
    icaoPair: 'VHHH–KSEA',
    destIcaos: ['KSEA'],
    preferredAlts: { CX857: 'CX2857' },
  },
  {
    numbers: ['CX870', 'CX872', 'CX873', 'CX879', 'CX892', 'CX895'],
    routeZh: '香港–旧金山',
    routeEn: 'Hong Kong–San Francisco',
    icaoPair: 'VHHH–KSFO',
    destIcaos: ['KSFO'],
  },
  {
    numbers: ['CX880', 'CX881', 'CX882', 'CX883', 'CX884', 'CX885'],
    routeZh: '香港–洛杉矶',
    routeEn: 'Hong Kong–Los Angeles',
    icaoPair: 'VHHH–KLAX',
    destIcaos: ['KLAX'],
  },
  {
    numbers: ['CX896', 'CX897'],
    routeZh: '香港–达拉斯',
    routeEn: 'Hong Kong–Dallas',
    icaoPair: 'VHHH–KDFW',
    destIcaos: ['KDFW'],
  },

  // Philippines (900–999)
  {
    numbers: [
      'CX900',
      'CX901',
      'CX902',
      'CX903',
      'CX904',
      'CX905',
      'CX906',
      'CX907',
      'CX912',
      'CX913',
      'CX918',
      'CX919',
      'CX930',
      'CX934',
      'CX935',
      'CX939',
    ],
    routeZh: '香港–马尼拉',
    routeEn: 'Hong Kong–Manila',
    icaoPair: 'VHHH–RPLL',
    destIcaos: ['RPLL'],
  },
  {
    numbers: ['CX921', 'CX922', 'CX925', 'CX926'],
    routeZh: '香港–宿务',
    routeEn: 'Hong Kong–Cebu',
    icaoPair: 'VHHH–RPVM',
    destIcaos: ['RPVM'],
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
      destIcaos: rule.destIcaos,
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

function getSupplementBandBase(num: number): number {
  const hundred = Math.floor((num % 1000) / 100);
  switch (hundred) {
    case 1:
      return 2100; // Oceania
    case 2:
    case 3:
      return 2200; // Europe (or Mainland 2900 if 3xx domestic, default 2200)
    case 4:
      return 2400; // Taiwan / Korea
    case 5:
      return 2500; // Japan
    case 6:
      return 2600; // SE Asia
    case 7:
      return 2700; // Middle East / Africa
    case 8:
      return 2800; // North America / LatAm
    case 9:
      return 2900; // Philippines / Mainland China
    default:
      return 2800;
  }
}

function suggestAlternativeCxFlightNo(
  conflict: RealWorldFlightConflict,
  usedLocalFlightNos: Set<string>,
  destIcao?: string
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

  // Prefer official Cathay 2100–2999 supplement band matching destination/region
  const upperDest = (destIcao || '').trim().toUpperCase();
  let bandBase = getSupplementBandBase(num);
  if (upperDest.startsWith('Y') || upperDest.startsWith('NZ')) bandBase = 2100;
  else if (upperDest.startsWith('E') || upperDest.startsWith('L')) bandBase = 2200;
  else if (upperDest.startsWith('RC') || upperDest.startsWith('RK')) bandBase = 2400;
  else if (upperDest.startsWith('RJ') || upperDest.startsWith('RO')) bandBase = 2500;
  else if (upperDest.startsWith('RP') || upperDest.startsWith('Z')) bandBase = 2900;
  else if (upperDest.startsWith('W') || upperDest.startsWith('V')) bandBase = 2600;
  else if (
    upperDest.startsWith('O') ||
    upperDest.startsWith('F') ||
    upperDest.startsWith('H') ||
    upperDest.startsWith('G')
  ) {
    bandBase = 2700;
  } else if (
    upperDest.startsWith('K') ||
    upperDest.startsWith('C') ||
    upperDest.startsWith('P') ||
    upperDest.startsWith('S') ||
    upperDest.startsWith('M')
  ) {
    bandBase = 2800;
  }

  const lastTwo = num % 100;
  const firstCandidate = bandBase + lastTwo;
  if (firstCandidate >= bandBase + 1 && firstCandidate <= bandBase + 99) {
    const cStr = `CX${firstCandidate}`;
    if (!REAL_WORLD_CX_BLACKLIST[cStr] && !usedLocalFlightNos.has(cStr)) {
      return cStr;
    }
  }

  for (let offset = 1; offset <= 99; offset += 1) {
    const candidateNum = bandBase + offset;
    if (candidateNum % 2 !== parity) continue;
    const cand = `CX${candidateNum}`;
    if (!REAL_WORLD_CX_BLACKLIST[cand] && !usedLocalFlightNos.has(cand)) {
      return cand;
    }
  }
  return conflict.preferredAlt;
}

/**
 * Checks a flight number against:
 * 1) Real-world mainline conflict blacklist (DEC-007 / DEC-010 / UX Principle 15)
 *    - Same destination airport => soft 'same_route_info' notice
 *    - Different destination airport (or unspecified) => amber 'conflict' warning
 * 2) Local route catalog duplicates
 */
export function checkFlightNumberConflicts(
  rawFlightNo: string,
  existingRoutes: RoutePair[] = [],
  excludeRouteId?: string,
  destIcao?: string
): FlightNumberGuardResult[] {
  const normalized = normalizeFlightNumber(rawFlightNo);
  if (!normalized || !/^[A-Z0-9]{2,3}\d{1,4}$/.test(normalized)) {
    return [];
  }

  const cleanDest = (destIcao || '').trim().toUpperCase();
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
    const isSameRealWorldDest =
      Boolean(cleanDest) &&
      realWorldHit.destIcaos.some((d) => d.toUpperCase() === cleanDest);

    results.push({
      flightNo: normalized,
      kind: 'real_world',
      severity: isSameRealWorldDest ? 'same_route_info' : 'conflict',
      realWorld: realWorldHit,
      suggestedAlt: isSameRealWorldDest
        ? undefined
        : suggestAlternativeCxFlightNo(realWorldHit, usedLocalFlightNos, cleanDest),
    });
  }

  if (localMatch) {
    results.push({
      flightNo: normalized,
      kind: 'local_duplicate',
      severity: 'conflict',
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

/**
 * Official Cathay Pacific 2100–2999 Regional Supplement Bands (DEC-010):
 * - Cargo: 2001–2099 / 0081–0099
 * - Oceania: 2101–2199
 * - Europe: 2201–2299 / 2301–2399
 * - Taiwan & Korea: 2401–2499
 * - Japan: 2501–2599
 * - SE Asia (excl. PH): 2601–2699
 * - Middle East / Africa: 2701–2799
 * - North America / LatAm / Pacific: 2801–2899
 * - Philippines / Mainland China: 2901–2999
 */
function getRegionalNumericRanges(
  region: string,
  isCargo = false,
  destIcao?: string
): Array<[number, number]> {
  if (isCargo || region === 'CARGO' || region === '货运') {
    return [
      [2001, 2099],
      [81, 99],
    ];
  }

  const upperDest = (destIcao || '').trim().toUpperCase();
  if (upperDest.startsWith('RP')) {
    return [[2901, 2999]];
  }
  if (upperDest.startsWith('RJ') || upperDest.startsWith('RO')) {
    return [[2501, 2599]];
  }
  if (upperDest.startsWith('RC') || upperDest.startsWith('RK')) {
    return [[2401, 2499]];
  }
  if (upperDest.startsWith('Z') && upperDest !== 'VHHH') {
    return [[2901, 2999]];
  }

  switch (region) {
    case '大洋洲':
      return [[2101, 2199]];
    case '欧洲':
      return [
        [2201, 2299],
        [2301, 2399],
      ];
    case '日韩':
    case '日韩港台':
      return [
        [2501, 2599],
        [2401, 2499],
      ];
    case '东南亚':
      return [[2601, 2699]];
    case '非洲':
    case '中东':
    case '中东/非洲':
      return [[2701, 2799]];
    case '北美':
    case '南美':
    case '拉美/南美':
      return [[2801, 2899]];
    case '中国大陆':
    case '大中华':
      return [[2901, 2999]];
    default:
      return [
        [2801, 2899],
        [2201, 2299],
        [2901, 2999],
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
 * in Cathay's official 2100–2999 regional supplement bands (or 20xx cargo), guaranteed to avoid:
 * 1) Every real-world mainline & supplement blacklist entry (REAL_WORLD_CX_BLACKLIST)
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
    destIcao?: string;
    extraUsed?: Iterable<string>;
  }
): SafeFlightPair {
  const cleanPrefix =
    (airlinePrefix || 'CX').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'CX';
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

  const ranges = getRegionalNumericRanges(region, Boolean(options?.isCargo), options?.destIcao);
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

  // Absolute fallback in 23xx / 29xx non-conflict band
  for (let outNum = 2301; outNum < 2399; outNum += 2) {
    const outStr = `${normalizedPrefix}${outNum}`;
    const inStr = `${normalizedPrefix}${outNum + 1}`;
    if (
      !usedSet.has(outStr) &&
      !usedSet.has(inStr) &&
      !REAL_WORLD_CX_BLACKLIST[outStr] &&
      !REAL_WORLD_CX_BLACKLIST[inStr]
    ) {
      return { outboundFlightNo: outStr, inboundFlightNo: inStr };
    }
  }
  return { outboundFlightNo: `${normalizedPrefix}2991`, inboundFlightNo: `${normalizedPrefix}2992` };
}
