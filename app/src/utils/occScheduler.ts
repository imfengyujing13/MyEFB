import { DEFAULT_AIRAC_CYCLE } from '../data/seedData';
import {
  Aircraft,
  AirportMeta,
  CrewRole,
  DispatchTask,
  FlightLogEntry,
  PilotProfile,
  Region,
  RoutePair,
  TripType,
} from '../types/efb';
import {
  checkFlightNumberConflicts,
  FlightNumberGuardResult,
  suggestSafeFlightPair,
} from './flightNumberGuard';
import {
  addMinutesUtc,
  calculateGreatCircleNm,
  formatDurationMinutes,
  getActiveClockIso,
  getAirportLocalParts,
  resolveAirportMeta,
} from './timeUtils';

export type FtlStandard = 'STRICT' | 'FLEXIBLE';

export type DurationBucket =
  | 'ALL'
  | '1-6'
  | '6-8'
  | '8-10'
  | '10-12'
  | '12-14'
  | '14-16';

export type TimeMetric = 'FLIGHT' | 'BLOCK';

export type OccRegion =
  | '中国大陆'
  | '日韩港台'
  | '东南亚'
  | '大洋洲'
  | '欧洲'
  | '北美'
  | '拉美/南美'
  | '中东/非洲';

export type RouteSourceFilter = 'ALL' | 'CATALOG' | 'TYPE_A' | 'TYPE_B';

export type DutyModeFilter = 'SMART' | 'PIC_PIC' | 'DH_PIC' | 'PIC_DH' | 'ONE_WAY_PIC';

export type OccMissionDutyMode = 'PIC_PIC' | 'DH_PIC' | 'PIC_DH' | 'ONE_WAY_PIC';

export type DemandTag =
  | '日常客运刚需'
  | '干线高峰加密'
  | '旅游旺季加班'
  | '商旅会议加密'
  | '货运刚需'
  | '新航点/第五航权开拓'
  | '外站滞留接机';

export const OCC_DURATION_BUCKETS: Array<{
  id: DurationBucket;
  labelZh: string;
  labelEn: string;
  minMinutes: number;
  maxMinutes: number;
}> = [
  { id: 'ALL', labelZh: '全部时长', labelEn: 'All', minMinutes: 0, maxMinutes: 9999 },
  { id: '1-6', labelZh: '1–6h', labelEn: '1–6h', minMinutes: 60, maxMinutes: 360 },
  { id: '6-8', labelZh: '6–8h', labelEn: '6–8h', minMinutes: 360, maxMinutes: 480 },
  { id: '8-10', labelZh: '8–10h', labelEn: '8–10h', minMinutes: 480, maxMinutes: 600 },
  { id: '10-12', labelZh: '10–12h', labelEn: '10–12h', minMinutes: 600, maxMinutes: 720 },
  { id: '12-14', labelZh: '12–14h', labelEn: '12–14h', minMinutes: 720, maxMinutes: 840 },
  { id: '14-16', labelZh: '14–16h', labelEn: '14–16h', minMinutes: 840, maxMinutes: 990 },
];

export const OCC_REGIONS: OccRegion[] = [
  '中国大陆',
  '日韩港台',
  '东南亚',
  '大洋洲',
  '欧洲',
  '北美',
  '拉美/南美',
  '中东/非洲',
];

export interface OccFilterOptions {
  standard: FtlStandard;
  durationBucket: DurationBucket;
  timeMetric: TimeMetric;
  regions: OccRegion[]; // empty = all regions
  source: RouteSourceFilter;
  dutyMode: DutyModeFilter;
  seedOffset: number;
}

export interface FtlSummary {
  nowIso: string;
  standard: FtlStandard;
  lastPicLog?: FlightLogEntry;
  restMinutes: number | null;
  longHaulRequiredRestMin: number;
  shortHaulRequiredRestMin: number;
  isRestedForLongHaul: boolean;
  isRestedForShortHaul: boolean;
  rolling7dMinutes: number;
  rolling28dMinutes: number;
  monthlyLimitMinutes: number;
  monthlyQuotaPct: number;
  strandedAircraft: Aircraft[];
}

export interface OccMissionProposal {
  id: string;
  source: 'CATALOG' | 'TYPE_A' | 'TYPE_B' | 'STRANDED';
  originIcao: string;
  originIata: string;
  destIcao: string;
  destIata: string;
  cityZh: string;
  cityEn: string;
  occRegion: OccRegion;
  catalogRegion: Region;
  destTimezone: string;
  distanceNm: number;
  eteMinutes: number;
  blockMinutes: number;
  outboundFlightNo: string;
  inboundFlightNo: string;
  demandTag: DemandTag;
  isCargo: boolean;
  dutyMode: OccMissionDutyMode;
  outboundCrewRole: CrewRole;
  inboundCrewRole: CrewRole;
  ftlRecommendedDhReason?: string;
  recommendedAircraftReg: string;
  recommendedAircraftType: string;
  reportUtc: string;
  outboundEtdUtc: string;
  outboundEtaUtc: string;
  turnaroundMinutes: number;
  inboundEtdUtc: string;
  inboundEtaUtc: string;
  fdpMinutes: number;
  curfewAdjusted: boolean;
  opsRestriction?: string;
  fifthFreedomStop?: string;
  notes: string;
  existingRouteId?: string;
  isNewRoute: boolean;
}

interface ExpansionDestination {
  icao: string;
  cityZh: string;
  cityEn: string;
  occRegion: OccRegion;
  catalogRegion: Region;
  source: 'TYPE_A' | 'TYPE_B';
  demandTag: DemandTag;
  isCargo?: boolean;
  opsRestriction?: string;
  fifthFreedomStop?: string;
  /** Realistic single-leg ETE from VHHH in minutes (dynamically recalculated if homeBase !== VHHH) */
  vhhhEteMin?: number;
  notesZh: string;
  notesEn: string;
}

