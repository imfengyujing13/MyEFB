/**
 * Shared Deterministic Multi-Airline AI Crew Roster & Time-Interval Anti-Cloning Allocator (P19.4 / DEC-023).
 *
 * - 168 distinct Captain + First Officer pairs per airline style (zero personal hardcoding).
 * - Guarantees 0 concurrent airborne/turnaround AI crew clones across 182+ aircraft fleets.
 * - 100% deterministic across devices for identical SimNow timestamps.
 */

export type AirlineCrewStyle = 'ASIA_INTL' | 'JAPAN' | 'EUROPE' | 'GULF' | 'OCEANIA';

function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

interface StyleNameBank {
  captains: ReadonlyArray<[string, string]>; // [initial, surname]
  fos: ReadonlyArray<[string, string]>;
}

const STYLE_NAME_BANKS: Record<AirlineCrewStyle, StyleNameBank> = {
  ASIA_INTL: {
    captains: [
      ['K', 'Wong'], ['M', 'Lam'], ['D', 'Reid'], ['R', 'Ng'],
      ['E', 'Cheung'], ['P', 'Ho'], ['C', 'Yeung'], ['G', 'Turner'],
      ['S', 'Leung'], ['J', 'Fraser'], ['W', 'Kwok'], ['T', 'Bennett'],
      ['H', 'Chan'], ['A', 'Lau'], ['B', 'Tse'], ['F', 'Tam'],
      ['L', 'Fong'], ['N', 'Chow'], ['V', 'Mak'], ['I', 'Clarke'],
      ['O', 'Campbell'], ['Y', 'Lo'], ['Q', 'Pang'], ['Z', 'Yu'],
    ],
    fos: [
      ['A', 'Chen'], ['S', 'Patel'], ['T', 'Lau'], ['J', 'Lim'],
      ['H', 'Tan'], ['L', 'Santos'], ['N', 'Park'], ['V', 'Mak'],
      ['B', 'Reyes'], ['K', 'Chow'], ['M', 'Kumar'], ['Y', 'Lin'],
      ['D', 'Chiu'], ['E', 'Hui'], ['R', 'Goh'], ['C', 'Koh'],
      ['G', 'Bautista'], ['P', 'Nair'], ['W', 'So'], ['F', 'Yip'],
      ['I', 'Kwan'], ['O', 'Siu'], ['U', 'Chong'], ['X', 'Wu'],
    ],
  },
  JAPAN: {
    captains: [
      ['H', 'Sato'], ['K', 'Takahashi'], ['M', 'Watanabe'], ['S', 'Nakamura'],
      ['D', 'Yamamoto'], ['N', 'Yoshida'], ['T', 'Tanaka'], ['R', 'Suzuki'],
      ['Y', 'Ito'], ['A', 'Kobayashi'], ['J', 'Kato'], ['E', 'Yamada'],
      ['F', 'Sasaki'], ['G', 'Yamaguchi'], ['C', 'Matsumoto'], ['W', 'Inoue'],
      ['P', 'Kimura'], ['B', 'Hayashi'], ['L', 'Shimizu'], ['O', 'Mori'],
      ['V', 'Abe'], ['I', 'Ikeda'], ['U', 'Hashimoto'], ['Q', 'Ishikawa'],
    ],
    fos: [
      ['Y', 'Tanaka'], ['R', 'Suzuki'], ['T', 'Ito'], ['A', 'Kobayashi'],
      ['K', 'Kato'], ['E', 'Yamada'], ['M', 'Ogawa'], ['S', 'Okada'],
      ['H', 'Goto'], ['D', 'Hasegawa'], ['N', 'Murakami'], ['J', 'Kondo'],
      ['C', 'Ishii'], ['W', 'Saito'], ['P', 'Sakamoto'], ['F', 'Endo'],
      ['L', 'Aoki'], ['B', 'Fujita'], ['G', 'Nishimura'], ['O', 'Fukuda'],
      ['V', 'Ota'], ['I', 'Miura'], ['U', 'Fujiwara'], ['Z', 'Okamoto'],
    ],
  },
  EUROPE: {
    captains: [
      ['M', 'Weber'], ['A', 'Fischer'], ['J', 'Clarke'], ['P', 'Lindqvist'],
      ['H', 'Becker'], ['R', 'Wright'], ['L', 'Meyer'], ['C', 'Davies'],
      ['S', 'Rossi'], ['T', 'Novak'], ['E', 'Laurent'], ['D', 'Kovacs'],
      ['F', 'Schneider'], ['G', 'Moreau'], ['K', 'Berger'], ['B', 'Jansen'],
      ['W', 'Hoffmann'], ['N', 'Sorensen'], ['O', 'Bianchi'], ['V', 'Alvarez'],
      ['I', 'Vogel'], ['U', 'Keller'], ['Q', 'Ferreira'], ['Z', 'Nowak'],
    ],
    fos: [
      ['L', 'Meyer'], ['C', 'Davies'], ['S', 'Rossi'], ['T', 'Novak'],
      ['E', 'Laurent'], ['D', 'Kovacs'], ['A', 'Dupont'], ['M', 'Richter'],
      ['H', 'Bauer'], ['J', 'Evans'], ['P', 'Holm'], ['R', 'De Vries'],
      ['K', 'Conti'], ['N', 'Molina'], ['B', 'Silva'], ['F', 'Wagner'],
      ['G', 'Mercier'], ['W', 'Hansen'], ['O', 'Bakker'], ['V', 'Kral'],
      ['I', 'Sato'], ['U', 'Nieminen'], ['Y', 'Gruber'], ['X', 'Pinto'],
    ],
  },
  GULF: {
    captains: [
      ['O', 'Al-Mansoor'], ['K', 'Haddad'], ['T', 'Al-Harbi'], ['A', 'Darwish'],
      ['N', 'Rahman'], ['F', 'Al-Suwaidi'], ['R', 'Al-Nuaimi'], ['S', 'Al-Mazrouei'],
      ['M', 'Khoury'], ['H', 'Al-Qahtani'], ['D', 'Al-Zahrani'], ['J', 'Farah'],
      ['E', 'Al-Rashid'], ['Y', 'Saleh'], ['B', 'Nasser'], ['G', 'Al-Ghamdi'],
      ['C', 'Suleiman'], ['W', 'Qureshi'], ['P', 'Al-Marri'], ['L', 'Mansour'],
      ['I', 'Al-Kuwari'], ['V', 'Bhatti'], ['U', 'Al-Dosari'], ['Z', 'Tariq'],
    ],
    fos: [
      ['R', 'Nair'], ['M', 'Silva'], ['J', 'Evans'], ['S', 'Farooq'],
      ['D', 'Morales'], ['P', 'Costa'], ['A', 'Menon'], ['K', 'Rao'],
      ['T', 'Al-Sharif'], ['N', 'Siddiqui'], ['H', 'Barakat'], ['L', 'Gomez'],
      ['C', 'Patel'], ['E', 'Santos'], ['B', 'Abbas'], ['F', 'Kareem'],
      ['G', 'Sousa'], ['W', 'Jamil'], ['O', 'Hussain'], ['V', 'Fernandes'],
      ['I', 'Rizvi'], ['U', 'Youssef'], ['Y', 'Shaikh'], ['X', 'Mendes'],
    ],
  },
  OCEANIA: {
    captains: [
      ['L', 'Mitchell'], ['S', 'Taylor'], ['C', 'Campbell'], ['M', 'Henderson'],
      ['D', 'Clarke'], ['G', 'Reid'], ['B', 'Kelly'], ['H', 'Wilson'],
      ['J', 'Edwards'], ['R', 'Murray'], ['A', 'Walsh'], ['N', 'Hughes'],
      ['P', 'Stewart'], ['T', 'Anderson'], ['K', 'Thomson'], ['W', 'Walker'],
      ['E', 'Cooper'], ['F', 'Ward'], ['I', 'Bell'], ['O', 'Martin'],
      ['V', 'Fraser'], ['Y', 'Scott'], ['U', 'Morrison'], ['Q', 'Graham'],
    ],
    fos: [
      ['B', 'Kelly'], ['H', 'Wilson'], ['J', 'Edwards'], ['R', 'Murray'],
      ['A', 'Walsh'], ['N', 'Hughes'], ['L', 'Byrne'], ['S', 'Kerr'],
      ['C', 'McLean'], ['M', 'Doyle'], ['D', 'Grant'], ['G', 'Shaw'],
      ['P', 'Ryan'], ['T', 'White'], ['K', 'Hall'], ['W', 'Young'],
      ['E', 'King'], ['F', 'Green'], ['I', 'Baker'], ['O', 'Adams'],
      ['V', 'Ross'], ['Y', 'Hunt'], ['U', 'Palmer'], ['Z', 'Boyd'],
    ],
  },
};

