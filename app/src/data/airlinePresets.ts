import { SEED_FLEET, SEED_ROUTES } from './seedData';
import type { Aircraft, PilotProfile, Region, RoutePair } from '../types/efb';

export interface AirlinePreset {
  id: string;
  airlineIcao: string;
  airlineName: string;
  airlineNameZh: string;
  callsignPrefix: string;
  homeBase: string;
  homeBaseIata: string;
  themeAccent: string;
  description: string;
  fleet: Aircraft[];
  routes: RoutePair[];
}

function makeAc(
  registration: string,
  type: string,
  typeName: string,
  airlineIcao: string,
  airlineName: string,
  homeBase: string,
  notes?: string
): Aircraft {
  return {
    registration,
    type,
    typeName,
    airlineIcao,
    airlineName,
    currentLocation: homeBase,
    totalMinutes: 0,
    totalCycles: 0,
    notes,
  };
}

function makeRoute(
  id: string,
  airlineIcao: string,
  region: Region,
  city: string,
  hubIcao: string,
  hubIata: string,
  destIcao: string,
  destIata: string,
  destTimezone: string,
  outboundFlightNo: string,
  inboundFlightNo: string,
  distanceNm: number,
  estMinutes: number,
  notes = ''
): RoutePair {
  const h = Math.floor(estMinutes / 60);
  const m = estMinutes % 60;
  const estStr = `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`;
  return {
    id,
    airlineIcao,
    region,
    city,
    hubIcao,
    hubIata,
    destIcao,
    destIata,
    destTimezone,
    outboundFlightNo,
    inboundFlightNo,
    distanceNm,
    distanceDisplay: `~${distanceNm} NM`,
    estFlightTimeDisplay: estStr,
    estMinutes,
    notes,
    source: 'SEED',
  };
}

export const DEFAULT_PILOT_PROFILE: PilotProfile = {
  homeBase: 'VHHH',
  clockAirportIcao: 'VHHH',
  activeAirlineId: 'cpa',
  airlineIcao: 'CPA',
  airlineName: 'Cathay Pacific',
  callsignPrefix: 'CX',
  themeAccent: '#006564',
  clockMode: 'SIM',
  simAnchorUtc: new Date().toISOString(),
  realAnchorMs: Date.now(),
  simRate: 1,
  simPaused: false,
  simbriefUsername: '',
  simbriefUnits: 'KGS',
  simbriefAirframesByType: {},
  pilotDivision: 'ALL',
  typeRatings: [],
  livingFleetEnabled: true,
  pilotMode: 'CAREER',
  onboardingCompleted: false,
  avoidRussianAirspace: true,
  telemetryEnabled: false,
  telemetryAutoSyncSimTime: false,
  telemetryMode: 'OFF',
  telemetryLocalPort: 18765,
};

