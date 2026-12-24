import { FlightNumberTier, RoutePair } from '../types/efb';
import { isCargoAircraftType } from './aircraftSpecs';

export type { FlightNumberTier };

export interface RealWorldFlightConflict {
  flightNo: string;
  airlineZh: string;
  airlineEn: string;
  routeZh: string;
  routeEn: string;
  icaoPair: string;
  destIcaos: string[];
  isCargo?: boolean;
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
  isCargo?: boolean;
  preferredAlts?: Record<string, string>;
}

/**
 * 2025–2026 Real-world Cathay Pacific (CX) Passenger & Freighter occupied flight numbers.
 * Audited under DEC-010 & DEC-011 (P14.1 / P14.2).
 */
const CX_REAL_WORLD_RULES: RealWorldRule[] = [
  // === Freighter / All-Cargo Mainline (001–099) ===
  {
    numbers: [
      'CX002',
      'CX004',
      'CX006',
      'CX007',
      'CX011',
      'CX017',
      'CX025',
      'CX037',
      'CX038',
      'CX043',
      'CX044',
      'CX045',
      'CX046',
      'CX067',
      'CX068',
      'CX080',
      'CX081',
      'CX084',
      'CX085',
      'CX086',
      'CX088',
      'CX096',
      'CX098',
    ],
    routeZh: '国泰货运现役主干全货机',
    routeEn: 'Cathay Cargo Mainline Freighter',
    icaoPair: 'VHHH–CARGO',
    destIcaos: [],
    isCargo: true,
  },

  // === Oceania (100–199) ===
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
    preferredAlts: { CX195: 'CX185', CX197: 'CX185', CX198: 'CX186' },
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

  // === Europe (200–321, 382–383) ===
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
    numbers: ['CX237', 'CX238', 'CX239'],
    routeZh: '香港–伦敦/欧洲正班补录',
    routeEn: 'Hong Kong–Europe Mainline',
    icaoPair: 'VHHH–EGLL',
    destIcaos: ['EGLL'],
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

  // === Mainland China (300–399, 847, 894, 950–999) ===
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
    numbers: [
      'CX958',
      'CX960',
      'CX962',
      'CX966',
      'CX978',
      'CX982',
      'CX986',
      'CX988',
      'CX990',
      'CX991',
      'CX994',
      'CX995',
      'CX996',
      'CX997',
      'CX998',
    ],
    routeZh: '香港–内地干线(杭/厦/榕/蓉/穗/郑)',
    routeEn: 'Hong Kong–Mainland China Trunk',
    icaoPair: 'VHHH–ZSHC/ZSAM/ZSFZ/ZUTF/ZGGG',
    destIcaos: ['ZSHC', 'ZSAM', 'ZSFZ', 'ZUTF', 'ZUUU', 'ZGGG'],
  },

  // === Taiwan & Korea (400–499) ===
  {
    numbers: [
      'CX400',
      'CX402',
      'CX406',
      'CX407',
      'CX408',
      'CX420',
      'CX421',
      'CX449',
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
    numbers: ['CX423', 'CX424', 'CX431', 'CX432', 'CX447', 'CX448', 'CX458', 'CX459'],
    routeZh: '香港–高雄',
    routeEn: 'Hong Kong–Kaohsiung',
    icaoPair: 'VHHH–RCKH',
    destIcaos: ['RCKH'],
  },
  {
    numbers: [
      'CX410',
      'CX411',
      'CX412',
      'CX415',
      'CX416',
      'CX417',
      'CX418',
      'CX419',
      'CX427',
      'CX438',
      'CX439',
    ],
    routeZh: '香港–首尔仁川',
    routeEn: 'Hong Kong–Seoul Incheon',
    icaoPair: 'VHHH–RKSI',
    destIcaos: ['RKSI'],
  },

  // === Japan (500–599, 2517) ===
  {
    numbers: [
      'CX500',
      'CX501',
      'CX504',
      'CX505',
      'CX509',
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

  // === SE Asia, South Asia, Middle East & South Africa (600–799, 2617) ===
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
      'CX709',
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
    numbers: [
      'CX601',
      'CX603',
      'CX605',
      'CX611',
      'CX612',
      'CX623',
      'CX624',
      'CX631',
      'CX632',
      'CX633',
      'CX634',
      'CX675',
      'CX676',
    ],
    routeZh: '香港–东南亚/南亚正班',
    routeEn: 'Hong Kong–SE/South Asia Mainline',
    icaoPair: 'VHHH–SE/S-ASIA',
    destIcaos: ['VOBL', 'VOMM', 'VCBI', 'VDPP', 'VVNB'],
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
    numbers: ['CX719', 'CX777', 'CX779', 'CX780', 'CX781', 'CX797', 'CX798'],
    routeZh: '香港–雅加达/印尼',
    routeEn: 'Hong Kong–Jakarta / Indonesia',
    icaoPair: 'VHHH–WIII',
    destIcaos: ['WIII', 'WARR'],
  },
  {
    numbers: [
      'CX721',
      'CX722',
      'CX723',
      'CX724',
      'CX725',
      'CX726',
      'CX727',
      'CX728',
      'CX729',
      'CX791',
      'CX792',
    ],
    routeZh: '香港–吉隆坡/槟城',
    routeEn: 'Hong Kong–Kuala Lumpur / Penang',
    icaoPair: 'VHHH–WMKK/WMKP',
    destIcaos: ['WMKK', 'WMKP'],
  },
  {
    numbers: ['CX731', 'CX738', 'CX741', 'CX745', 'CX746'],
    routeZh: '香港–迪拜/中东',
    routeEn: 'Hong Kong–Dubai / Middle East',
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

  // === North America (800–899) ===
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
    preferredAlts: { CX888: 'CX822', CX889: 'CX821' },
  },
  {
    numbers: ['CX811', 'CX812'],
    routeZh: '香港–波士顿',
    routeEn: 'Hong Kong–Boston',
    icaoPair: 'VHHH–KBOS',
    destIcaos: ['KBOS'],
    preferredAlts: { CX811: 'CX815', CX812: 'CX816' },
  },
  {
    numbers: ['CX817', 'CX818'],
    routeZh: '香港–多哈(原)',
    routeEn: 'Hong Kong–Doha (former)',
    icaoPair: 'VHHH–OTHH',
    destIcaos: ['OTHH'],
  },
  {
    numbers: ['CX820', 'CX825', 'CX826', 'CX828', 'CX829'],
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
    numbers: ['CX851', 'CX852', 'CX857', 'CX858'],
    routeZh: '香港–西雅图',
    routeEn: 'Hong Kong–Seattle',
    icaoPair: 'VHHH–KSEA',
    destIcaos: ['KSEA'],
    preferredAlts: { CX857: 'CX855', CX858: 'CX856' },
  },
  {
    numbers: [
      'CX860',
      'CX861',
      'CX868',
      'CX869',
      'CX870',
      'CX872',
      'CX873',
      'CX879',
      'CX892',
      'CX893',
      'CX895',
    ],
    routeZh: '香港–旧金山/北美正班',
    routeEn: 'Hong Kong–San Francisco / N. America',
    icaoPair: 'VHHH–KSFO',
    destIcaos: ['KSFO'],
  },
  {
    numbers: ['CX880', 'CX881', 'CX882', 'CX883', 'CX884', 'CX885', 'CX890', 'CX891', 'CX899'],
    routeZh: '香港–洛杉矶/北美正班',
    routeEn: 'Hong Kong–Los Angeles / N. America',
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

  // === Philippines (900–949) ===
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
      isCargo: rule.isCargo,
      preferredAlt: rule.preferredAlts?.[num],
    };
  }
}