const OCC_EXPANSION_POOL: ExpansionDestination[] = [
  // === 中国大陆 (A类现实加密 & 新建枢纽) ===
  {
    icao: 'ZBAA',
    cityZh: '北京首都',
    cityEn: 'Beijing Capital',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 195,
    notesZh: '京港商务高频干线加密',
    notesEn: 'HKG–PEK high-frequency trunk boost',
  },
  {
    icao: 'ZBAD',
    cityZh: '北京大兴',
    cityEn: 'Beijing Daxing',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '商旅会议加密',
    vhhhEteMin: 190,
    notesZh: '北京南部新枢纽双场联动',
    notesEn: 'Beijing Daxing dual-hub southern gateway',
  },
  {
    icao: 'ZSPD',
    cityZh: '上海浦东',
    cityEn: 'Shanghai Pudong',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 155,
    notesZh: '沪港金融干线加密班次',
    notesEn: 'HKG–PVG financial corridor frequency boost',
  },
  {
    icao: 'ZSSS',
    cityZh: '上海虹桥',
    cityEn: 'Shanghai Hongqiao',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '商旅会议加密',
    vhhhEteMin: 150,
    opsRestriction: '23:00–06:00 宵禁限制',
    notesZh: '上海市区商务快线',
    notesEn: 'Downtown Shanghai business shuttle',
  },
  {
    icao: 'ZUTF',
    cityZh: '成都天府',
    cityEn: 'Chengdu Tianfu',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 165,
    notesZh: '西南国际航空新枢纽',
    notesEn: 'Southwest China international gateway (TFU)',
  },
  {
    icao: 'ZUUU',
    cityZh: '成都双流',
    cityEn: 'Chengdu Shuangliu',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '商旅会议加密',
    vhhhEteMin: 160,
    notesZh: '川港商旅精品快线',
    notesEn: 'Chengdu Shuangliu business corridor',
  },
  {
    icao: 'ZUCK',
    cityZh: '重庆江北',
    cityEn: 'Chongqing',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 145,
    notesZh: '山城西南客运干线',
    notesEn: 'Chongqing Jiangbei regional mainline',
  },
  {
    icao: 'ZLXY',
    cityZh: '西安咸阳',
    cityEn: 'Xi’an',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 175,
    notesZh: '西北文旅与丝路枢纽',
    notesEn: 'Northwest China tourism & Silk Road hub',
  },
  {
    icao: 'ZHHH',
    cityZh: '武汉天河',
    cityEn: 'Wuhan',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 120,
    notesZh: '华中枢纽直飞航线',
    notesEn: 'Central China hub shuttle',
  },
  {
    icao: 'ZPPP',
    cityZh: '昆明长水',
    cityEn: 'Kunming',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 155,
    notesZh: '云贵高原旅游航线（高海拔注意性能）',
    notesEn: 'High-elevation Kunming seasonal service',
  },
  {
    icao: 'ZUGY',
    cityZh: '贵阳龙洞堡',
    cityEn: 'Guiyang',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 125,
    notesZh: '西南避暑文旅加班',
    notesEn: 'Guizhou leisure route expansion',
  },
  {
    icao: 'ZSQD',
    cityZh: '青岛胶东',
    cityEn: 'Qingdao Jiaodong',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 185,
    notesZh: '山东半岛胶东新机场',
    notesEn: 'Qingdao Jiaodong coastal hub',
  },
  {
    icao: 'ZSAM',
    cityZh: '厦门高崎',
    cityEn: 'Xiamen',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 85,
    notesZh: '海峡西岸高频短途快线',
    notesEn: 'Short-haul Xiamen shuttle',
  },
  {
    icao: 'ZJSY',
    cityZh: '三亚凤凰',
    cityEn: 'Sanya',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 90,
    notesZh: '海南热带度假旺季加班',
    notesEn: 'Hainan resort peak season flight',
  },
  {
    icao: 'ZYHB',
    cityZh: '哈尔滨太平',
    cityEn: 'Harbin',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 270,
    notesZh: '冰雪季东北长距离国内线',
    notesEn: 'Winter peak Harbin long domestic leg',
  },
  {
    icao: 'ZWWW',
    cityZh: '乌鲁木齐地窝堡',
    cityEn: 'Urumqi',
    occRegion: '中国大陆',
    catalogRegion: '大中华',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 345,
    notesZh: '西北超长直飞新航点（高空急流注意）',
    notesEn: 'Far-west China frontier route',
  },

  // === 港台 / 日韩 ===
  {
    icao: 'RCTP',
    cityZh: '台北桃园',
    cityEn: 'Taipei Taoyuan',
    occRegion: '日韩港台',
    catalogRegion: '大中华',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 105,
    notesZh: '台港黄金干线高频加班',
    notesEn: 'HKG–TPE golden corridor boost',
  },

  // === 中东 / 非洲 (覆盖 6-8h 与 8-12h 档位) ===
  {
    icao: 'OMDB',
    cityZh: '迪拜',
    cityEn: 'Dubai',
    occRegion: '中东/非洲',
    catalogRegion: '中东',
    source: 'TYPE_A',
    demandTag: '商旅会议加密',
    vhhhEteMin: 440,
    notesZh: '中东核心商贸枢纽加密',
    notesEn: 'Middle East commercial trunk',
  },
  {
    icao: 'OTHH',
    cityZh: '多哈',
    cityEn: 'Doha',
    occRegion: '中东/非洲',
    catalogRegion: '中东',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 465,
    notesZh: '寰宇一家中东枢纽联营加密',
    notesEn: 'oneworld Doha hub frequency boost',
  },
  {
    icao: 'HECA',
    cityZh: '开罗',
    cityEn: 'Cairo',
    occRegion: '中东/非洲',
    catalogRegion: '非洲',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 585,
    notesZh: '北非历史名城直飞开拓航点',
    notesEn: 'North Africa Cairo frontier route',
  },
  {
    icao: 'HKJK',
    cityZh: '内罗毕',
    cityEn: 'Nairobi',
    occRegion: '中东/非洲',
    catalogRegion: '非洲',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 635,
    notesZh: '东非肯尼亚高原枢纽新航点',
    notesEn: 'East Africa Nairobi frontier service',
  },
  {
    icao: 'GMMN',
    cityZh: '卡萨布兰卡',
    cityEn: 'Casablanca',
    occRegion: '中东/非洲',
    catalogRegion: '非洲',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 795,
    notesZh: '北非大西洋沿岸长途开拓',
    notesEn: 'Casablanca long-haul expansion',
  },

  // === 大洋洲 (覆盖 6-8h 与 8-10h 档位) ===
  {
    icao: 'YPPH',
    cityZh: '珀斯',
    cityEn: 'Perth',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    source: 'TYPE_A',
    demandTag: '日常客运刚需',
    vhhhEteMin: 455,
    notesZh: '西澳直飞航线（同经度无时差）',
    notesEn: 'Western Australia zero-jetlag service',
  },
  {
    icao: 'YSSY',
    cityZh: '悉尼',
    cityEn: 'Sydney',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 540,
    opsRestriction: '23:00–06:00 宵禁限制',
    notesZh: '澳新核心干线加班（严格遵守悉尼宵禁）',
    notesEn: 'Sydney trunk boost (strict 23:00–06:00 curfew)',
  },
  {
    icao: 'YMML',
    cityZh: '墨尔本',
    cityEn: 'Melbourne',
    occRegion: '大洋洲',
    catalogRegion: '大洋洲',
    source: 'TYPE_A',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 555,
    notesZh: '维多利亚州南半球干线加密',
    notesEn: 'Melbourne peak season frequency boost',
  },

  // === 欧洲 (覆盖 10-12h 与 12-14h 档位) ===
  {
    icao: 'EDDF',
    cityZh: '法兰克福',
    cityEn: 'Frankfurt',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_A',
    demandTag: '货运刚需',
    isCargo: true,
    opsRestriction: '23:00–05:00 货机/重型机宵禁',
    notesZh: '欧亚航空货运旗舰干线（B748F 优先）',
    notesEn: 'Europe–Asia flagship cargo corridor (B748F preferred)',
  },
  {
    icao: 'BIKF',
    cityZh: '雷克雅未克',
    cityEn: 'Reykjavik',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_B',
    demandTag: '旅游旺季加班',
    vhhhEteMin: 705,
    notesZh: '极光季冰岛高纬极区特色新航点',
    notesEn: 'Seasonal Iceland polar aurora frontier route',
  },
  {
    icao: 'LFPG',
    cityZh: '巴黎戴高乐',
    cityEn: 'Paris CDG',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_A',
    demandTag: '商旅会议加密',
    vhhhEteMin: 745,
    notesZh: '西欧时尚与会展干线加密',
    notesEn: 'Paris CDG business & leisure boost',
  },
  {
    icao: 'EGLL',
    cityZh: '伦敦希思罗',
    cityEn: 'London Heathrow',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 765,
    opsRestriction: '23:00–06:00 夜间噪音配额',
    notesZh: '港英核心旗舰干线加密',
    notesEn: 'Flagship London Heathrow trunk boost',
  },
  {
    icao: 'LEMD',
    cityZh: '马德里',
    cityEn: 'Madrid',
    occRegion: '欧洲',
    catalogRegion: '欧洲',
    source: 'TYPE_B',
    demandTag: '商旅会议加密',
    vhhhEteMin: 790,
    notesZh: '伊比利亚枢纽，可衔接拉美第五航权',
    notesEn: 'Iberian hub & gateway to Latin America',
  },

  // === 北美 / 货运 (覆盖 12-14h 与 14-16h 档位) ===
  {
    icao: 'KLAX',
    cityZh: '洛杉矶',
    cityEn: 'Los Angeles',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 815,
    notesZh: '美西太平洋门户高频加密',
    notesEn: 'US West Coast Pacific gateway boost',
  },
  {
    icao: 'KJFK',
    cityZh: '纽约肯尼迪',
    cityEn: 'New York JFK',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_A',
    demandTag: '干线高峰加密',
    vhhhEteMin: 910,
    notesZh: '美东金融超远程跨极旗舰加密',
    notesEn: 'Ultra-long-haul polar flagship boost',
  },
  {
    icao: 'KIAH',
    cityZh: '休斯顿',
    cityEn: 'Houston',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_B',
    demandTag: '货运刚需',
    isCargo: true,
    vhhhEteMin: 915,
    notesZh: '北美能源与航空货运新航点',
    notesEn: 'North America energy & freighter corridor',
  },
  {
    icao: 'KMIA',
    cityZh: '迈阿密',
    cityEn: 'Miami',
    occRegion: '北美',
    catalogRegion: '北美',
    source: 'TYPE_B',
    demandTag: '货运刚需',
    isCargo: true,
    vhhhEteMin: 945,
    notesZh: '美洲货运南大门超远程航线',
    notesEn: 'Americas cargo gateway ultra-long-haul',
  },

  // === 拉美 / 南美 (B类新航点 & 第五航权经停) ===
  {
    icao: 'MMMX',
    cityZh: '墨西哥城',
    cityEn: 'Mexico City',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    vhhhEteMin: 925,
    notesZh: '高原超远程拉美门户（海拔 7,316 ft 注意起飞性能）',
    notesEn: 'High-altitude Latin America gateway (7,316 ft)',
  },
  {
    icao: 'SBGR',
    cityZh: '圣保罗',
    cityEn: 'Sao Paulo',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    fifthFreedomStop: 'LEMD',
    vhhhEteMin: 905,
    notesZh: '第五航权经停马德里 LEMD 衔接南美经济中心',
    notesEn: 'Fifth-freedom via LEMD to South America hub',
  },
  {
    icao: 'SCEL',
    cityZh: '圣地亚哥',
    cityEn: 'Santiago',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    fifthFreedomStop: 'NZAA',
    vhhhEteMin: 890,
    notesZh: '南太平洋第五航权经停奥克兰 NZAA 延伸至智利',
    notesEn: 'South Pacific fifth-freedom via NZAA to Chile',
  },
  {
    icao: 'SAEZ',
    cityZh: '布宜诺斯艾利斯',
    cityEn: 'Buenos Aires',
    occRegion: '拉美/南美',
    catalogRegion: '南美',
    source: 'TYPE_B',
    demandTag: '新航点/第五航权开拓',
    fifthFreedomStop: 'NZAA',
    vhhhEteMin: 930,
    notesZh: '南美超远程开拓线（经停 NZAA 跨南极圈边缘）',
    notesEn: 'Southern-cone fifth-freedom via NZAA',
  },
];

