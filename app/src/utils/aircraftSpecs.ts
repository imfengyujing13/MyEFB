/**
 * Shared Aircraft Capabilities, Freighter Detection & Operational Tempo Profiles (P18.1)
 * Single source of truth used by OCC Scheduler, Living Fleet Engine, Flight Number Guard & FleetView.
 */

export interface AircraftCapacitySpec {
  maxPax: number;
  maxCargoKg: number;
  isFreighter: boolean;
}

export interface AircraftLivingOpsProfile {
  isFreighter: boolean;
  minNm: number;
  maxNm: number;
  outTurnMin: number;
  outTurnMax: number;
  baseTurnMin: number;
  baseTurnMax: number;
  cycleSlotHours: number;
  cruiseFls: string[];
  ageMinYears: number;
  ageMaxYears: number;
  annualHours: number;
  annualCycles: number;
}

const KNOWN_FREIGHTER_CODES = new Set([
  'B748F',
  'B744F',
  'B744ERF',
  'B742F',
  'B77F',
  'B77LF',
  'B77XF',
  'B763F',
  'B762F',
  'B752F',
  'B738F',
  'B734F',
  'A332F',
  'A333F',
  'A35F',
  'A350F',
  'A306F',
  'A310F',
  'MD11F',
  'DC10F',
]);

/**
 * Unified freighter/cargo aircraft detector.
 * Recognizes B748F, B744F, B77F, A332F, MD11F and any standard freighter suffix
 * (F, SF, BCF, ERF, P2F, BDSF) without falsely matching passenger ICAO types.
 */
export function isCargoAircraftType(typeCode?: string): boolean {
  const clean = (typeCode || '').trim().toUpperCase();
  if (!clean || clean === 'A35F_NONE') return false;
  if (KNOWN_FREIGHTER_CODES.has(clean)) return true;
  if (/(?:ERF|BCF|BDSF|P2F|SF)$/.test(clean)) return true;
  // Standard 4-5 char ICAO freighter ending in F (e.g. B744F, B748F, B77F, A35F), excluding Fokker F70/F100 etc.
  if (/^[ABMDE][A-Z0-9]{2,4}F$/.test(clean)) return true;
  return false;
}

/**
 * Maximum realistic single-sector flight time (ETE minutes) by ICAO type.
 * Strictly constrains regional widebodies like B773 (<= 7.5h) so OCC never assigns ultra-long-haul polar sectors.
 */
export function getAircraftMaxEteMinutes(typeCode: string): number {
  const clean = (typeCode || '').trim().toUpperCase();
  if (['A21N', 'A321', 'A320', 'A319', 'B738', 'B739', 'B38M', 'C919'].includes(clean)) {
    return 390; // ~6.5h narrowbody regional limit
  }
  if (clean === 'B773') {
    return 450; // ~7.5h regional high-density 777-300 limit (~3,800 NM max)
  }
  if (['A333', 'A332', 'A339', 'B788', 'B763'].includes(clean)) {
    return 660; // ~11h medium widebody range
  }
  if (clean === 'B744F' || clean === 'B744ERF') {
    return 840; // ~14h long/medium freighter trunk
  }
  return 1140; // Long-haul / ultra-long-haul widebodies & B748F
}

/**
 * Cabin seating & belly/main-deck cargo specifications for deterministic commercial loadsheets.
 */
export function getAircraftCapacitySpec(typeCode: string): AircraftCapacitySpec {
  const t = (typeCode || '').trim().toUpperCase();
  if (t === 'B744F' || t === 'B744ERF') {
    return { maxPax: 0, maxCargoKg: 110000, isFreighter: true };
  }
  if (t === 'B748F') {
    return { maxPax: 0, maxCargoKg: 120000, isFreighter: true };
  }
  if (isCargoAircraftType(t)) {
    return { maxPax: 0, maxCargoKg: 105000, isFreighter: true };
  }
  if (t === 'B773') return { maxPax: 438, maxCargoKg: 18000, isFreighter: false };
  if (t === 'A35K') return { maxPax: 334, maxCargoKg: 22000, isFreighter: false };
  if (t === 'A359') return { maxPax: 280, maxCargoKg: 18000, isFreighter: false };
  if (t === 'B77W') return { maxPax: 340, maxCargoKg: 24000, isFreighter: false };
  if (t === 'B77L') return { maxPax: 300, maxCargoKg: 20000, isFreighter: false };
  if (t === 'A333') return { maxPax: 294, maxCargoKg: 16000, isFreighter: false };
  if (t === 'A332' || t === 'A339') return { maxPax: 262, maxCargoKg: 15000, isFreighter: false };
  if (t === 'A21N' || t === 'A321') return { maxPax: 202, maxCargoKg: 4500, isFreighter: false };
  if (t === 'A388') return { maxPax: 484, maxCargoKg: 20000, isFreighter: false };
  if (t === 'B748' || t === 'B744') return { maxPax: 364, maxCargoKg: 22000, isFreighter: false };
  if (t === 'B78X') return { maxPax: 330, maxCargoKg: 18000, isFreighter: false };
  if (t === 'B789') return { maxPax: 290, maxCargoKg: 17000, isFreighter: false };
  if (t === 'B788') return { maxPax: 242, maxCargoKg: 14000, isFreighter: false };
  return { maxPax: 260, maxCargoKg: 14000, isFreighter: false };
}