/**
 * Formats a Cathay flight number consistently:
 * - Cargo 1–99 => zero-padded 3-digit (CX004, CX015)
 * - 100+ => unpadded (CX809, CX1535, CX2847)
 * - CPAxxx => CXxxx
 */
export function normalizeFlightNumber(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return '';
  const cxOrCpa = clean.match(/^(?:CPA|CX)0*(\d+)$/);
  if (cxOrCpa) {
    const n = Number(cxOrCpa[1]);
    if (Number.isFinite(n) && n > 0 && n < 100) {
      return `CX${String(n).padStart(3, '0')}`;
    }
    return `CX${cxOrCpa[1]}`;
  }
  return clean;
}

export function formatFlightNumberForPrefix(prefix: string, num: number): string {
  if (num > 0 && num < 100) {
    return `${prefix}${String(num).padStart(3, '0')}`;
  }
  return `${prefix}${num}`;
}

export function extractFlightNumericPart(raw: string): number | null {
  const m = raw.trim().toUpperCase().match(/^[A-Z0-9]{2,3}?(\d{1,4})$/);
  if (!m) {
    const m2 = raw.trim().toUpperCase().match(/(\d{1,4})$/);
    if (!m2) return null;
    const n2 = Number(m2[1]);
    return Number.isFinite(n2) ? n2 : null;
  }
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

// === Four-Tier CX Flight Numbering Classification (DEC-011) ===

const SATURATED_TRUNK_AIRPORTS = new Set([
  'EGLL',
  'KJFK',
  'KLAX',
  'KSFO',
  'LFPG',
  'EDDF',
  'YSSY',
  'YMML',
  'YPPH',
  'OMDB',
  'OTHH',
  'RCTP',
  'ZBAA',
  'ZBAD',
  'ZSPD',
  'ZSSS',
]);

const MAINLAND_REGIONAL_AIRPORTS = new Set([
  'ZUUU',
  'ZUTF',
  'ZUCK',
  'ZLXY',
  'ZHHH',
  'ZPPP',
  'ZUGY',
  'ZWWW',
  'ZYHB',
  'ZSAM',
  'ZJSY',
  'ZSQD',
  'ZSNJ',
  'ZSHC',
  'ZSFZ',
  'ZGGG',
  'ZPLJ',
  'ZGKL',
]);

const SECONDARY_LEISURE_AIRPORTS = new Set([
  'RJGG',
  'RJFF',
  'RJCC',
  'ROAH',
  'WBKK',
  'VTSP',
  'VTCC',
  'VVNB',
  'VVPQ',
  'WADD',
  'RPVM',
]);

const PRIMARY_REGIONAL_HUBS = new Set([
  'RJAA',
  'RJTT',
  'RJBB',
  'RKSI',
  'WSSS',
  'WMKK',
  'VTBS',
  'RPLL',
  'YBCS',
  'NZAA',
]);

export interface ClassifyTierParams {
  destIcao: string;
  region?: string;
  distanceNm?: number;
  eteMinutes?: number;
  source?: 'CATALOG' | 'TYPE_A' | 'TYPE_B' | 'STRANDED';
  demandTag?: string;
  isCargo?: boolean;
  aircraftType?: string;
  fifthFreedomStop?: string;
}

/**
 * Deterministic 4-Tier Flight Numbering Classifier (DEC-011):
 * - TIER4_CARGO: Freighter aircraft or cargo demand -> CX001–099 (overflow CX2001–2098 / CX3001–3298)
 * - TIER3_REGIONAL: Mainland provincial/secondary & secondary leisure/island routes -> CX1100–1999
 * - TIER2_EXTRA: Saturated trunk boosts (A-class) & temporary peak/conference extras -> CX2100–2999
 * - TIER1_FLAGSHIP: Intercontinental frontier (B-class >= 3500 NM / >= 8h), 5th freedom, primary hub flagships -> 3-digit CX100–999
 */
export function classifyFlightNumberTier(params: ClassifyTierParams): FlightNumberTier {
  const dest = (params.destIcao || '').trim().toUpperCase();
  const acType = (params.aircraftType || '').trim().toUpperCase();
  const isFreighter = isCargoAircraftType(acType);

  // 1. Tier 4: Cargo / Freighter always takes precedence
  if (
    params.isCargo ||
    isFreighter ||
    params.demandTag === '货运刚需' ||
    params.demandTag === '工业旺季'
  ) {
    return 'TIER4_CARGO';
  }

  // 2. Tier 3: Mainland China provincial/secondary branches & secondary leisure/island routes
  if (MAINLAND_REGIONAL_AIRPORTS.has(dest)) {
    return 'TIER3_REGIONAL';
  }
  if (SECONDARY_LEISURE_AIRPORTS.has(dest)) {
    return 'TIER3_REGIONAL';
  }

  // 3. Tier 2: Saturated trunk A-class hubs
  if (SATURATED_TRUNK_AIRPORTS.has(dest) || params.source === 'TYPE_A') {
    return 'TIER2_EXTRA';
  }

  // 4. Tier 1: Intercontinental frontier (B-class >= 3500 NM or >= 8h) & 5th freedom
  if (
    params.fifthFreedomStop ||
    (params.source === 'TYPE_B' &&
      ((params.distanceNm ?? 0) >= 3500 || (params.eteMinutes ?? 0) >= 480))
  ) {
    return 'TIER1_FLAGSHIP';
  }

  // 5. Tier 1: Primary regional hubs (when not an extra boost)
  if (PRIMARY_REGIONAL_HUBS.has(dest)) {
    return 'TIER1_FLAGSHIP';
  }

  // 6. Temporary peak/conference boost on non-frontier routes -> Tier 2
  if (
    params.demandTag === '干线高峰加密' ||
    params.demandTag === '旅游旺季加班' ||
    params.demandTag === '商旅会议加密'
  ) {
    return 'TIER2_EXTRA';
  }

  // 7. Long-haul >= 3500 NM / >= 8h defaults to Tier 1, otherwise Tier 3 for short regional
  if ((params.distanceNm ?? 0) >= 3500 || (params.eteMinutes ?? 0) >= 480) {
    return 'TIER1_FLAGSHIP';
  }
  return 'TIER3_REGIONAL';
}

export function inferTierFromFlightNumber(rawFlightNo: string): FlightNumberTier {
  const num = extractFlightNumericPart(normalizeFlightNumber(rawFlightNo));
  if (num === null) return 'TIER1_FLAGSHIP';
  if (num < 100 || (num >= 2000 && num < 2100) || (num >= 3000 && num < 3300)) {
    return 'TIER4_CARGO';
  }
  if (num >= 100 && num < 1000) return 'TIER1_FLAGSHIP';
  if (num >= 1100 && num < 2000) return 'TIER3_REGIONAL';
  if (num >= 2100 && num < 3000) return 'TIER2_EXTRA';
  return 'TIER2_EXTRA';
}

// === Regional Band Resolution ===

export type CxRegionBandKey =
  | 'oceania'
  | 'europe'
  | 'taiwan_korea'
  | 'japan'
  | 'sea_mea'
  | 'americas'
  | 'philippines_mainland';

export function resolveCxRegionBandKey(region: string, destIcao?: string): CxRegionBandKey {
  const upperDest = (destIcao || '').trim().toUpperCase();
  if (upperDest.startsWith('RP')) return 'philippines_mainland';
  if (upperDest.startsWith('Z') && upperDest !== 'VHHH') return 'philippines_mainland';
  if (upperDest.startsWith('RJ') || upperDest.startsWith('RO')) return 'japan';
  if (upperDest.startsWith('RC') || upperDest.startsWith('RK')) return 'taiwan_korea';
  if (
    upperDest.startsWith('Y') ||
    upperDest.startsWith('NZ') ||
    upperDest.startsWith('NT') ||
    upperDest.startsWith('NF')
  ) {
    return 'oceania';
  }
  if (upperDest.startsWith('E') || upperDest.startsWith('L') || upperDest === 'BIKF') {
    return 'europe';
  }
  if (
    upperDest.startsWith('K') ||
    upperDest.startsWith('C') ||
    upperDest.startsWith('P') ||
    upperDest.startsWith('S') ||
    upperDest.startsWith('M')
  ) {
    return 'americas';
  }
  if (
    upperDest.startsWith('W') ||
    upperDest.startsWith('V') ||
    upperDest.startsWith('O') ||
    upperDest.startsWith('F') ||
    upperDest.startsWith('H') ||
    upperDest.startsWith('G')
  ) {
    return 'sea_mea';
  }

  switch (region) {
    case '大洋洲':
      return 'oceania';
    case '欧洲':
      return 'europe';
    case '日韩':
    case '日韩港台':
      return 'japan';
    case '东南亚':
    case '非洲':
    case '中东':
    case '中东/非洲':
      return 'sea_mea';
    case '北美':
    case '南美':
    case '拉美/南美':
      return 'americas';
    case '中国大陆':
    case '大中华':
      return 'philippines_mainland';
    default:
      return 'europe';
  }
}

/**
 * Returns ordered candidate numeric ranges [start, end] for a given Tier & Region.
 * Tier 1 uses clean 3-digit ranges first and ONLY overflows to 2xxx if 3-digit slots are exhausted.
 */
export function getTieredNumericRanges(
  region: string,
  tier: FlightNumberTier,
  destIcao?: string
): Array<[number, number]> {
  if (tier === 'TIER4_CARGO') {
    return [
      [1, 98],
      [2001, 2098],
      [3001, 3298],
    ];
  }

  const band = resolveCxRegionBandKey(region, destIcao);
  const upperDest = (destIcao || '').trim().toUpperCase();
  const isMiddleEastAfrica =
    region === '非洲' ||
    region === '中东' ||
    region === '中东/非洲' ||
    upperDest.startsWith('O') ||
    upperDest.startsWith('F') ||
    upperDest.startsWith('H') ||
    upperDest.startsWith('G');

  if (tier === 'TIER1_FLAGSHIP') {
    switch (band) {
      case 'oceania':
        return [
          [101, 198],
          [2101, 2198],
        ];
      case 'europe':
        return [
          [201, 298],
          [2201, 2298],
        ];
      case 'taiwan_korea':
        return [
          [401, 498],
          [2401, 2498],
        ];
      case 'japan':
        return [
          [501, 598],
          [2501, 2598],
        ];
      case 'sea_mea':
        return isMiddleEastAfrica
          ? [
              [701, 798],
              [601, 698],
              [2701, 2798],
            ]
          : [
              [601, 698],
              [701, 798],
              [2601, 2698],
            ];
      case 'americas':
        return [
          [801, 898],
          [2801, 2898],
        ];
      case 'philippines_mainland':
        return [
          [901, 948],
          [2901, 2998],
        ];
    }
  }

  if (tier === 'TIER3_REGIONAL') {
    switch (band) {
      case 'oceania':
        return [[1101, 1198]];
      case 'europe':
        return [[1201, 1298]];
      case 'taiwan_korea':
        return [[1401, 1498]];
      case 'japan':
        return [[1501, 1598]];
      case 'sea_mea':
        return isMiddleEastAfrica ? [[1701, 1798]] : [[1601, 1698]];
      case 'americas':
        return [[1801, 1898]];
      case 'philippines_mainland':
        return [[1901, 1998]];
    }
  }

  // TIER2_EXTRA (2100–2999)
  switch (band) {
    case 'oceania':
      return [[2101, 2198]];
    case 'europe':
      return [
        [2201, 2298],
        [2301, 2398],
      ];
    case 'taiwan_korea':
      return [[2401, 2498]];
    case 'japan':
      return [[2501, 2598]];
    case 'sea_mea':
      return isMiddleEastAfrica ? [[2701, 2798]] : [[2601, 2698]];
    case 'americas':
      return [[2801, 2898]];
    case 'philippines_mainland':
      return [[2901, 2998]];
  }
}

/**
 * Checks whether a numeric CX flight number belongs to the expected Tier & regional band.
 */
export function isFlightNumberInExpectedTierBand(
  flightNo: string,
  region: string,
  tier: FlightNumberTier,
  destIcao?: string
): boolean {
  const norm = normalizeFlightNumber(flightNo);
  if (!norm.startsWith('CX')) return true;
  const num = extractFlightNumericPart(norm);
  if (num === null) return false;
  const ranges = getTieredNumericRanges(region, tier, destIcao);
  return ranges.some(([start, end]) => num >= start && num <= end);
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

  const num = extractFlightNumericPart(conflict.flightNo);
  if (num === null) return conflict.preferredAlt;
  const parity = num % 2;

  const tier: FlightNumberTier = conflict.isCargo
    ? 'TIER4_CARGO'
    : inferTierFromFlightNumber(conflict.flightNo);
  const ranges = getTieredNumericRanges('', tier, destIcao);

  for (const [start, end] of ranges) {
    for (let candNum = start; candNum <= end; candNum += 1) {
      if (candNum % 2 !== parity) continue;
      const cand = formatFlightNumberForPrefix('CX', candNum);
      if (!REAL_WORLD_CX_BLACKLIST[cand] && !usedLocalFlightNos.has(cand)) {
        return cand;
      }
    }
  }
  return conflict.preferredAlt;
}

/**
 * Checks a flight number against:
 * 1) Real-world passenger & cargo mainline blacklist (DEC-007 / DEC-010 / DEC-011 / UX Principle 15)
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
      realWorldHit.destIcaos.length > 0 &&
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
  tier: FlightNumberTier;
  overflowedToExtra?: boolean;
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
 * strictly obeying the 4-Tier CX Flight Numbering Charter (DEC-011), guaranteed to avoid:
 * 1) Every real-world passenger & cargo blacklist entry (REAL_WORLD_CX_BLACKLIST)
 * 2) Every flight number in `existingRoutes`
 * 3) Any extra reserved flight numbers passed in `excludeNumbers` / `extraUsed`
 */
export function suggestSafeFlightPair(
  airlinePrefix: string,
  region: string,
  existingRoutes: RoutePair[] = [],
  options?: {
    tier?: FlightNumberTier;
    isCargo?: boolean;
    seedKey?: string;
    destIcao?: string;
    extraUsed?: Iterable<string>;
    excludeNumbers?: Iterable<string>;
  }
): SafeFlightPair {
  const cleanPrefix =
    (airlinePrefix || 'CX').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'CX';
  const normalizedPrefix = cleanPrefix === 'CPA' ? 'CX' : cleanPrefix;

  const resolvedTier: FlightNumberTier =
    options?.tier || (options?.isCargo ? 'TIER4_CARGO' : 'TIER2_EXTRA');

  const usedSet = new Set<string>();
  for (const r of existingRoutes) {
    const outNorm = normalizeFlightNumber(r.outboundFlightNo);
    const inNorm = normalizeFlightNumber(r.inboundFlightNo);
    if (outNorm) usedSet.add(outNorm);
    if (inNorm) usedSet.add(inNorm);
  }
  const addExcludes = (iter?: Iterable<string>) => {
    if (!iter) return;
    for (const item of iter) {
      const norm = normalizeFlightNumber(item);
      if (norm) usedSet.add(norm);
    }
  };
  addExcludes(options?.extraUsed);
  addExcludes(options?.excludeNumbers);

  const ranges = getTieredNumericRanges(region, resolvedTier, options?.destIcao);

  // Search each range in priority order (so Tier 1 exhausts 3-digit band BEFORE overflowing to 2xxx,
  // and Tier 4 exhausts 001–098 BEFORE overflowing to 2001–2098 / 3001–3298)
  for (let rIdx = 0; rIdx < ranges.length; rIdx += 1) {
    const [start, end] = ranges[rIdx];
    const candidates: Array<[number, number]> = [];
    const firstOdd = start % 2 === 1 ? start : start + 1;
    for (let outNum = firstOdd; outNum + 1 <= end; outNum += 2) {
      candidates.push([outNum, outNum + 1]);
    }
    if (candidates.length === 0) continue;

    const offset =
      options?.seedKey && candidates.length > 0 ? simpleHash(options.seedKey) % candidates.length : 0;

    for (let i = 0; i < candidates.length; i += 1) {
      const [outNum, inNum] = candidates[(offset + i) % candidates.length];
      const outStr = formatFlightNumberForPrefix(normalizedPrefix, outNum);
      const inStr = formatFlightNumberForPrefix(normalizedPrefix, inNum);
      if (usedSet.has(outStr) || usedSet.has(inStr)) continue;
      if (normalizedPrefix === 'CX') {
        if (REAL_WORLD_CX_BLACKLIST[outStr] || REAL_WORLD_CX_BLACKLIST[inStr]) continue;
      }
      return {
        outboundFlightNo: outStr,
        inboundFlightNo: inStr,
        tier: resolvedTier,
        overflowedToExtra: resolvedTier === 'TIER1_FLAGSHIP' && rIdx > 0,
      };
    }
  }

  // Emergency non-conflict fallback (2301–2398 for PAX, 3301–3498 for CARGO)
  const fallbackStart = resolvedTier === 'TIER4_CARGO' ? 3301 : 2301;
  const fallbackEnd = resolvedTier === 'TIER4_CARGO' ? 3498 : 2398;
  for (let outNum = fallbackStart; outNum + 1 <= fallbackEnd; outNum += 2) {
    const outStr = formatFlightNumberForPrefix(normalizedPrefix, outNum);
    const inStr = formatFlightNumberForPrefix(normalizedPrefix, outNum + 1);
    if (
      !usedSet.has(outStr) &&
      !usedSet.has(inStr) &&
      !REAL_WORLD_CX_BLACKLIST[outStr] &&
      !REAL_WORLD_CX_BLACKLIST[inStr]
    ) {
      return {
        outboundFlightNo: outStr,
        inboundFlightNo: inStr,
        tier: resolvedTier,
        overflowedToExtra: true,
      };
    }
  }

  return {
    outboundFlightNo: `${normalizedPrefix}2991`,
    inboundFlightNo: `${normalizedPrefix}2992`,
    tier: resolvedTier,
    overflowedToExtra: true,
  };
}

// === 3-Digit Flagship Slot Ledger (DEC-011) ===

export interface ThreeDigitBandLedgerEntry {
  key: string;
  labelZh: string;
  labelEn: string;
  bandRangeLabel: string;
  usedPairs: number;
  remainingPairs: number;
  totalCapacity: number;
}

export interface ThreeDigitSlotLedger {
  totalUsedPairs: number;
  totalRemainingPairs: number;
  totalCapacity: number;
  bands: ThreeDigitBandLedgerEntry[];
}

const THREE_DIGIT_BAND_SPECS: Array<{
  key: string;
  labelZh: string;
  labelEn: string;
  bandRangeLabel: string;
  minNum: number;
  maxNum: number;
}> = [
  {
    key: 'americas',
    labelZh: '北美 / 拉美',
    labelEn: 'Americas',
    bandRangeLabel: '800–899',
    minNum: 801,
    maxNum: 898,
  },
  {
    key: 'europe',
    labelZh: '欧洲',
    labelEn: 'Europe',
    bandRangeLabel: '200–299',
    minNum: 201,
    maxNum: 298,
  },
  {
    key: 'oceania',
    labelZh: '大洋洲',
    labelEn: 'Oceania',
    bandRangeLabel: '100–199',
    minNum: 101,
    maxNum: 198,
  },
  {
    key: 'japan',
    labelZh: '日本',
    labelEn: 'Japan',
    bandRangeLabel: '500–599',
    minNum: 501,
    maxNum: 598,
  },
  {
    key: 'taiwan_korea',
    labelZh: '台韩',
    labelEn: 'Taiwan / Korea',
    bandRangeLabel: '400–499',
    minNum: 401,
    maxNum: 498,
  },
  {
    key: 'sea_mea',
    labelZh: '东南亚 / 中东非',
    labelEn: 'SE Asia / ME / Africa',
    bandRangeLabel: '600–799',
    minNum: 601,
    maxNum: 798,
  },
  {
    key: 'philippines',
    labelZh: '菲律宾',
    labelEn: 'Philippines',
    bandRangeLabel: '900–949',
    minNum: 901,
    maxNum: 948,
  },
];

/**
 * Computes auditable 3-digit flagship (Tier 1) slot consumption and remaining clean capacity
 * across all 7 CX geographic bands (excluding real-world mainline blacklist).
 */
export function getThreeDigitSlotLedger(routes: RoutePair[]): ThreeDigitSlotLedger {
  const cxUsedNumbers = new Set<string>();
  const cxThreeDigitRoutes: Array<{ outNum: number; inNum: number }> = [];

  for (const r of routes) {
    const outNorm = normalizeFlightNumber(r.outboundFlightNo);
    const inNorm = normalizeFlightNumber(r.inboundFlightNo);
    if (!outNorm.startsWith('CX') && !inNorm.startsWith('CX')) continue;
    if (outNorm) cxUsedNumbers.add(outNorm);
    if (inNorm) cxUsedNumbers.add(inNorm);
    const outNum = extractFlightNumericPart(outNorm);
    const inNum = extractFlightNumericPart(inNorm);
    if (outNum !== null && outNum >= 100 && outNum <= 949) {
      cxThreeDigitRoutes.push({ outNum, inNum: inNum ?? outNum });
    }
  }

  const bands: ThreeDigitBandLedgerEntry[] = THREE_DIGIT_BAND_SPECS.map((spec) => {
    const usedPairs = cxThreeDigitRoutes.filter(
      (item) => item.outNum >= spec.minNum && item.outNum <= spec.maxNum
    ).length;

    let remainingPairs = 0;
    const firstOdd = spec.minNum % 2 === 1 ? spec.minNum : spec.minNum + 1;
    for (let odd = firstOdd; odd + 1 <= spec.maxNum; odd += 2) {
      const outStr = `CX${odd}`;
      const inStr = `CX${odd + 1}`;
      if (REAL_WORLD_CX_BLACKLIST[outStr] || REAL_WORLD_CX_BLACKLIST[inStr]) continue;
      if (cxUsedNumbers.has(outStr) || cxUsedNumbers.has(inStr)) continue;
      remainingPairs += 1;
    }

    return {
      key: spec.key,
      labelZh: spec.labelZh,
      labelEn: spec.labelEn,
      bandRangeLabel: spec.bandRangeLabel,
      usedPairs,
      remainingPairs,
      totalCapacity: usedPairs + remainingPairs,
    };
  });

  const totalUsedPairs = bands.reduce((acc, b) => acc + b.usedPairs, 0);
  const totalRemainingPairs = bands.reduce((acc, b) => acc + b.remainingPairs, 0);

  return {
    totalUsedPairs,
    totalRemainingPairs,
    totalCapacity: totalUsedPairs + totalRemainingPairs,
    bands,
  };
}