export function mapCatalogRegionToOccRegion(region: Region, destIcao?: string): OccRegion {
  const icao = (destIcao || '').toUpperCase();
  if (region === '大中华') {
    if (icao.startsWith('RC')) return '日韩港台';
    return '中国大陆';
  }
  if (region === '日韩') return '日韩港台';
  if (region === '东南亚') return '东南亚';
  if (region === '大洋洲') return '大洋洲';
  if (region === '欧洲') return '欧洲';
  if (region === '北美') return '北美';
  if (region === '南美') return '拉美/南美';
  if (region === '中东' || region === '非洲') return '中东/非洲';
  return '欧洲';
}

export function estimateFlightMinutesFromNm(distanceNm: number): number {
  if (!Number.isFinite(distanceNm) || distanceNm <= 0) return 180;
  // Realistic cruise groundspeed ~455 kt + 25 min climb/descent/SID/STAR overhead
  return Math.max(70, Math.round((distanceNm / 455) * 60 + 25));
}

export function computeFtlSummary(
  logs: FlightLogEntry[],
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  profile: PilotProfile,
  standard: FtlStandard
): FtlSummary {
  const nowIso = getActiveClockIso(profile);
  const nowMs = new Date(nowIso).getTime();

  const picLogs = logs
    .filter((l) => l.crewRole !== 'DEADHEAD')
    .sort((a, b) => new Date(b.ataUtc || b.atdUtc).getTime() - new Date(a.ataUtc || a.atdUtc).getTime());

  const lastPicLog = picLogs[0];
  let restMinutes: number | null = null;
  if (lastPicLog) {
    const lastEndIso = lastPicLog.ataUtc || lastPicLog.atdUtc;
    const diff = Math.round((nowMs - new Date(lastEndIso).getTime()) / 60000);
    restMinutes = Math.max(0, diff);
  }

  const ms7d = 7 * 24 * 60 * 60 * 1000;
  const ms28d = 28 * 24 * 60 * 60 * 1000;

  let rolling7dMinutes = 0;
  let rolling28dMinutes = 0;

  for (const log of picLogs) {
    const tMs = new Date(log.ataUtc || log.atdUtc).getTime();
    if (Number.isNaN(tMs)) continue;
    const delta = nowMs - tMs;
    if (delta >= -60_000 && delta <= ms28d) {
      rolling28dMinutes += Math.max(0, log.durationMinutes || 0);
      if (delta <= ms7d) {
        rolling7dMinutes += Math.max(0, log.durationMinutes || 0);
      }
    }
  }

  const monthlyLimitMinutes = 6000; // 100h CAD 371 28-day flight time limit
  const monthlyQuotaPct = Math.min(100, Math.round((rolling28dMinutes / monthlyLimitMinutes) * 100));

  const longHaulRequiredRestMin = standard === 'STRICT' ? 36 * 60 : 24 * 60;
  const shortHaulRequiredRestMin = standard === 'STRICT' ? 14 * 60 : 12 * 60;

  const isRestedForLongHaul = restMinutes === null || restMinutes >= longHaulRequiredRestMin;
  const isRestedForShortHaul = restMinutes === null || restMinutes >= shortHaulRequiredRestMin;

  // Detect outstation-stranded aircraft (parked away from homeBase with no active task)
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const activeRegs = new Set<string>();
  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
    activeRegs.add((d.aircraftReg || '').toUpperCase());
    if (d.outbound?.aircraftReg) activeRegs.add(d.outbound.aircraftReg.toUpperCase());
    if (d.inbound?.aircraftReg) activeRegs.add(d.inbound.aircraftReg.toUpperCase());
  }

  const strandedAircraft = fleet.filter(
    (ac) =>
      ac.currentLocation &&
      ac.currentLocation.toUpperCase() !== homeBase &&
      !activeRegs.has(ac.registration.toUpperCase())
  );

  return {
    nowIso,
    standard,
    lastPicLog,
    restMinutes,
    longHaulRequiredRestMin,
    shortHaulRequiredRestMin,
    isRestedForLongHaul,
    isRestedForShortHaul,
    rolling7dMinutes,
    rolling28dMinutes,
    monthlyLimitMinutes,
    monthlyQuotaPct,
    strandedAircraft,
  };
}

