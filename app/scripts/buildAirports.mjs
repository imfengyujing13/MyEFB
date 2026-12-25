import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../src/data/globalAirports.json');

const SOURCE_URL = 'https://raw.githubusercontent.com/mwgg/Airports/master/airports.json';

// Must-have airports: all 34 CX airports + 14 airline hubs + major global hubs
const REQUIRED_AIRPORTS = {
  VHHH: { iata: 'HKG', city: 'Hong Kong', tz: 'Asia/Hong_Kong' },
  CYVR: { iata: 'YVR', city: 'Vancouver', tz: 'America/Vancouver' },
  KSEA: { iata: 'SEA', city: 'Seattle', tz: 'America/Los_Angeles' },
  KAUS: { iata: 'AUS', city: 'Austin', tz: 'America/Chicago' },
  KDFW: { iata: 'DFW', city: 'Dallas', tz: 'America/Chicago' },
  KBOS: { iata: 'BOS', city: 'Boston', tz: 'America/New_York' },
  CYUL: { iata: 'YUL', city: 'Montreal', tz: 'America/Toronto' },
  LOWW: { iata: 'VIE', city: 'Vienna', tz: 'Europe/Vienna' },
  LPPT: { iata: 'LIS', city: 'Lisbon', tz: 'Europe/Lisbon' },
  EIDW: { iata: 'DUB', city: 'Dublin', tz: 'Europe/Dublin' },
  LGAV: { iata: 'ATH', city: 'Athens', tz: 'Europe/Athens' },
  ENGM: { iata: 'OSL', city: 'Oslo', tz: 'Europe/Oslo' },
  ESSA: { iata: 'ARN', city: 'Stockholm', tz: 'Europe/Stockholm' },
  EFHK: { iata: 'HEL', city: 'Helsinki', tz: 'Europe/Helsinki' },
  EKCH: { iata: 'CPH', city: 'Copenhagen', tz: 'Europe/Copenhagen' },
  FACT: { iata: 'CPT', city: 'Cape Town', tz: 'Africa/Johannesburg' },
  YBCS: { iata: 'CNS', city: 'Cairns', tz: 'Australia/Brisbane' },
  RJAA: { iata: 'NRT', city: 'Tokyo', tz: 'Asia/Tokyo' },
  RJTT: { iata: 'HND', city: 'Tokyo', tz: 'Asia/Tokyo' },
  RJBB: { iata: 'KIX', city: 'Osaka', tz: 'Asia/Tokyo' },
  RJGG: { iata: 'NGO', city: 'Nagoya', tz: 'Asia/Tokyo' },
  RJFF: { iata: 'FUK', city: 'Fukuoka', tz: 'Asia/Tokyo' },
  RJCC: { iata: 'CTS', city: 'Sapporo', tz: 'Asia/Tokyo' },
  RKSI: { iata: 'ICN', city: 'Seoul', tz: 'Asia/Seoul' },
  WSSS: { iata: 'SIN', city: 'Singapore', tz: 'Asia/Singapore' },
  WMKK: { iata: 'KUL', city: 'Kuala Lumpur', tz: 'Asia/Kuala_Lumpur' },
  WBKK: { iata: 'BKI', city: 'Kota Kinabalu', tz: 'Asia/Kuching' },
  VTBS: { iata: 'BKK', city: 'Bangkok', tz: 'Asia/Bangkok' },
  VTSP: { iata: 'HKT', city: 'Phuket', tz: 'Asia/Bangkok' },
  VTCC: { iata: 'CNX', city: 'Chiang Mai', tz: 'Asia/Bangkok' },
  VVNB: { iata: 'HAN', city: 'Hanoi', tz: 'Asia/Ho_Chi_Minh' },
  VVPQ: { iata: 'PQC', city: 'Phu Quoc', tz: 'Asia/Ho_Chi_Minh' },
  RPLL: { iata: 'MNL', city: 'Manila', tz: 'Asia/Manila' },
  RPVM: { iata: 'CEB', city: 'Cebu', tz: 'Asia/Manila' },
  // 14 Airline Hubs & Major Additions
  EDDF: { iata: 'FRA', city: 'Frankfurt', tz: 'Europe/Berlin' },
  EDDM: { iata: 'MUC', city: 'Munich', tz: 'Europe/Berlin' },
  OMDB: { iata: 'DXB', city: 'Dubai', tz: 'Asia/Dubai' },
  ZGGG: { iata: 'CAN', city: 'Guangzhou', tz: 'Asia/Shanghai' },
  ZBAA: { iata: 'PEK', city: 'Beijing', tz: 'Asia/Shanghai' },
  ZBAD: { iata: 'PKX', city: 'Beijing', tz: 'Asia/Shanghai', lat: 39.5092, lon: 116.4105 },
  ZUTF: { iata: 'TFU', city: 'Chengdu', tz: 'Asia/Shanghai', lat: 30.3125, lon: 104.4414 },
  ZSQD: { iata: 'TAO', city: 'Qingdao', tz: 'Asia/Shanghai', lat: 36.3661, lon: 120.0978 },
  ZSPD: { iata: 'PVG', city: 'Shanghai', tz: 'Asia/Shanghai' },
  ZSSS: { iata: 'SHA', city: 'Shanghai', tz: 'Asia/Shanghai' },
  RCTP: { iata: 'TPE', city: 'Taipei', tz: 'Asia/Taipei' },
  EGLL: { iata: 'LHR', city: 'London', tz: 'Europe/London' },
  OTHH: { iata: 'DOH', city: 'Doha', tz: 'Asia/Qatar', lat: 25.2731, lon: 51.6081 },
  YSSY: { iata: 'SYD', city: 'Sydney', tz: 'Australia/Sydney' },
  YMML: { iata: 'MEL', city: 'Melbourne', tz: 'Australia/Melbourne' },
  KJFK: { iata: 'JFK', city: 'New York', tz: 'America/New_York' },
  KLAX: { iata: 'LAX', city: 'Los Angeles', tz: 'America/Los_Angeles' },
  KSFO: { iata: 'SFO', city: 'San Francisco', tz: 'America/Los_Angeles' },
  KORD: { iata: 'ORD', city: 'Chicago', tz: 'America/Chicago' },
  LFPG: { iata: 'CDG', city: 'Paris', tz: 'Europe/Paris' },
  EHAM: { iata: 'AMS', city: 'Amsterdam', tz: 'Europe/Amsterdam' },
  LSZH: { iata: 'ZRH', city: 'Zurich', tz: 'Europe/Zurich' },
  NZAA: { iata: 'AKL', city: 'Auckland', tz: 'Pacific/Auckland' },
  LTFM: { iata: 'IST', city: 'Istanbul', tz: 'Europe/Istanbul', lat: 41.2753, lon: 28.7519 },
  PHNL: { iata: 'HNL', city: 'Honolulu', tz: 'Pacific/Honolulu', lat: 21.3187, lon: -157.922 },
  CYYZ: { iata: 'YYZ', city: 'Toronto', tz: 'America/Toronto' },
  SBGR: { iata: 'GRU', city: 'Sao Paulo', tz: 'America/Sao_Paulo' },
  FAOR: { iata: 'JNB', city: 'Johannesburg', tz: 'Africa/Johannesburg', lat: -26.1392, lon: 28.2460 },
  VGHS: { iata: 'DAC', city: 'Dhaka', tz: 'Asia/Dhaka', lat: 23.8433, lon: 90.3978 },
};