/**
 * Operational tempo, range envelope & realistic airframe age baseline for Living Fleet simulation.
 */
export function getAircraftLivingOpsProfile(typeCode: string): AircraftLivingOpsProfile {
  const t = (typeCode || '').trim().toUpperCase();
  if (t === 'B744F' || t === 'B744ERF') {
    return {
      isFreighter: true,
      minNm: 1000,
      maxNm: 5400,
      outTurnMin: 180,
      outTurnMax: 270,
      baseTurnMin: 240,
      baseTurnMax: 420,
      cycleSlotHours: 36,
      cruiseFls: ['FL330', 'FL350', 'FL360'],
      ageMinYears: 16.0,
      ageMaxYears: 20.0,
      annualHours: 4100,
      annualCycles: 520,
    };
  }
  if (isCargoAircraftType(t)) {
    return {
      isFreighter: true,
      minNm: 1400,
      maxNm: 7600,
      outTurnMin: 180,
      outTurnMax: 270,
      baseTurnMin: 240,
      baseTurnMax: 420,
      cycleSlotHours: 42,
      cruiseFls: ['FL330', 'FL350', 'FL370'],
      ageMinYears: 8.5,
      ageMaxYears: 14.2,
      annualHours: 4350,
      annualCycles: 480,
    };
  }
  if (['A21N', 'A321', 'A320', 'A319', 'B738', 'B739', 'B38M', 'C919'].includes(t)) {
    return {
      isFreighter: false,
      minNm: 260,
      maxNm: 2050,
      outTurnMin: 60,
      outTurnMax: 90,
      baseTurnMin: 80,
      baseTurnMax: 150,
      cycleSlotHours: 14,
      cruiseFls: ['FL350', 'FL360', 'FL370'],
      ageMinYears: 1.8,
      ageMaxYears: 5.4,
      annualHours: 3050,
      annualCycles: 1380,
    };
  }
  if (t === 'B773') {
    return {
      isFreighter: false,
      minNm: 450,
      maxNm: 3650, // Strictly regional widebody (< 3,800 NM / <= 7.5h)
      outTurnMin: 90,
      outTurnMax: 120,
      baseTurnMin: 120,
      baseTurnMax: 200,
      cycleSlotHours: 22,
      cruiseFls: ['FL360', 'FL370', 'FL380'],
      ageMinYears: 18.0,
      ageMaxYears: 26.0,
      annualHours: 3350,
      annualCycles: 940,
    };
  }
  if (['A333', 'A332', 'A339', 'B788', 'B763'].includes(t)) {
    return {
      isFreighter: false,
      minNm: 450,
      maxNm: 3600,
      outTurnMin: 90,
      outTurnMax: 120,
      baseTurnMin: 120,
      baseTurnMax: 220,
      cycleSlotHours: 22,
      cruiseFls: ['FL370', 'FL380', 'FL390'],
      ageMinYears: 8.5,
      ageMaxYears: 15.8,
      annualHours: 3450,
      annualCycles: 880,
    };
  }
  // Heavy Long-Haul Widebodies (A359, A35K, B77W, B789, B78X, A388, B748)
  return {
    isFreighter: false,
    minNm: 1100,
    maxNm: 7400,
    outTurnMin: 150,
    outTurnMax: 240,
    baseTurnMin: 200,
    baseTurnMax: 360,
    cycleSlotHours: 38,
    cruiseFls: ['FL370', 'FL380', 'FL390', 'FL400', 'FL410'],
    ageMinYears: 3.2,
    ageMaxYears: 10.6,
    annualHours: 4150,
    annualCycles: 520,
  };
}