function getPreferredTypesForMission(
  eteMinutes: number,
  demandTag: DemandTag,
  isCargo: boolean
): string[] {
  if (isCargo || demandTag === '货运刚需') {
    return ['B748F', 'B77W', 'A35K', 'A359'];
  }
  if (eteMinutes <= 210 && (demandTag === '旅游旺季加班' || demandTag === '日常客运刚需')) {
    return ['A21N', 'A333', 'A359', 'B77W'];
  }
  if (eteMinutes <= 360) {
    return ['A333', 'A21N', 'A359', 'B77W'];
  }
  if (eteMinutes <= 740) {
    return ['A359', 'B77W', 'A35K', 'A333'];
  }
  return ['A35K', 'A359', 'B77W'];
}

export function pickRecommendedAircraft(
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  profile: PilotProfile,
  eteMinutes: number,
  demandTag: DemandTag,
  isCargo: boolean,
  excludeRegs: Set<string>
): Aircraft | undefined {
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const airlineIcao = (profile.airlineIcao || 'CPA').toUpperCase();
  const busyRegs = new Set<string>();
  for (const d of dispatches) {
    if (d.status === 'COMPLETED') continue;
    busyRegs.add(d.aircraftReg.toUpperCase());
    if (d.outbound?.aircraftReg) busyRegs.add(d.outbound.aircraftReg.toUpperCase());
    if (d.inbound?.aircraftReg) busyRegs.add(d.inbound.aircraftReg.toUpperCase());
  }

  const idleBase = fleet.filter(
    (a) =>
      a.currentLocation.toUpperCase() === homeBase &&
      !busyRegs.has(a.registration.toUpperCase()) &&
      !excludeRegs.has(a.registration.toUpperCase())
  );

  const pool =
    idleBase.filter((a) => (a.airlineIcao || '').toUpperCase() === airlineIcao).length > 0
      ? idleBase.filter((a) => (a.airlineIcao || '').toUpperCase() === airlineIcao)
      : idleBase.length > 0
      ? idleBase
      : fleet;

  if (pool.length === 0) return undefined;

  const sortUnflownFirst = (list: Aircraft[]) =>
    [...list].sort((a, b) => {
      // 1. Prioritize 00h 00m unflown airframes
      const aZero = a.totalMinutes === 0 ? 0 : 1;
      const bZero = b.totalMinutes === 0 ? 0 : 1;
      if (aZero !== bZero) return aZero - bZero;
      // 2. Oldest lastFlownAt first
      const aMs = a.lastFlownAt ? new Date(a.lastFlownAt).getTime() : 0;
      const bMs = b.lastFlownAt ? new Date(b.lastFlownAt).getTime() : 0;
      if (aMs !== bMs) return aMs - bMs;
      // 3. Lowest total hours
      if (a.totalMinutes !== b.totalMinutes) return a.totalMinutes - b.totalMinutes;
      return a.registration.localeCompare(b.registration);
    });

  const preferredTypes = getPreferredTypesForMission(eteMinutes, demandTag, isCargo);
  for (const t of preferredTypes) {
    const matched = pool.filter((a) => a.type.toUpperCase() === t);
    if (matched.length > 0) {
      return sortUnflownFirst(matched)[0];
    }
  }

  return sortUnflownFirst(pool)[0];
}

function roundUpToNext15MinUtc(isoUtc: string, addMinutes: number): string {
  const baseMs = new Date(isoUtc).getTime() + addMinutes * 60_000;
  const stepMs = 15 * 60_000;
  const rounded = Math.ceil(baseMs / stepMs) * stepMs;
  return new Date(rounded).toISOString();
}

function getLocalHour24(isoUtc: string, icao: string, customAirports: Record<string, AirportMeta>): number {
  const parts = getAirportLocalParts(new Date(isoUtc), icao, customAirports);
  const hourStr = parts.timeShort.split(':')[0];
  const h = Number(hourStr);
  return Number.isFinite(h) ? h : 12;
}

function computeScheduleWithCurfewCheck(
  nowIso: string,
  destIcao: string,
  eteMinutes: number,
  dutyMode: OccMissionDutyMode,
  opsRestriction: string | undefined,
  customAirports: Record<string, AirportMeta>,
  staggerMinutes: number
): {
  reportUtc: string;
  outboundEtdUtc: string;
  outboundEtaUtc: string;
  turnaroundMinutes: number;
  inboundEtdUtc: string;
  inboundEtaUtc: string;
  fdpMinutes: number;
  curfewAdjusted: boolean;
} {
  let outboundEtdUtc = roundUpToNext15MinUtc(nowIso, 90 + staggerMinutes);
  let outboundEtaUtc = addMinutesUtc(outboundEtdUtc, eteMinutes);
  let curfewAdjusted = false;

  const hasNightRestriction = Boolean(
    opsRestriction &&
      /(宵禁|夜间|噪音|22:00|23:00|00:00|curfew|night|noise)/i.test(opsRestriction)
  );

  // If destination has night curfew/noise restriction and ETA lands in 22:00–05:59 local, shift ETD so arrival >= 06:30 LT
  if (hasNightRestriction) {
    const arrHour = getLocalHour24(outboundEtaUtc, destIcao, customAirports);
    if (arrHour >= 22 || arrHour < 6) {
      const hoursToAdd = arrHour >= 22 ? 24 - arrHour + 6.5 : 6.5 - arrHour;
      outboundEtdUtc = addMinutesUtc(outboundEtdUtc, Math.round(hoursToAdd * 60));
      outboundEtaUtc = addMinutesUtc(outboundEtdUtc, eteMinutes);
      curfewAdjusted = true;
    }
  }

  const isLongHaul = eteMinutes >= 360;
  let turnaroundMinutes = isLongHaul
    ? dutyMode === 'DH_PIC'
      ? 26 * 60 // Full 26h hotel rest before PIC return
      : 24 * 60
    : 105; // 1h45m standard regional turnaround

  let inboundEtdUtc = addMinutesUtc(outboundEtaUtc, turnaroundMinutes);
  if (hasNightRestriction) {
    const depHour = getLocalHour24(inboundEtdUtc, destIcao, customAirports);
    if (depHour >= 22 || depHour < 6) {
      const hoursToAdd = depHour >= 22 ? 24 - depHour + 6.5 : 6.5 - depHour;
      turnaroundMinutes += Math.round(hoursToAdd * 60);
      inboundEtdUtc = addMinutesUtc(outboundEtaUtc, turnaroundMinutes);
      curfewAdjusted = true;
    }
  }

  const inboundEtaUtc = addMinutesUtc(inboundEtdUtc, eteMinutes);
  const reportUtc = addMinutesUtc(outboundEtdUtc, -75);
  const blockMinutes = eteMinutes + 30;
  const fdpMinutes = isLongHaul
    ? 75 + blockMinutes // Single sector FDP with hotel rest
    : 75 + blockMinutes * 2 + turnaroundMinutes; // Same-day 2-sector FDP

  return {
    reportUtc,
    outboundEtdUtc,
    outboundEtaUtc,
    turnaroundMinutes,
    inboundEtdUtc,
    inboundEtaUtc,
    fdpMinutes,
    curfewAdjusted,
  };
}