function isValidTz(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const localFile = process.argv[2];
  let raw;
  if (localFile && fs.existsSync(localFile)) {
    console.log(`Reading global airports from local file ${localFile} ...`);
    raw = JSON.parse(fs.readFileSync(localFile, 'utf8'));
  } else {
    console.log(`Fetching global airports from ${SOURCE_URL} ...`);
    const res = await fetch(SOURCE_URL);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    raw = await res.json();
  }
  const entries = Array.isArray(raw) ? raw : Object.values(raw);
  console.log(`Raw records fetched: ${entries.length}`);

  const cleaned = {};
  let count = 0;

  for (const item of entries) {
    const icao = typeof item.icao === 'string' ? item.icao.trim().toUpperCase() : '';
    const iata = typeof item.iata === 'string' ? item.iata.trim().toUpperCase() : '';
    if (!/^[A-Z]{4}$/.test(icao)) continue;

    const isRequired = Boolean(REQUIRED_AIRPORTS[icao]);
    if (!isRequired && !/^[A-Z]{3}$/.test(iata)) continue;

    const lat = Number(item.lat ?? item.latitude);
    const lon = Number(item.lon ?? item.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const tz = REQUIRED_AIRPORTS[icao]?.tz || (isValidTz(item.tz) ? item.tz : '');
    if (!tz) continue;

    cleaned[icao] = {
      iata: iata || REQUIRED_AIRPORTS[icao]?.iata || icao.slice(1),
      name: (item.name || icao).trim(),
      city: (item.city || REQUIRED_AIRPORTS[icao]?.city || icao).trim(),
      country: (item.country || '').trim(),
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      tz,
    };
    count += 1;
  }

  // Ensure any required airport missing from upstream is still guaranteed
  for (const [icao, fallback] of Object.entries(REQUIRED_AIRPORTS)) {
    if (!cleaned[icao]) {
      console.warn(`Warning: ${icao} not found in upstream, adding fallback.`);
      cleaned[icao] = {
        iata: fallback.iata,
        name: `${fallback.city} International Airport`,
        city: fallback.city,
        country: '',
        lat: fallback.lat ?? 0,
        lon: fallback.lon ?? 0,
        tz: fallback.tz,
      };
      count += 1;
    }
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  const jsonStr = JSON.stringify(cleaned);
  fs.writeFileSync(OUT_PATH, jsonStr, 'utf8');

  const sizeKb = (Buffer.byteLength(jsonStr, 'utf8') / 1024).toFixed(1);
  console.log(`Done! Saved ${count} commercial airports to ${OUT_PATH} (${sizeKb} KB).`);
}

main().catch((err) => {
  console.error('Failed to build airports DB:', err);
  process.exit(1);
});