export const AIRLINE_PRESETS: AirlinePreset[] = [
  // 1. Cathay Pacific (Full 182 Mainline Jets: 162 PAX + 20 Cargo & 36 Routes)
  {
    id: 'cpa',
    airlineIcao: 'CPA',
    airlineName: 'Cathay Pacific',
    airlineNameZh: '国泰航空',
    callsignPrefix: 'CX',
    homeBase: 'VHHH',
    homeBaseIata: 'HKG',
    themeAccent: '#006564',
    description: '182 架主线机队（162 客 + 20 货 · 8 机型）与 36 组往返航线',
    fleet: SEED_FLEET.map((a) => ({
      ...a,
      airlineIcao: 'CPA',
      airlineName: 'Cathay Pacific',
    })),
    routes: SEED_ROUTES.map((r) => ({ ...r, airlineIcao: 'CPA', source: 'SEED' as const })),
  },

  // 2. ANA (RJTT)
  {
    id: 'ana',
    airlineIcao: 'ANA',
    airlineName: 'All Nippon Airways',
    airlineNameZh: '全日空 ANA',
    callsignPrefix: 'NH',
    homeBase: 'RJTT',
    homeBaseIata: 'HND',
    themeAccent: '#1D4ED8',
    description: '东京羽田枢纽 · B787 / B77W / A380 跨太平洋与欧洲干线',
    fleet: [
      makeAc('JA895A', 'B789', 'Boeing 787-9', 'ANA', 'All Nippon Airways', 'RJTT'),
      makeAc('JA936A', 'B789', 'Boeing 787-9', 'ANA', 'All Nippon Airways', 'RJTT'),
      makeAc('JA784A', 'B77W', 'Boeing 777-300ER', 'ANA', 'All Nippon Airways', 'RJTT'),
      makeAc('JA795A', 'B77W', 'Boeing 777-300ER', 'ANA', 'All Nippon Airways', 'RJTT'),
      makeAc('JA381A', 'A388', 'Airbus A380-800', 'ANA', 'All Nippon Airways', 'RJTT', 'FLYING HONU 蓝海龟'),
      makeAc('JA871A', 'B788', 'Boeing 787-8', 'ANA', 'All Nippon Airways', 'RJTT'),
    ],
    routes: [
      makeRoute('ana-egll', 'ANA', '欧洲', '伦敦希思罗', 'RJTT', 'HND', 'EGLL', 'LHR', 'Europe/London', 'NH211', 'NH212', 5180, 780),
      makeRoute('ana-kjfk', 'ANA', '北美', '纽约肯尼迪', 'RJTT', 'HND', 'KJFK', 'JFK', 'America/New_York', 'NH110', 'NH109', 5860, 780),
      makeRoute('ana-klax', 'ANA', '北美', '洛杉矶', 'RJTT', 'HND', 'KLAX', 'LAX', 'America/Los_Angeles', 'NH106', 'NH105', 4750, 620),
      makeRoute('ana-eddf', 'ANA', '欧洲', '法兰克福', 'RJTT', 'HND', 'EDDF', 'FRA', 'Europe/Berlin', 'NH203', 'NH204', 5060, 760),
      makeRoute('ana-wsss', 'ANA', '东南亚', '新加坡', 'RJTT', 'HND', 'WSSS', 'SIN', 'Asia/Singapore', 'NH841', 'NH842', 2860, 410),
      makeRoute('ana-yssy', 'ANA', '大洋洲', '悉尼', 'RJTT', 'HND', 'YSSY', 'SYD', 'Australia/Sydney', 'NH879', 'NH880', 4210, 570),
    ],
  },

  // 3. Lufthansa (EDDF)
  {
    id: 'dlh',
    airlineIcao: 'DLH',
    airlineName: 'Lufthansa',
    airlineNameZh: '汉莎航空',
    callsignPrefix: 'LH',
    homeBase: 'EDDF',
    homeBaseIata: 'FRA',
    themeAccent: '#0F3D73',
    description: '法兰克福枢纽 · B747-8i / A350-900 / A380 欧亚美干线',
    fleet: [
      makeAc('D-ABYA', 'B748', 'Boeing 747-8i', 'DLH', 'Lufthansa', 'EDDF', 'Queen of the Skies'),
      makeAc('D-ABYT', 'B748', 'Boeing 747-8i', 'DLH', 'Lufthansa', 'EDDF', 'Retro Livery'),
      makeAc('D-AIXA', 'A359', 'Airbus A350-900', 'DLH', 'Lufthansa', 'EDDF'),
      makeAc('D-AIXV', 'A359', 'Airbus A350-900', 'DLH', 'Lufthansa', 'EDDF'),
      makeAc('D-AIMA', 'A388', 'Airbus A380-800', 'DLH', 'Lufthansa', 'EDDF'),
      makeAc('D-ABVM', 'B744', 'Boeing 747-400', 'DLH', 'Lufthansa', 'EDDF'),
    ],
    routes: [
      makeRoute('dlh-kjfk', 'DLH', '北美', '纽约肯尼迪', 'EDDF', 'FRA', 'KJFK', 'JFK', 'America/New_York', 'LH400', 'LH401', 3350, 490),
      makeRoute('dlh-kord', 'DLH', '北美', '芝加哥', 'EDDF', 'FRA', 'KORD', 'ORD', 'America/Chicago', 'LH430', 'LH431', 3770, 540),
      makeRoute('dlh-vhhh', 'DLH', '大中华', '香港', 'EDDF', 'FRA', 'VHHH', 'HKG', 'Asia/Hong_Kong', 'LH796', 'LH797', 4950, 690),
      makeRoute('dlh-rjaa', 'DLH', '日韩', '东京羽田', 'EDDF', 'FRA', 'RJTT', 'HND', 'Asia/Tokyo', 'LH716', 'LH717', 5060, 740),
      makeRoute('dlh-wsss', 'DLH', '东南亚', '新加坡', 'EDDF', 'FRA', 'WSSS', 'SIN', 'Asia/Singapore', 'LH778', 'LH779', 5550, 730),
      makeRoute('dlh-sbgr', 'DLH', '南美', '圣保罗', 'EDDF', 'FRA', 'SBGR', 'GRU', 'America/Sao_Paulo', 'LH506', 'LH507', 5280, 700),
    ],
  },

  // 4. Emirates (OMDB)
  {
    id: 'uae',
    airlineIcao: 'UAE',
    airlineName: 'Emirates',
    airlineNameZh: '阿联酋航空',
    callsignPrefix: 'EK',
    homeBase: 'OMDB',
    homeBaseIata: 'DXB',
    themeAccent: '#B91C1C',
    description: '迪拜枢纽 · A380 & B777-300ER 全球超远程枢纽航网',
    fleet: [
      makeAc('A6-EEU', 'A388', 'Airbus A380-800', 'UAE', 'Emirates', 'OMDB'),
      makeAc('A6-EVS', 'A388', 'Airbus A380-800', 'UAE', 'Emirates', 'OMDB'),
      makeAc('A6-EPW', 'B77W', 'Boeing 777-300ER', 'UAE', 'Emirates', 'OMDB'),
      makeAc('A6-ENQ', 'B77W', 'Boeing 777-300ER', 'UAE', 'Emirates', 'OMDB'),
      makeAc('A6-EXA', 'A359', 'Airbus A350-900', 'UAE', 'Emirates', 'OMDB'),
      makeAc('A6-EWE', 'B77L', 'Boeing 777-200LR', 'UAE', 'Emirates', 'OMDB'),
    ],
    routes: [
      makeRoute('uae-egll', 'UAE', '欧洲', '伦敦希思罗', 'OMDB', 'DXB', 'EGLL', 'LHR', 'Europe/London', 'EK001', 'EK002', 2970, 440),
      makeRoute('uae-kjfk', 'UAE', '北美', '纽约肯尼迪', 'OMDB', 'DXB', 'KJFK', 'JFK', 'America/New_York', 'EK201', 'EK202', 5940, 840),
      makeRoute('uae-vhhh', 'UAE', '大中华', '香港', 'OMDB', 'DXB', 'VHHH', 'HKG', 'Asia/Hong_Kong', 'EK380', 'EK381', 3190, 450),
      makeRoute('uae-yssy', 'UAE', '大洋洲', '悉尼', 'OMDB', 'DXB', 'YSSY', 'SYD', 'Australia/Sydney', 'EK414', 'EK415', 6500, 830),
      makeRoute('uae-nzaa', 'UAE', '大洋洲', '奥克兰', 'OMDB', 'DXB', 'NZAA', 'AKL', 'Pacific/Auckland', 'EK448', 'EK449', 7660, 960),
      makeRoute('uae-wsss', 'UAE', '东南亚', '新加坡', 'OMDB', 'DXB', 'WSSS', 'SIN', 'Asia/Singapore', 'EK354', 'EK355', 3150, 430),
    ],
  },

  // 5. China Southern (ZGGG)
  {
    id: 'csn',
    airlineIcao: 'CSN',
    airlineName: 'China Southern',
    airlineNameZh: '中国南方航空',
    callsignPrefix: 'CZ',
    homeBase: 'ZGGG',
    homeBaseIata: 'CAN',
    themeAccent: '#0284C7',
    description: '广州白云枢纽 · A350-900 / B787-9 / B77W 洲际长航线',
    fleet: [
      makeAc('B-308T', 'A359', 'Airbus A350-900', 'CSN', 'China Southern', 'ZGGG'),
      makeAc('B-324R', 'A359', 'Airbus A350-900', 'CSN', 'China Southern', 'ZGGG'),
      makeAc('B-1297', 'B789', 'Boeing 787-9', 'CSN', 'China Southern', 'ZGGG'),
      makeAc('B-2099', 'B77W', 'Boeing 777-300ER', 'CSN', 'China Southern', 'ZGGG'),
      makeAc('B-200A', 'B77W', 'Boeing 777-300ER', 'CSN', 'China Southern', 'ZGGG'),
      makeAc('B-320D', 'A21N', 'Airbus A321neo', 'CSN', 'China Southern', 'ZGGG'),
    ],
    routes: [
      makeRoute('csn-yssy', 'CSN', '大洋洲', '悉尼', 'ZGGG', 'CAN', 'YSSY', 'SYD', 'Australia/Sydney', 'CZ325', 'CZ326', 4050, 550),
      makeRoute('csn-nzaa', 'CSN', '大洋洲', '奥克兰', 'ZGGG', 'CAN', 'NZAA', 'AKL', 'Pacific/Auckland', 'CZ305', 'CZ306', 5020, 660),
      makeRoute('csn-eham', 'CSN', '欧洲', '阿姆斯特丹', 'ZGGG', 'CAN', 'EHAM', 'AMS', 'Europe/Amsterdam', 'CZ307', 'CZ308', 4940, 710),
      makeRoute('csn-egll', 'CSN', '欧洲', '伦敦希思罗', 'ZGGG', 'CAN', 'EGLL', 'LHR', 'Europe/London', 'CZ303', 'CZ304', 5130, 740),
      makeRoute('csn-klax', 'CSN', '北美', '洛杉矶', 'ZGGG', 'CAN', 'KLAX', 'LAX', 'America/Los_Angeles', 'CZ327', 'CZ328', 6260, 790),
      makeRoute('csn-cyvr', 'CSN', '北美', '温哥华', 'ZGGG', 'CAN', 'CYVR', 'YVR', 'America/Vancouver', 'CZ329', 'CZ330', 5510, 710),
    ],
  },

  // 6. Air China (ZBAA)
  {
    id: 'cca',
    airlineIcao: 'CCA',
    airlineName: 'Air China',
    airlineNameZh: '中国国际航空',
    callsignPrefix: 'CA',
    homeBase: 'ZBAA',
    homeBaseIata: 'PEK',
    themeAccent: '#DC2626',
    description: '北京首都枢纽 · B747-8i / A350-900 / B77W 旗舰洲际航线',
    fleet: [
      makeAc('B-2479', 'B748', 'Boeing 747-8i', 'CCA', 'Air China', 'ZBAA', '国航旗舰专机同型'),
      makeAc('B-2486', 'B748', 'Boeing 747-8i', 'CCA', 'Air China', 'ZBAA'),
      makeAc('B-1086', 'A359', 'Airbus A350-900', 'CCA', 'Air China', 'ZBAA'),
      makeAc('B-308M', 'A359', 'Airbus A350-900', 'CCA', 'Air China', 'ZBAA'),
      makeAc('B-2035', 'B77W', 'Boeing 777-300ER', 'CCA', 'Air China', 'ZBAA'),
      makeAc('B-7878', 'B789', 'Boeing 787-9', 'CCA', 'Air China', 'ZBAA'),
    ],
    routes: [
      makeRoute('cca-eddf', 'CCA', '欧洲', '法兰克福', 'ZBAA', 'PEK', 'EDDF', 'FRA', 'Europe/Berlin', 'CA931', 'CA932', 4210, 610),
      makeRoute('cca-egll', 'CCA', '欧洲', '伦敦希思罗', 'ZBAA', 'PEK', 'EGLL', 'LHR', 'Europe/London', 'CA937', 'CA938', 4400, 640),
      makeRoute('cca-lfpg', 'CCA', '欧洲', '巴黎戴高乐', 'ZBAA', 'PEK', 'LFPG', 'CDG', 'Europe/Paris', 'CA933', 'CA934', 4420, 640),
      makeRoute('cca-kjfk', 'CCA', '北美', '纽约肯尼迪', 'ZBAA', 'PEK', 'KJFK', 'JFK', 'America/New_York', 'CA981', 'CA982', 5930, 800),
      makeRoute('cca-klax', 'CCA', '北美', '洛杉矶', 'ZBAA', 'PEK', 'KLAX', 'LAX', 'America/Los_Angeles', 'CA983', 'CA984', 5430, 720),
      makeRoute('cca-rjaa', 'CCA', '日韩', '东京成田', 'ZBAA', 'PEK', 'RJAA', 'NRT', 'Asia/Tokyo', 'CA925', 'CA926', 1150, 200),
    ],
  },

  // 7. China Eastern (ZSPD)
  {
    id: 'ces',
    airlineIcao: 'CES',
    airlineName: 'China Eastern',
    airlineNameZh: '中国东方航空',
    callsignPrefix: 'MU',
    homeBase: 'ZSPD',
    homeBaseIata: 'PVG',
    themeAccent: '#2563EB',
    description: '上海浦东枢纽 · A350-900 / B77W / B789 亚欧美澳干线',
    fleet: [
      makeAc('B-304D', 'A359', 'Airbus A350-900', 'CES', 'China Eastern', 'ZSPD'),
      makeAc('B-323H', 'A359', 'Airbus A350-900', 'CES', 'China Eastern', 'ZSPD'),
      makeAc('B-2001', 'B77W', 'Boeing 777-300ER', 'CES', 'China Eastern', 'ZSPD'),
      makeAc('B-2022', 'B77W', 'Boeing 777-300ER', 'CES', 'China Eastern', 'ZSPD'),
      makeAc('B-1111', 'B789', 'Boeing 787-9', 'CES', 'China Eastern', 'ZSPD'),
      makeAc('B-919A', 'C919', 'COMAC C919', 'CES', 'China Eastern', 'ZSPD', '国产大飞机'),
    ],
    routes: [
      makeRoute('ces-lfpg', 'CES', '欧洲', '巴黎戴高乐', 'ZSPD', 'PVG', 'LFPG', 'CDG', 'Europe/Paris', 'MU553', 'MU554', 5010, 720),
      makeRoute('ces-egll', 'CES', '欧洲', '伦敦希思罗', 'ZSPD', 'PVG', 'EGLL', 'LHR', 'Europe/London', 'MU551', 'MU552', 4980, 720),
      makeRoute('ces-yssy', 'CES', '大洋洲', '悉尼', 'ZSPD', 'PVG', 'YSSY', 'SYD', 'Australia/Sydney', 'MU561', 'MU562', 4250, 580),
      makeRoute('ces-klax', 'CES', '北美', '洛杉矶', 'ZSPD', 'PVG', 'KLAX', 'LAX', 'America/Los_Angeles', 'MU583', 'MU584', 5630, 730),
      makeRoute('ces-kjfk', 'CES', '北美', '纽约肯尼迪', 'ZSPD', 'PVG', 'KJFK', 'JFK', 'America/New_York', 'MU587', 'MU588', 6410, 860),
      makeRoute('ces-wsss', 'CES', '东南亚', '新加坡', 'ZSPD', 'PVG', 'WSSS', 'SIN', 'Asia/Singapore', 'MU567', 'MU568', 2050, 310),
    ],
  },

  // 8. EVA Air (RCTP)
  {
    id: 'eva',
    airlineIcao: 'EVA',
    airlineName: 'EVA Air',
    airlineNameZh: '长荣航空',
    callsignPrefix: 'BR',
    homeBase: 'RCTP',
    homeBaseIata: 'TPE',
    themeAccent: '#15803D',
    description: '台北桃园枢纽 · B77W / B787-10 / B787-9 跨太平洋主力',
    fleet: [
      makeAc('B-16701', 'B77W', 'Boeing 777-300ER', 'EVA', 'EVA Air', 'RCTP'),
      makeAc('B-16740', 'B77W', 'Boeing 777-300ER', 'EVA', 'EVA Air', 'RCTP'),
      makeAc('B-17801', 'B78X', 'Boeing 787-10', 'EVA', 'EVA Air', 'RCTP'),
      makeAc('B-17881', 'B789', 'Boeing 787-9', 'EVA', 'EVA Air', 'RCTP'),
      makeAc('B-16331', 'A333', 'Airbus A330-300', 'EVA', 'EVA Air', 'RCTP'),
      makeAc('B-16207', 'A321', 'Airbus A321-200', 'EVA', 'EVA Air', 'RCTP'),
    ],
    routes: [
      makeRoute('eva-klax', 'EVA', '北美', '洛杉矶', 'RCTP', 'TPE', 'KLAX', 'LAX', 'America/Los_Angeles', 'BR012', 'BR011', 5900, 740),
      makeRoute('eva-ksfo', 'EVA', '北美', '旧金山', 'RCTP', 'TPE', 'KSFO', 'SFO', 'America/Los_Angeles', 'BR018', 'BR017', 5610, 710),
      makeRoute('eva-kjfk', 'EVA', '北美', '纽约肯尼迪', 'RCTP', 'TPE', 'KJFK', 'JFK', 'America/New_York', 'BR032', 'BR031', 6770, 900),
      makeRoute('eva-loww', 'EVA', '欧洲', '维也纳', 'RCTP', 'TPE', 'LOWW', 'VIE', 'Europe/Vienna', 'BR065', 'BR066', 4850, 740),
      makeRoute('eva-lfpg', 'EVA', '欧洲', '巴黎戴高乐', 'RCTP', 'TPE', 'LFPG', 'CDG', 'Europe/Paris', 'BR087', 'BR088', 5300, 790),
      makeRoute('eva-rjaa', 'EVA', '日韩', '东京成田', 'RCTP', 'TPE', 'RJAA', 'NRT', 'Asia/Tokyo', 'BR198', 'BR197', 1180, 195),
    ],
  },

  // 9. STARLUX (RCTP)
  {
    id: 'sjx',
    airlineIcao: 'SJX',
    airlineName: 'STARLUX Airlines',
    airlineNameZh: '星宇航空',
    callsignPrefix: 'JX',
    homeBase: 'RCTP',
    homeBaseIata: 'TPE',
    themeAccent: '#B45309',
    description: '台北桃园枢纽 · 全空客 A350-900 / A330neo / A321neo 精品航网',
    fleet: [
      makeAc('B-58501', 'A359', 'Airbus A350-900', 'SJX', 'STARLUX Airlines', 'RCTP', '星宇首架 A359'),
      makeAc('B-58503', 'A359', 'Airbus A350-900', 'SJX', 'STARLUX Airlines', 'RCTP'),
      makeAc('B-58505', 'A359', 'Airbus A350-900', 'SJX', 'STARLUX Airlines', 'RCTP'),
      makeAc('B-58301', 'A339', 'Airbus A330-900neo', 'SJX', 'STARLUX Airlines', 'RCTP'),
      makeAc('B-58201', 'A21N', 'Airbus A321neo', 'SJX', 'STARLUX Airlines', 'RCTP'),
      makeAc('B-58211', 'A21N', 'Airbus A321neo', 'SJX', 'STARLUX Airlines', 'RCTP'),
    ],
    routes: [
      makeRoute('sjx-klax', 'SJX', '北美', '洛杉矶', 'RCTP', 'TPE', 'KLAX', 'LAX', 'America/Los_Angeles', 'JX002', 'JX001', 5900, 740),
      makeRoute('sjx-ksfo', 'SJX', '北美', '旧金山', 'RCTP', 'TPE', 'KSFO', 'SFO', 'America/Los_Angeles', 'JX012', 'JX011', 5610, 710),
      makeRoute('sjx-ksea', 'SJX', '北美', '西雅图', 'RCTP', 'TPE', 'KSEA', 'SEA', 'America/Los_Angeles', 'JX032', 'JX031', 5270, 680),
      makeRoute('sjx-rjaa', 'SJX', '日韩', '东京成田', 'RCTP', 'TPE', 'RJAA', 'NRT', 'Asia/Tokyo', 'JX800', 'JX801', 1180, 195),
      makeRoute('sjx-wsss', 'SJX', '东南亚', '新加坡', 'RCTP', 'TPE', 'WSSS', 'SIN', 'Asia/Singapore', 'JX771', 'JX772', 1750, 275),
      makeRoute('sjx-vtbs', 'SJX', '东南亚', '曼谷素万那普', 'RCTP', 'TPE', 'VTBS', 'BKK', 'Asia/Bangkok', 'JX741', 'JX742', 1350, 225),
    ],
  },

  // 10. Singapore Airlines (WSSS)
  {
    id: 'sia',
    airlineIcao: 'SIA',
    airlineName: 'Singapore Airlines',
    airlineNameZh: '新加坡航空',
    callsignPrefix: 'SQ',
    homeBase: 'WSSS',
    homeBaseIata: 'SIN',
    themeAccent: '#CA8A04',
    description: '新加坡樟宜枢纽 · A350-900ULR / A380 / B77W 全球超长航线',
    fleet: [
      makeAc('9V-SGA', 'A359', 'Airbus A350-900ULR', 'SIA', 'Singapore Airlines', 'WSSS', '全球最长航线专属机型'),
      makeAc('9V-SMA', 'A359', 'Airbus A350-900', 'SIA', 'Singapore Airlines', 'WSSS'),
      makeAc('9V-SKU', 'A388', 'Airbus A380-800', 'SIA', 'Singapore Airlines', 'WSSS'),
      makeAc('9V-SWV', 'B77W', 'Boeing 777-300ER', 'SIA', 'Singapore Airlines', 'WSSS'),
      makeAc('9V-SCA', 'B78X', 'Boeing 787-10', 'SIA', 'Singapore Airlines', 'WSSS'),
      makeAc('9V-SJE', 'A359', 'Airbus A350-900', 'SIA', 'Singapore Airlines', 'WSSS'),
    ],
    routes: [
      makeRoute('sia-kjfk', 'SIA', '北美', '纽约肯尼迪', 'WSSS', 'SIN', 'KJFK', 'JFK', 'America/New_York', 'SQ024', 'SQ023', 8280, 1110, '全球最长商业直飞航线'),
      makeRoute('sia-egll', 'SIA', '欧洲', '伦敦希思罗', 'WSSS', 'SIN', 'EGLL', 'LHR', 'Europe/London', 'SQ322', 'SQ321', 5880, 820),
      makeRoute('sia-eddf', 'SIA', '欧洲', '法兰克福', 'WSSS', 'SIN', 'EDDF', 'FRA', 'Europe/Berlin', 'SQ026', 'SQ025', 5550, 770),
      makeRoute('sia-yssy', 'SIA', '大洋洲', '悉尼', 'WSSS', 'SIN', 'YSSY', 'SYD', 'Australia/Sydney', 'SQ231', 'SQ232', 3400, 470),
      makeRoute('sia-rjtt', 'SIA', '日韩', '东京羽田', 'WSSS', 'SIN', 'RJTT', 'HND', 'Asia/Tokyo', 'SQ634', 'SQ635', 2860, 410),
      makeRoute('sia-vhhh', 'SIA', '大中华', '香港', 'WSSS', 'SIN', 'VHHH', 'HKG', 'Asia/Hong_Kong', 'SQ892', 'SQ893', 1380, 235),
    ],
  },

  // 11. Philippine Airlines (RPLL)
  {
    id: 'pal',
    airlineIcao: 'PAL',
    airlineName: 'Philippine Airlines',
    airlineNameZh: '菲律宾航空',
    callsignPrefix: 'PR',
    homeBase: 'RPLL',
    homeBaseIata: 'MNL',
    themeAccent: '#1E40AF',
    description: '马尼拉枢纽 · A350-900 / B777-300ER 跨太平洋与中东航线',
    fleet: [
      makeAc('RP-C3501', 'A359', 'Airbus A350-900', 'PAL', 'Philippine Airlines', 'RPLL'),
      makeAc('RP-C3508', 'A359', 'Airbus A350-900', 'PAL', 'Philippine Airlines', 'RPLL'),
      makeAc('RP-C7772', 'B77W', 'Boeing 777-300ER', 'PAL', 'Philippine Airlines', 'RPLL'),
      makeAc('RP-C7781', 'B77W', 'Boeing 777-300ER', 'PAL', 'Philippine Airlines', 'RPLL'),
      makeAc('RP-C8780', 'A333', 'Airbus A330-300', 'PAL', 'Philippine Airlines', 'RPLL'),
      makeAc('RP-C9930', 'A21N', 'Airbus A321neo', 'PAL', 'Philippine Airlines', 'RPLL'),
    ],
    routes: [
      makeRoute('pal-klax', 'PAL', '北美', '洛杉矶', 'RPLL', 'MNL', 'KLAX', 'LAX', 'America/Los_Angeles', 'PR102', 'PR103', 6340, 810),
      makeRoute('pal-ksfo', 'PAL', '北美', '旧金山', 'RPLL', 'MNL', 'KSFO', 'SFO', 'America/Los_Angeles', 'PR104', 'PR105', 6060, 770),
      makeRoute('pal-cyvr', 'PAL', '北美', '温哥华', 'RPLL', 'MNL', 'CYVR', 'YVR', 'America/Vancouver', 'PR116', 'PR117', 5700, 730),
      makeRoute('pal-kjfk', 'PAL', '北美', '纽约肯尼迪', 'RPLL', 'MNL', 'KJFK', 'JFK', 'America/New_York', 'PR126', 'PR127', 7380, 980),
      makeRoute('pal-yssy', 'PAL', '大洋洲', '悉尼', 'RPLL', 'MNL', 'YSSY', 'SYD', 'Australia/Sydney', 'PR211', 'PR212', 3380, 480),
      makeRoute('pal-rjaa', 'PAL', '日韩', '东京成田', 'RPLL', 'MNL', 'RJAA', 'NRT', 'Asia/Tokyo', 'PR432', 'PR431', 1650, 260),
    ],
  },

  // 12. British Airways (EGLL)
  {
    id: 'baw',
    airlineIcao: 'BAW',
    airlineName: 'British Airways',
    airlineNameZh: '英国航空',
    callsignPrefix: 'BA',
    homeBase: 'EGLL',
    homeBaseIata: 'LHR',
    themeAccent: '#1D4ED8',
    description: '伦敦希思罗枢纽 · A350-1000 / B787-9 / A380 跨大西洋与亚太航网',
    fleet: [
      makeAc('G-XWBA', 'A35K', 'Airbus A350-1000', 'BAW', 'British Airways', 'EGLL'),
      makeAc('G-XWBL', 'A35K', 'Airbus A350-1000', 'BAW', 'British Airways', 'EGLL'),
      makeAc('G-XLEA', 'A388', 'Airbus A380-800', 'BAW', 'British Airways', 'EGLL'),
      makeAc('G-STBA', 'B77W', 'Boeing 777-300ER', 'BAW', 'British Airways', 'EGLL'),
      makeAc('G-ZBKA', 'B789', 'Boeing 787-9', 'BAW', 'British Airways', 'EGLL'),
      makeAc('G-ZBLA', 'B78X', 'Boeing 787-10', 'BAW', 'British Airways', 'EGLL'),
    ],
    routes: [
      makeRoute('baw-kjfk', 'BAW', '北美', '纽约肯尼迪', 'EGLL', 'LHR', 'KJFK', 'JFK', 'America/New_York', 'BA117', 'BA112', 2990, 460),
      makeRoute('baw-klax', 'BAW', '北美', '洛杉矶', 'EGLL', 'LHR', 'KLAX', 'LAX', 'America/Los_Angeles', 'BA269', 'BA268', 4740, 660),
      makeRoute('baw-vhhh', 'BAW', '大中华', '香港', 'EGLL', 'LHR', 'VHHH', 'HKG', 'Asia/Hong_Kong', 'BA027', 'BA028', 5200, 740),
      makeRoute('baw-wsss', 'BAW', '东南亚', '新加坡', 'EGLL', 'LHR', 'WSSS', 'SIN', 'Asia/Singapore', 'BA015', 'BA016', 5880, 810),
      makeRoute('baw-rjtt', 'BAW', '日韩', '东京羽田', 'EGLL', 'LHR', 'RJTT', 'HND', 'Asia/Tokyo', 'BA007', 'BA008', 5180, 790),
      makeRoute('baw-faor', 'BAW', '非洲', '约翰内斯堡', 'EGLL', 'LHR', 'FAOR', 'JNB', 'Africa/Johannesburg', 'BA055', 'BA056', 4890, 670),
    ],
  },

  // 13. Qatar Airways (OTHH)
  {
    id: 'qtr',
    airlineIcao: 'QTR',
    airlineName: 'Qatar Airways',
    airlineNameZh: '卡塔尔航空',
    callsignPrefix: 'QR',
    homeBase: 'OTHH',
    homeBaseIata: 'DOH',
    themeAccent: '#881337',
    description: '多哈哈马德枢纽 · A350-1000 / B77W / A380 五星全球枢纽',
    fleet: [
      makeAc('A7-ANA', 'A35K', 'Airbus A350-1000', 'QTR', 'Qatar Airways', 'OTHH'),
      makeAc('A7-ANO', 'A35K', 'Airbus A350-1000', 'QTR', 'Qatar Airways', 'OTHH'),
      makeAc('A7-ALA', 'A359', 'Airbus A350-900', 'QTR', 'Qatar Airways', 'OTHH'),
      makeAc('A7-BEB', 'B77W', 'Boeing 777-300ER', 'QTR', 'Qatar Airways', 'OTHH'),
      makeAc('A7-BHA', 'B789', 'Boeing 787-9', 'QTR', 'Qatar Airways', 'OTHH'),
      makeAc('A7-APA', 'A388', 'Airbus A380-800', 'QTR', 'Qatar Airways', 'OTHH'),
    ],
    routes: [
      makeRoute('qtr-egll', 'QTR', '欧洲', '伦敦希思罗', 'OTHH', 'DOH', 'EGLL', 'LHR', 'Europe/London', 'QR001', 'QR002', 2830, 420),
      makeRoute('qtr-kjfk', 'QTR', '北美', '纽约肯尼迪', 'OTHH', 'DOH', 'KJFK', 'JFK', 'America/New_York', 'QR701', 'QR702', 5810, 820),
      makeRoute('qtr-vhhh', 'QTR', '大中华', '香港', 'OTHH', 'DOH', 'VHHH', 'HKG', 'Asia/Hong_Kong', 'QR818', 'QR817', 3390, 470),
      makeRoute('qtr-ymml', 'QTR', '大洋洲', '墨尔本', 'OTHH', 'DOH', 'YMML', 'MEL', 'Australia/Melbourne', 'QR904', 'QR905', 6450, 820),
      makeRoute('qtr-nzaa', 'QTR', '大洋洲', '奥克兰', 'OTHH', 'DOH', 'NZAA', 'AKL', 'Pacific/Auckland', 'QR920', 'QR921', 7840, 990),
      makeRoute('qtr-wsss', 'QTR', '东南亚', '新加坡', 'OTHH', 'DOH', 'WSSS', 'SIN', 'Asia/Singapore', 'QR944', 'QR945', 3350, 460),
    ],
  },

  // 14. Qantas (YSSY)
  {
    id: 'qfa',
    airlineIcao: 'QFA',
    airlineName: 'Qantas',
    airlineNameZh: '澳洲航空',
    callsignPrefix: 'QF',
    homeBase: 'YSSY',
    homeBaseIata: 'SYD',
    themeAccent: '#DC2626',
    description: '悉尼枢纽 · B787-9 / A380 / A330 袋鼠航线与跨太平洋航网',
    fleet: [
      makeAc('VH-ZNA', 'B789', 'Boeing 787-9', 'QFA', 'Qantas', 'YSSY', 'Project Sunrise 前哨'),
      makeAc('VH-ZND', 'B789', 'Boeing 787-9', 'QFA', 'Qantas', 'YSSY'),
      makeAc('VH-OQA', 'A388', 'Airbus A380-800', 'QFA', 'Qantas', 'YSSY'),
      makeAc('VH-OQL', 'A388', 'Airbus A380-800', 'QFA', 'Qantas', 'YSSY'),
      makeAc('VH-QPA', 'A333', 'Airbus A330-300', 'QFA', 'Qantas', 'YSSY'),
      makeAc('VH-EBA', 'A332', 'Airbus A330-200', 'QFA', 'Qantas', 'YSSY'),
    ],
    routes: [
      makeRoute('qfa-klax', 'QFA', '北美', '洛杉矶', 'YSSY', 'SYD', 'KLAX', 'LAX', 'America/Los_Angeles', 'QF011', 'QF012', 6510, 840),
      makeRoute('qfa-kdfw', 'QFA', '北美', '达拉斯', 'YSSY', 'SYD', 'KDFW', 'DFW', 'America/Chicago', 'QF007', 'QF008', 7450, 930),
      makeRoute('qfa-wsss', 'QFA', '东南亚', '新加坡', 'YSSY', 'SYD', 'WSSS', 'SIN', 'Asia/Singapore', 'QF001', 'QF002', 3400, 490),
      makeRoute('qfa-vhhh', 'QFA', '大中华', '香港', 'YSSY', 'SYD', 'VHHH', 'HKG', 'Asia/Hong_Kong', 'QF127', 'QF128', 3980, 560),
      makeRoute('qfa-rjtt', 'QFA', '日韩', '东京羽田', 'YSSY', 'SYD', 'RJTT', 'HND', 'Asia/Tokyo', 'QF025', 'QF026', 4210, 580),
      makeRoute('qfa-nzaa', 'QFA', '大洋洲', '奥克兰', 'YSSY', 'SYD', 'NZAA', 'AKL', 'Pacific/Auckland', 'QF143', 'QF144', 1165, 195),
    ],
  },
];