export function resolveDutyRoles(
  mode: OccMissionDutyMode
): { outboundCrewRole: CrewRole; inboundCrewRole: CrewRole; tripType: TripType } {
  switch (mode) {
    case 'DH_PIC':
      return { outboundCrewRole: 'DEADHEAD', inboundCrewRole: 'PIC', tripType: 'ROUND_TRIP' };
    case 'PIC_DH':
      return { outboundCrewRole: 'PIC', inboundCrewRole: 'DEADHEAD', tripType: 'ROUND_TRIP' };
    case 'ONE_WAY_PIC':
      return { outboundCrewRole: 'PIC', inboundCrewRole: 'PIC', tripType: 'ONE_WAY_OUT' };
    case 'PIC_PIC':
    default:
      return { outboundCrewRole: 'PIC', inboundCrewRole: 'PIC', tripType: 'ROUND_TRIP' };
  }
}

function deterministicShuffle<T>(arr: T[], seed: number): T[] {
  const copy = [...arr];
  let s = (seed * 1664525 + 1013904223) >>> 0;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function generateOccMissions(
  profile: PilotProfile,
  routes: RoutePair[],
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  logs: FlightLogEntry[],
  customAirports: Record<string, AirportMeta>,
  options: OccFilterOptions,
  count = 4
): { ftl: FtlSummary; proposals: OccMissionProposal[] } {
  const ftl = computeFtlSummary(logs, fleet, dispatches, profile, options.standard);
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const originMeta = resolveAirportMeta(homeBase, customAirports);
  const airlinePrefix = profile.callsignPrefix || 'CX';

  const bucketDef =
    OCC_DURATION_BUCKETS.find((b) => b.id === options.durationBucket) || OCC_DURATION_BUCKETS[0];

  const matchesBucket = (eteMinutes: number): boolean => {
    if (options.durationBucket === 'ALL') return true;
    const metricVal = options.timeMetric === 'BLOCK' ? eteMinutes + 30 : eteMinutes;
    return metricVal >= bucketDef.minMinutes && metricVal <= bucketDef.maxMinutes;
  };

  const matchesRegion = (occRegion: OccRegion): boolean => {
    if (options.regions.length === 0) return true;
    return options.regions.includes(occRegion);
  };

  interface RawCandidate {
    key: string;
    source: 'CATALOG' | 'TYPE_A' | 'TYPE_B' | 'STRANDED';
    destIcao: string;
    cityZh: string;
    cityEn: string;
    occRegion: OccRegion;
    catalogRegion: Region;
    destTimezone: string;
    distanceNm: number;
    eteMinutes: number;
    demandTag: DemandTag;
    isCargo: boolean;
    opsRestriction?: string;
    fifthFreedomStop?: string;
    notes: string;
    existingRoute?: RoutePair;
    strandedAircraft?: Aircraft;
  }

  const candidates: RawCandidate[] = [];
  const catalogByDest = new Map<string, RoutePair>();
  for (const r of routes) {
    if (r.hubIcao.toUpperCase() === homeBase) {
      catalogByDest.set(r.destIcao.toUpperCase(), r);
    }
  }

  // Priority 0: Stranded outstation aircraft recovery (DH -> PIC return to homeBase)
  for (const ac of ftl.strandedAircraft) {
    const outstation = ac.currentLocation.toUpperCase();
    const meta = resolveAirportMeta(outstation, customAirports);
    const catalogMatch = catalogByDest.get(outstation);
    const gcNm =
      catalogMatch?.distanceNm ||
      calculateGreatCircleNm(homeBase, outstation, customAirports) ||
      2800;
    const eteMin = catalogMatch?.estMinutes || estimateFlightMinutesFromNm(gcNm);
    const occReg = catalogMatch
      ? mapCatalogRegionToOccRegion(catalogMatch.region, outstation)
      : '欧洲';
    if (matchesBucket(eteMin) && matchesRegion(occReg)) {
      candidates.push({
        key: `stranded-${ac.registration}-${outstation}`,
        source: 'STRANDED',
        destIcao: outstation,
        cityZh: catalogMatch?.city || meta.city,
        cityEn: meta.city,
        occRegion: occReg,
        catalogRegion: catalogMatch?.region || '自定义',
        destTimezone: meta.timezone || 'UTC',
        distanceNm: gcNm,
        eteMinutes: eteMin,
        demandTag: '外站滞留接机',
        isCargo: ac.type.toUpperCase().endsWith('F'),
        opsRestriction: catalogMatch?.opsRestriction,
        notes: `${ac.registration} (${ac.type}) 当前滞留外站 ${outstation}，建议置位接机飞返 ${homeBase}`,
        existingRoute: catalogMatch,
        strandedAircraft: ac,
      });
    }
  }

  // Layer 1: Existing User Route Catalog
  if (options.source === 'ALL' || options.source === 'CATALOG') {
    for (const r of routes) {
      if (r.hubIcao.toUpperCase() !== homeBase) continue;
      const occReg = mapCatalogRegionToOccRegion(r.region, r.destIcao);
      if (!matchesBucket(r.estMinutes) || !matchesRegion(occReg)) continue;
      const destMeta = resolveAirportMeta(r.destIcao, customAirports);
      const demandTag: DemandTag =
        r.estMinutes >= 660
          ? '日常客运刚需'
          : r.region === '日韩' || r.region === '东南亚'
          ? '旅游旺季加班'
          : '商旅会议加密';
      candidates.push({
        key: `cat-${r.id}`,
        source: 'CATALOG',
        destIcao: r.destIcao.toUpperCase(),
        cityZh: r.city,
        cityEn: destMeta.city || r.city,
        occRegion: occReg,
        catalogRegion: r.region,
        destTimezone: r.destTimezone || destMeta.timezone || 'UTC',
        distanceNm: r.distanceNm,
        eteMinutes: r.estMinutes,
        demandTag,
        isCargo: false,
        opsRestriction: r.opsRestriction,
        notes: r.notes || '航线库标准班次',
        existingRoute: r,
      });
    }
  }

  // Layer 2: Dynamic A/B Expansion Pool
  if (options.source === 'ALL' || options.source === 'TYPE_A' || options.source === 'TYPE_B') {
    for (const exp of OCC_EXPANSION_POOL) {
      if (options.source !== 'ALL' && exp.source !== options.source) continue;
      if (exp.icao === homeBase) continue;
      // Avoid duplicating if already in catalog when source === ALL (still allow if user explicitly filters TYPE_A/TYPE_B)
      const catalogDup = catalogByDest.get(exp.icao);
      if (catalogDup && options.source === 'ALL') continue;

      const destMeta = resolveAirportMeta(exp.icao, customAirports);
      const gcNm = calculateGreatCircleNm(homeBase, exp.icao, customAirports) || 3200;
      const eteMin =
        homeBase === 'VHHH' && exp.vhhhEteMin
          ? exp.vhhhEteMin
          : estimateFlightMinutesFromNm(gcNm);

      if (!matchesBucket(eteMin) || !matchesRegion(exp.occRegion)) continue;

      candidates.push({
        key: `exp-${exp.source}-${exp.icao}`,
        source: exp.source,
        destIcao: exp.icao,
        cityZh: exp.cityZh,
        cityEn: exp.cityEn,
        occRegion: exp.occRegion,
        catalogRegion: exp.catalogRegion,
        destTimezone: destMeta.timezone || 'UTC',
        distanceNm: gcNm,
        eteMinutes: eteMin,
        demandTag: exp.demandTag,
        isCargo: Boolean(exp.isCargo),
        opsRestriction: exp.opsRestriction,
        fifthFreedomStop: exp.fifthFreedomStop,
        notes: exp.notesZh,
        existingRoute: catalogDup,
      });
    }
  }

  // Separate priority stranded proposals from shuffled regular candidates
  const strandedCandidates = candidates.filter((c) => c.source === 'STRANDED');
  const regularCandidates = deterministicShuffle(
    candidates.filter((c) => c.source !== 'STRANDED'),
    options.seedOffset + 17
  );

  // Build diverse batch (prefer varied sources & regions when possible)
  const picked: RawCandidate[] = [];
  const usedDests = new Set<string>();

  for (const s of strandedCandidates) {
    if (picked.length >= count) break;
    if (!usedDests.has(s.destIcao)) {
      picked.push(s);
      usedDests.add(s.destIcao);
    }
  }

  // First pass: diversify by source & occRegion
  const seenBuckets = new Set<string>();
  for (const c of regularCandidates) {
    if (picked.length >= count) break;
    if (usedDests.has(c.destIcao)) continue;
    const divKey = `${c.source}-${c.occRegion}`;
    if (!seenBuckets.has(divKey)) {
      picked.push(c);
      usedDests.add(c.destIcao);
      seenBuckets.add(divKey);
    }
  }
  // Second pass: fill remaining slots up to `count`
  for (const c of regularCandidates) {
    if (picked.length >= count) break;
    if (usedDests.has(c.destIcao)) continue;
    picked.push(c);
    usedDests.add(c.destIcao);
  }

  const batchUsedFlightNos = new Set<string>();
  const batchUsedRegs = new Set<string>();

  const proposals: OccMissionProposal[] = picked.map((cand, idx) => {
    const destMeta = resolveAirportMeta(cand.destIcao, customAirports);

    // Determine duty mode
    let dutyMode: OccMissionDutyMode;
    let ftlRecommendedDhReason: string | undefined;

    if (cand.source === 'STRANDED') {
      dutyMode = options.dutyMode === 'SMART' ? 'DH_PIC' : options.dutyMode;
      ftlRecommendedDhReason = `外站 ${cand.destIcao} 滞留飞机接机：去程置位赴外站，休整后主飞返港`;
    } else if (options.dutyMode === 'SMART') {
      const isLongHaul = cand.eteMinutes >= 480;
      if (isLongHaul && !ftl.isRestedForLongHaul) {
        dutyMode = 'DH_PIC';
        const restStr = ftl.restMinutes !== null ? formatDurationMinutes(ftl.restMinutes) : '0h';
        ftlRecommendedDhReason = `当前已休 ${restStr}（未满 ${Math.round(
          ftl.longHaulRequiredRestMin / 60
        )}h 长途标准），推荐去程置位 + 外站满休后主飞返港`;
      } else if (cand.eteMinutes >= 780 && idx === picked.length - 1 && picked.length >= 3) {
        dutyMode = 'ONE_WAY_PIC';
      } else {
        dutyMode = 'PIC_PIC';
      }
    } else {
      dutyMode = options.dutyMode;
    }

    const { outboundCrewRole, inboundCrewRole } = resolveDutyRoles(dutyMode);

    // Allocate conflict-free flight numbers (Principle 15)
    let outboundFlightNo: string;
    let inboundFlightNo: string;
    if (cand.existingRoute) {
      outboundFlightNo = cand.existingRoute.outboundFlightNo;
      inboundFlightNo = cand.existingRoute.inboundFlightNo;
    } else {
      const safePair = suggestSafeFlightPair(airlinePrefix, cand.occRegion, routes, {
        isCargo: cand.isCargo,
        seedKey: `${cand.destIcao}-${cand.source}-${options.seedOffset}`,
        extraUsed: batchUsedFlightNos,
      });
      outboundFlightNo = safePair.outboundFlightNo;
      inboundFlightNo = safePair.inboundFlightNo;
    }
    batchUsedFlightNos.add(outboundFlightNo);
    batchUsedFlightNos.add(inboundFlightNo);

    // Pick aircraft
    const recommendedAc =
      cand.strandedAircraft ||
      pickRecommendedAircraft(
        fleet,
        dispatches,
        profile,
        cand.eteMinutes,
        cand.demandTag,
        cand.isCargo,
        batchUsedRegs
      );
    if (recommendedAc) {
      batchUsedRegs.add(recommendedAc.registration.toUpperCase());
    }

    const sched = computeScheduleWithCurfewCheck(
      ftl.nowIso,
      cand.destIcao,
      cand.eteMinutes,
      dutyMode,
      cand.opsRestriction,
      customAirports,
      idx * 45
    );

    return {
      id: `occ-${cand.key}-${options.seedOffset}-${idx}`,
      source: cand.source,
      originIcao: homeBase,
      originIata: originMeta.iata,
      destIcao: cand.destIcao,
      destIata: destMeta.iata || cand.destIcao.slice(1),
      cityZh: cand.cityZh,
      cityEn: cand.cityEn,
      occRegion: cand.occRegion,
      catalogRegion: cand.catalogRegion,
      destTimezone: cand.destTimezone,
      distanceNm: cand.distanceNm,
      eteMinutes: cand.eteMinutes,
      blockMinutes: cand.eteMinutes + 30,
      outboundFlightNo,
      inboundFlightNo,
      demandTag: cand.demandTag,
      isCargo: cand.isCargo,
      dutyMode,
      outboundCrewRole,
      inboundCrewRole,
      ftlRecommendedDhReason,
      recommendedAircraftReg: recommendedAc?.registration || fleet[0]?.registration || 'B-LXS',
      recommendedAircraftType: recommendedAc?.type || fleet[0]?.type || 'A35K',
      reportUtc: sched.reportUtc,
      outboundEtdUtc: sched.outboundEtdUtc,
      outboundEtaUtc: sched.outboundEtaUtc,
      turnaroundMinutes: sched.turnaroundMinutes,
      inboundEtdUtc: sched.inboundEtdUtc,
      inboundEtaUtc: sched.inboundEtaUtc,
      fdpMinutes: sched.fdpMinutes,
      curfewAdjusted: sched.curfewAdjusted,
      opsRestriction: cand.opsRestriction,
      fifthFreedomStop: cand.fifthFreedomStop,
      notes: cand.notes,
      existingRouteId: cand.existingRoute?.id,
      isNewRoute: !cand.existingRoute,
    };
  });

  return { ftl, proposals };
}

/**
 * Converts an OCC Mission Proposal into a standard RoutePair (when adding new routes to catalog)
 * and a standard DispatchTask ready for immediate execution.
 */
export function buildDispatchFromOccProposal(
  proposal: OccMissionProposal,
  overrides: {
    dutyMode: OccMissionDutyMode;
    aircraftReg: string;
    fleet: Aircraft[];
    airlineIcao?: string;
  }
): { task: DispatchTask; newRoute?: RoutePair; destAirportMeta?: AirportMeta } {
  const { outboundCrewRole, inboundCrewRole, tripType } = resolveDutyRoles(overrides.dutyMode);
  const ac = overrides.fleet.find(
    (a) => a.registration.toUpperCase() === overrides.aircraftReg.toUpperCase()
  );
  const reg = ac?.registration || overrides.aircraftReg || proposal.recommendedAircraftReg;
  const acType = ac?.type || proposal.recommendedAircraftType;
  const nowIso = new Date().toISOString();

  const routeId =
    proposal.existingRouteId ||
    `occ-route-${proposal.destIcao.toLowerCase()}-${Date.now()}`;

  const hLow = Math.max(1, Math.floor((proposal.eteMinutes - 15) / 60));
  const mLow = Math.max(0, Math.floor(((proposal.eteMinutes - 15) % 60) / 5) * 5);
  const hHigh = Math.floor((proposal.eteMinutes + 15) / 60);
  const mHigh = Math.floor(((proposal.eteMinutes + 15) % 60) / 5) * 5;
  const estFlightTimeDisplay = `${String(hLow).padStart(2, '0')}h${String(mLow).padStart(2, '0')}–${String(hHigh).padStart(2, '0')}h${String(mHigh).padStart(2, '0')}`;

  const newRoute: RoutePair | undefined = proposal.isNewRoute
    ? {
        id: routeId,
        airlineIcao: (overrides.airlineIcao || 'CPA').toUpperCase(),
        region: proposal.catalogRegion,
        city: proposal.cityZh,
        hubIcao: proposal.originIcao,
        hubIata: proposal.originIata,
        destIcao: proposal.destIcao,
        destIata: proposal.destIata,
        destTimezone: proposal.destTimezone,
        outboundFlightNo: proposal.outboundFlightNo,
        inboundFlightNo: proposal.inboundFlightNo,
        distanceNm: proposal.distanceNm,
        distanceDisplay: `~${proposal.distanceNm} NM`,
        estFlightTimeDisplay,
        estMinutes: proposal.eteMinutes,
        notes: proposal.notes,
        opsRestriction: proposal.opsRestriction,
        isCustom: true,
      }
    : undefined;

  const destAirportMeta: AirportMeta | undefined = proposal.isNewRoute
    ? {
        icao: proposal.destIcao,
        iata: proposal.destIata,
        city: proposal.cityZh,
        timezone: proposal.destTimezone,
      }
    : undefined;

  const remarkLine = [
    `[OCC ${proposal.demandTag}]`,
    proposal.fifthFreedomStop ? `5th Freedom via ${proposal.fifthFreedomStop}` : '',
    proposal.notes,
  ]
    .filter(Boolean)
    .join(' · ');

  const outboundPlan = {
    flightNo: proposal.outboundFlightNo,
    depIcao: proposal.originIcao,
    arrIcao: proposal.destIcao,
    aircraftReg: reg,
    aircraftType: acType,
    crewRole: outboundCrewRole,
    airacCycle: DEFAULT_AIRAC_CYCLE,
    routeString: '',
    routeTag: '标准航路' as const,
    etdUtc: proposal.outboundEtdUtc,
    etaUtc: proposal.outboundEtaUtc,
    remarks: remarkLine,
  };

  const inboundPlan =
    tripType === 'ROUND_TRIP'
      ? {
          flightNo: proposal.inboundFlightNo,
          depIcao: proposal.destIcao,
          arrIcao: proposal.originIcao,
          aircraftReg: reg,
          aircraftType: acType,
          crewRole: inboundCrewRole,
          airacCycle: DEFAULT_AIRAC_CYCLE,
          routeString: '',
          routeTag: '标准航路' as const,
          etdUtc: proposal.inboundEtdUtc,
          etaUtc: proposal.inboundEtaUtc,
          remarks: remarkLine,
        }
      : undefined;

  const task: DispatchTask = {
    id: `dsp-occ-${Date.now()}`,
    routeId,
    city: proposal.cityZh,
    region: proposal.catalogRegion,
    tripType,
    aircraftReg: reg,
    aircraftType: acType,
    outboundCrewRole,
    inboundCrewRole: tripType === 'ROUND_TRIP' ? inboundCrewRole : undefined,
    status: 'SCHEDULED',
    turnaroundMinutes: proposal.turnaroundMinutes,
    outbound: outboundPlan,
    inbound: inboundPlan,
    createdAtUtc: nowIso,
    updatedAtUtc: nowIso,
  };

  return { task, newRoute, destAirportMeta };
}

/**
 * Generates a free public SimBrief OFP pre-fill URL (zero API key required).
 */
export function buildSimbriefDispatchUrl(params: {
  airlineIcao: string;
  flightNo: string;
  origIcao: string;
  destIcao: string;
  aircraftType: string;
  aircraftReg: string;
}): string {
  const fltDigits = params.flightNo.replace(/^[A-Z]+/i, '').trim() || '101';
  const qs = new URLSearchParams({
    airline: (params.airlineIcao || 'CPA').toUpperCase(),
    fltnum: fltDigits,
    orig: params.origIcao.toUpperCase(),
    dest: params.destIcao.toUpperCase(),
    type: params.aircraftType.toUpperCase(),
    reg: params.aircraftReg.toUpperCase(),
  });
  return `https://dispatch.simbrief.com/options/custom?${qs.toString()}`;
}

/**
 * Zero-cost AI Bridge: exports structured OCC state & filters for pasting into any external AI chat.
 */
export function buildOccContextForAi(
  profile: PilotProfile,
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  ftl: FtlSummary,
  filters: OccFilterOptions
): string {
  const homeBase = (profile.homeBase || 'VHHH').toUpperCase();
  const busyRegs = new Set(
    dispatches
      .filter((d) => d.status !== 'COMPLETED')
      .flatMap((d) => [d.aircraftReg, d.outbound?.aircraftReg, d.inbound?.aircraftReg])
      .filter(Boolean)
      .map((r) => (r as string).toUpperCase())
  );

  const idleCounts: Record<string, number> = {};
  for (const a of fleet) {
    if (
      a.currentLocation.toUpperCase() === homeBase &&
      !busyRegs.has(a.registration.toUpperCase())
    ) {
      idleCounts[a.type] = (idleCounts[a.type] || 0) + 1;
    }
  }

  const lines = [
    `[MyEFB OCC Dispatch Context]`,
    `SimNow (UTC): ${ftl.nowIso}`,
    `Airline / Hub: ${profile.airlineName} (${profile.airlineIcao} / ${profile.callsignPrefix}) @ ${homeBase}`,
    `Last PIC Flight: ${
      ftl.lastPicLog
        ? `${ftl.lastPicLog.flightNo} ${ftl.lastPicLog.depIcao}->${ftl.lastPicLog.arrIcao} (${ftl.lastPicLog.aircraftReg}, ATA ${ftl.lastPicLog.ataUtc})`
        : 'None (fully rested)'
    }`,
    `Rest Since Last PIC: ${
      ftl.restMinutes !== null ? formatDurationMinutes(ftl.restMinutes) : 'Full Rest'
    } | FTL Standard: ${ftl.standard}`,
    `Rolling PIC Hours: 7d ${formatDurationMinutes(ftl.rolling7dMinutes)} | 28d ${formatDurationMinutes(
      ftl.rolling28dMinutes
    )} / 100h (${ftl.monthlyQuotaPct}%)`,
    `Idle Fleet at ${homeBase}: ${
      Object.entries(idleCounts)
        .map(([t, c]) => `${t}×${c}`)
        .join(', ') || 'None'
    }`,
    `Stranded Outstation Aircraft: ${
      ftl.strandedAircraft.length > 0
        ? ftl.strandedAircraft.map((a) => `${a.registration}(${a.type})@${a.currentLocation}`).join(', ')
        : 'None'
    }`,
    `Requested Filters: Duration=${filters.durationBucket}h (${filters.timeMetric}), Regions=${
      filters.regions.length > 0 ? filters.regions.join('/') : 'ALL'
    }, Source=${filters.source}, DutyMode=${filters.dutyMode}`,
    `Rule: Flight numbers MUST follow odd-outbound/even-inbound regional rules and MUST NOT conflict with real-world ${profile.callsignPrefix} mainline flight numbers.`,
    `Reply with JSON for MyEFB import: {"destIcao":"PHNL","city":"檀香山","outboundFlightNo":"CX809","inboundFlightNo":"CX808","aircraftReg":"B-LXS","dutyMode":"PIC_PIC","etdUtc":"${roundUpToNext15MinUtc(
      ftl.nowIso,
      90
    )}","turnaroundMinutes":1440,"demandTag":"旅游旺季加班","notes":"太平洋休闲线"}`,
  ];

  return lines.join('\n');
}

export interface ParsedAiMissionResult {
  proposal?: OccMissionProposal;
  warnings: FlightNumberGuardResult[];
  error?: string;
}

/**
 * Parses a compact JSON dispatch mission pasted from an external AI chat and validates it
 * against `flightNumberGuard` (UX Principle 15).
 */
export function parseAiMissionJson(
  rawText: string,
  profile: PilotProfile,
  routes: RoutePair[],
  fleet: Aircraft[],
  dispatches: DispatchTask[],
  customAirports: Record<string, AirportMeta>
): ParsedAiMissionResult {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  if (!cleaned) {
    return { warnings: [], error: '请先粘贴 JSON 任务单内容。' };
  }

  let parsed: Record<string, unknown>;
  try {
    const startIdx = cleaned.indexOf('{');
    const endIdx = cleaned.lastIndexOf('}');
    const jsonSlice = startIdx >= 0 && endIdx > startIdx ? cleaned.slice(startIdx, endIdx + 1) : cleaned;
    parsed = JSON.parse(jsonSlice) as Record<string, unknown>;
  } catch {
    return { warnings: [], error: 'JSON 解析失败，请确认格式为标准对象（含 destIcao、outboundFlightNo 等字段）。' };
  }

  const destIcao = String(parsed.destIcao || parsed.dest || '').trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(destIcao)) {
    return { warnings: [], error: '缺少合法的 4 位目的机场代码 destIcao（如 PHNL、LTFM）。' };
  }

  const homeBase = String(parsed.originIcao || profile.homeBase || 'VHHH').trim().toUpperCase();
  const originMeta = resolveAirportMeta(homeBase, customAirports);
  const destMeta = resolveAirportMeta(destIcao, customAirports);
  const existingRoute = routes.find(
    (r) => r.hubIcao.toUpperCase() === homeBase && r.destIcao.toUpperCase() === destIcao
  );

  const rawDuty = String(parsed.dutyMode || 'PIC_PIC').trim().toUpperCase();
  const dutyMode: OccMissionDutyMode =
    rawDuty === 'DH_PIC' || rawDuty === 'PIC_DH' || rawDuty === 'ONE_WAY_PIC'
      ? (rawDuty as OccMissionDutyMode)
      : 'PIC_PIC';
  const { outboundCrewRole, inboundCrewRole } = resolveDutyRoles(dutyMode);

  const gcNm =
    existingRoute?.distanceNm || calculateGreatCircleNm(homeBase, destIcao, customAirports) || 2500;
  const eteMinutes =
    Number(parsed.eteMinutes) > 30
      ? Math.round(Number(parsed.eteMinutes))
      : existingRoute?.estMinutes || estimateFlightMinutesFromNm(gcNm);

  const fallbackPair = suggestSafeFlightPair(
    profile.callsignPrefix || 'CX',
    existingRoute?.region || '欧洲',
    routes,
    { seedKey: destIcao }
  );

  const outboundFlightNo = String(
    parsed.outboundFlightNo || existingRoute?.outboundFlightNo || fallbackPair.outboundFlightNo
  )
    .trim()
    .toUpperCase();
  const inboundFlightNo = String(
    parsed.inboundFlightNo || existingRoute?.inboundFlightNo || fallbackPair.inboundFlightNo
  )
    .trim()
    .toUpperCase();

  // Validate against real-world flight number guard (ignore local duplicate if it matches this exact existingRoute)
  const outWarnings = checkFlightNumberConflicts(outboundFlightNo, routes, existingRoute?.id);
  const inWarnings = checkFlightNumberConflicts(inboundFlightNo, routes, existingRoute?.id);
  const warnings = [...outWarnings];
  for (const w of inWarnings) {
    if (!warnings.some((x) => x.flightNo === w.flightNo && x.kind === w.kind)) {
      warnings.push(w);
    }
  }

  const requestedReg = String(parsed.aircraftReg || '').trim().toUpperCase();
  const matchedAc =
    fleet.find((a) => a.registration.toUpperCase() === requestedReg) ||
    pickRecommendedAircraft(fleet, dispatches, profile, eteMinutes, '日常客运刚需', false, new Set());

  const nowIso = getActiveClockIso(profile);
  const etdRaw = typeof parsed.etdUtc === 'string' && !Number.isNaN(new Date(parsed.etdUtc).getTime())
    ? new Date(parsed.etdUtc).toISOString()
    : roundUpToNext15MinUtc(nowIso, 90);
  const outboundEtaUtc = addMinutesUtc(etdRaw, eteMinutes);
  const turnaroundMinutes =
    Number(parsed.turnaroundMinutes) >= 45
      ? Math.round(Number(parsed.turnaroundMinutes))
      : eteMinutes >= 360
      ? 1440
      : 105;
  const inboundEtdUtc = addMinutesUtc(outboundEtaUtc, turnaroundMinutes);
  const inboundEtaUtc = addMinutesUtc(inboundEtdUtc, eteMinutes);

  const cityZh = String(parsed.city || existingRoute?.city || destMeta.city || destIcao).trim();
  const catalogRegion: Region = existingRoute?.region || '自定义';
  const occRegion = mapCatalogRegionToOccRegion(catalogRegion, destIcao);

  const proposal: OccMissionProposal = {
    id: `occ-ai-${destIcao}-${Date.now()}`,
    source: existingRoute ? 'CATALOG' : 'TYPE_B',
    originIcao: homeBase,
    originIata: originMeta.iata,
    destIcao,
    destIata: destMeta.iata || destIcao.slice(1),
    cityZh,
    cityEn: destMeta.city || cityZh,
    occRegion,
    catalogRegion,
    destTimezone: destMeta.timezone || 'UTC',
    distanceNm: gcNm,
    eteMinutes,
    blockMinutes: eteMinutes + 30,
    outboundFlightNo,
    inboundFlightNo,
    demandTag: (String(parsed.demandTag || '商旅会议加密') as DemandTag),
    isCargo: (matchedAc?.type || '').toUpperCase().endsWith('F'),
    dutyMode,
    outboundCrewRole,
    inboundCrewRole,
    recommendedAircraftReg: matchedAc?.registration || requestedReg || 'B-LXS',
    recommendedAircraftType: matchedAc?.type || String(parsed.aircraftType || 'A35K'),
    reportUtc: addMinutesUtc(etdRaw, -75),
    outboundEtdUtc: etdRaw,
    outboundEtaUtc,
    turnaroundMinutes,
    inboundEtdUtc,
    inboundEtaUtc,
    fdpMinutes: eteMinutes >= 360 ? 75 + eteMinutes + 30 : 75 + (eteMinutes + 30) * 2 + turnaroundMinutes,
    curfewAdjusted: false,
    opsRestriction: typeof parsed.opsRestriction === 'string' ? parsed.opsRestriction : existingRoute?.opsRestriction,
    notes: String(parsed.notes || 'AI 协同排班导入任务').trim(),
    existingRouteId: existingRoute?.id,
    isNewRoute: !existingRoute,
  };

  return { proposal, warnings };
}