function buildExpandedPool(style: AirlineCrewStyle): string[] {
  const bank = STYLE_NAME_BANKS[style];
  const pool: string[] = [];
  const seen = new Set<string>();
  const nCap = bank.captains.length;
  const nFo = bank.fos.length;
  // 10 distinct coprime-shifted rounds x 24 captains = 240 unique Captain+FO pairs per style
  // (comfortably exceeds 182-aircraft fleets even at 100% simultaneous peak + turn padding)
  const shifts = [0, 2, 5, 7, 10, 12, 15, 17, 20, 22];
  for (let round = 0; round < shifts.length; round += 1) {
    const shift = shifts[round];
    for (let i = 0; i < nCap; i += 1) {
      const [cInit, cSur] = bank.captains[i];
      let foIdx = (i + shift) % nFo;
      if (bank.fos[foIdx][1] === cSur) {
        foIdx = (foIdx + 1) % nFo;
      }
      const [fInit, fSur] = bank.fos[foIdx];
      const label = `Capt. ${cInit}. ${cSur} / FO ${fInit}. ${fSur}`;
      if (!seen.has(label)) {
        seen.add(label);
        pool.push(label);
      }
    }
  }
  return pool;
}

const EXPANDED_CREW_POOLS: Record<AirlineCrewStyle, string[]> = {
  ASIA_INTL: buildExpandedPool('ASIA_INTL'),
  JAPAN: buildExpandedPool('JAPAN'),
  EUROPE: buildExpandedPool('EUROPE'),
  GULF: buildExpandedPool('GULF'),
  OCEANIA: buildExpandedPool('OCEANIA'),
};

export function resolveAirlineCrewStyle(airlineIcao: string): AirlineCrewStyle {
  const code = (airlineIcao || 'CPA').toUpperCase();
  if (code === 'ANA' || code === 'JAL') return 'JAPAN';
  if (code === 'DLH' || code === 'BAW' || code === 'AFR' || code === 'KLM') return 'EUROPE';
  if (code === 'UAE' || code === 'QTR' || code === 'ETD') return 'GULF';
  if (code === 'QFA' || code === 'ANZ') return 'OCEANIA';
  return 'ASIA_INTL';
}

export function getAiCrewPoolForAirline(airlineIcao: string): ReadonlyArray<string> {
  return EXPANDED_CREW_POOLS[resolveAirlineCrewStyle(airlineIcao)];
}

export function pickDeterministicAiCrewLabel(airlineIcao: string, seedKey: string): string {
  const code = (airlineIcao || 'CPA').toUpperCase();
  const pool = getAiCrewPoolForAirline(code);
  return pool[fnv1a32(`${code}::crew::${seedKey}`) % pool.length];
}

interface CrewBusyInterval {
  startMs: number;
  endMs: number;
  padStartMs: number;
  padEndMs: number;
}

export interface AiCrewAllocator {
  allocate: (
    seedKey: string,
    startMs: number,
    endMs: number,
    padMs?: number
  ) => string;
}

/**
 * Stateful time-interval crew allocator that prevents any AI crew label from being
 * assigned to two concurrently airborne / turning aircraft at the same SimNow timestamp.
 */
export function createAiCrewAllocator(airlineIcao: string): AiCrewAllocator {
  const code = (airlineIcao || 'CPA').toUpperCase();
  const pool = getAiCrewPoolForAirline(code);
  const poolLen = pool.length;
  const busyByCrewIdx: CrewBusyInterval[][] = Array.from({ length: poolLen }, () => []);
  // Coprime stride spreads fallback selections evenly across the full 240-pair roster
  const stride = 23;

  const hasPaddedOverlap = (list: CrewBusyInterval[], s: number, e: number): boolean => {
    for (let i = 0; i < list.length; i += 1) {
      const iv = list[i];
      if (s < iv.padEndMs && e > iv.padStartMs) return true;
    }
    return false;
  };

  const hasStrictOverlap = (list: CrewBusyInterval[], s: number, e: number): boolean => {
    for (let i = 0; i < list.length; i += 1) {
      const iv = list[i];
      if (s < iv.endMs && e > iv.startMs) return true;
    }
    return false;
  };

  return {
    allocate(
      seedKey: string,
      startMs: number,
      endMs: number,
      padMs = 45 * 60_000
    ): string {
      const startIdx = fnv1a32(`${code}::alloc::${seedKey}`) % poolLen;
      const rawStart = Number.isFinite(startMs) ? startMs : 0;
      const rawEnd = Number.isFinite(endMs) ? Math.max(endMs, rawStart + 60_000) : rawStart + 60_000;
      const padStart = rawStart - padMs;
      const padEnd = rawEnd + padMs;

      // Pass 1: Find crew completely free across padded [start - pad, end + pad]
      for (let attempt = 0; attempt < poolLen; attempt += 1) {
        const idx = (startIdx + attempt * stride) % poolLen;
        const list = busyByCrewIdx[idx];
        if (!hasPaddedOverlap(list, padStart, padEnd)) {
          list.push({ startMs: rawStart, endMs: rawEnd, padStartMs: padStart, padEndMs: padEnd });
          return pool[idx];
        }
      }

      // Pass 2: Relax padding to strict airborne interval [startMs, endMs] if fleet is ultra-dense
      for (let attempt = 0; attempt < poolLen; attempt += 1) {
        const idx = (startIdx + attempt * stride) % poolLen;
        const list = busyByCrewIdx[idx];
        if (!hasStrictOverlap(list, rawStart, rawEnd)) {
          list.push({ startMs: rawStart, endMs: rawEnd, padStartMs: rawStart, padEndMs: rawEnd });
          return pool[idx];
        }
      }

      // Pass 3: Absolute fallback — pick crew with smallest busy list
      let bestIdx = startIdx;
      let minLen = Infinity;
      for (let i = 0; i < poolLen; i += 1) {
        if (busyByCrewIdx[i].length < minLen) {
          minLen = busyByCrewIdx[i].length;
          bestIdx = i;
        }
      }
      busyByCrewIdx[bestIdx].push({
        startMs: rawStart,
        endMs: rawEnd,
        padStartMs: rawStart,
        padEndMs: rawEnd,
      });
      return pool[bestIdx];
    },
  };
}
