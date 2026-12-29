"""Pure-Python debounced OOOI / TOC / S/C / TOD flight state machine.

Zero OS or third-party dependencies — runs identically on macOS, Linux, and Windows.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional


def compose_sim_utc(
    zulu_year: int,
    zulu_month: int,
    zulu_day: int,
    zulu_seconds: float,
) -> str:
    """Safely compose an ISO-8601 UTC timestamp from MSFS ZULU_* SimVars.

    Correctly handles midnight rollover when zulu_seconds >= 86400 (or negative offsets).
    """
    base = datetime(int(zulu_year), int(zulu_month), int(zulu_day), tzinfo=timezone.utc)
    dt = base + timedelta(seconds=float(zulu_seconds))
    return dt.replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso_utc(iso_str: str) -> datetime:
    cleaned = iso_str.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _minutes_between(start_utc: Optional[str], end_utc: Optional[str]) -> Optional[int]:
    if not start_utc or not end_utc:
        return None
    try:
        delta_s = (parse_iso_utc(end_utc) - parse_iso_utc(start_utc)).total_seconds()
        if delta_s < 0:
            return None
        return int(round(delta_s / 60.0))
    except Exception:
        return None


@dataclass
class TelemetryFrame:
    real_ts_ms: int
    sim_time_utc: str
    lat: float
    lon: float
    alt_ft: float
    gs_kt: float
    vs_fpm: float
    hdg_deg: float
    fuel_kg: float
    on_ground: bool
    engines_running: bool
    parking_brake: bool
    paused: bool = False
    crashed: bool = False
    callsign: Optional[str] = None


@dataclass
class StepClimbEvent:
    from_fl: int
    to_fl: int
    start_utc: str
    reached_utc: str

    def to_dict(self) -> Dict[str, Any]:
        return {
            "fromFl": self.from_fl,
            "toFl": self.to_fl,
            "startUtc": self.start_utc,
            "reachedUtc": self.reached_utc,
        }


@dataclass
class FlightEventLog:
    out_utc: Optional[str] = None
    off_utc: Optional[str] = None
    toc_utc: Optional[str] = None
    toc_fl: Optional[int] = None
    step_climbs: List[StepClimbEvent] = field(default_factory=list)
    tod_utc: Optional[str] = None
    tod_fl: Optional[int] = None
    on_utc: Optional[str] = None
    in_utc: Optional[str] = None
    block_time_min: Optional[int] = None
    flight_time_min: Optional[int] = None
    touchdown_fpm: Optional[int] = None

    def to_dict(self) -> Dict[str, Any]:
        data: Dict[str, Any] = {}
        if self.out_utc is not None:
            data["outUtc"] = self.out_utc
        if self.off_utc is not None:
            data["offUtc"] = self.off_utc
        if self.toc_utc is not None:
            data["tocUtc"] = self.toc_utc
        if self.toc_fl is not None:
            data["tocFl"] = self.toc_fl
        if self.step_climbs:
            data["stepClimbs"] = [sc.to_dict() for sc in self.step_climbs]
        if self.tod_utc is not None:
            data["todUtc"] = self.tod_utc
        if self.tod_fl is not None:
            data["todFl"] = self.tod_fl
        if self.on_utc is not None:
            data["onUtc"] = self.on_utc
        if self.in_utc is not None:
            data["inUtc"] = self.in_utc
        if self.block_time_min is not None:
            data["blockTimeMin"] = self.block_time_min
        if self.flight_time_min is not None:
            data["flightTimeMin"] = self.flight_time_min
        if self.touchdown_fpm is not None:
            data["touchdownFpm"] = self.touchdown_fpm
        return data


class FlightStateMachine:
    """Debounced OOOI / TOC / S/C / TOD & warning state machine."""

    def __init__(
        self,
        session_id: str = "session-local",
        source: str = "SIMCONNECT",
    ) -> None:
        self.session_id = session_id
        self.source = source if source in ("SIMCONNECT", "MOCK_REPLAY") else "SIMCONNECT"
        self.phase: str = "PREFLIGHT"
        self.events = FlightEventLog()
        self.last_frame: Optional[TelemetryFrame] = None
        self.disconnected: bool = False
        self.crashed_latched: bool = False
        self._last_real_ts_ms: int = 0

        # Debounce tracking buffers
        self._out_cand_utc: Optional[str] = None
        self._out_streak: int = 0

        self._off_cand_utc: Optional[str] = None
        self._off_streak: int = 0
        self._off_start_alt: float = 0.0

        self._level_cand_utc: Optional[str] = None
        self._level_streak: int = 0
        self._level_alts: List[float] = []

        self._cruise_alt_ft: Optional[float] = None
        self._cruise_fl: Optional[int] = None

        self._sc_active: bool = False
        self._sc_start_utc: Optional[str] = None
        self._sc_from_fl: Optional[int] = None
        self._sc_level_streak: int = 0
        self._sc_level_cand_utc: Optional[str] = None

        self._tod_cand_utc: Optional[str] = None
        self._tod_cand_fl: Optional[int] = None

        self._on_cand_utc: Optional[str] = None
        self._on_cand_fpm: Optional[int] = None
        self._on_streak: int = 0
        self._last_airborne_vs_fpm: float = 0.0

        self._in_cand_utc: Optional[str] = None
        self._in_streak: int = 0

    def _round_fl(self, alt_ft: float) -> int:
        # Round to nearest 500 ft / 1000 ft flight level cleanly
        return int(round(alt_ft / 100.0))

    def mark_disconnected(self, real_ts_ms: Optional[int] = None) -> Dict[str, Any]:
        self.disconnected = True
        if real_ts_ms is not None:
            self._last_real_ts_ms = real_ts_ms
        return self.to_snapshot()

    def process_frame(self, frame: TelemetryFrame) -> Dict[str, Any]:
        """Process one telemetry frame and return the updated snapshot dict."""
        self.disconnected = False
        self._last_real_ts_ms = frame.real_ts_ms

        if frame.crashed:
            self.crashed_latched = True

        # Track last airborne vertical speed for accurate touchdown rate capture
        if not frame.on_ground:
            self._last_airborne_vs_fpm = frame.vs_fpm

        # Skip flight-phase transitions while paused or crashed
        if not frame.paused and not self.crashed_latched:
            self._advance_phase(frame)

        self.last_frame = frame
        return self.to_snapshot()

    def _advance_phase(self, f: TelemetryFrame) -> None:
        # 1. PREFLIGHT -> TAXI_OUT (OUT)
        if self.phase == "PREFLIGHT":
            moving_out = f.on_ground and (
                (not f.parking_brake and f.gs_kt >= 1.5)
                or (f.engines_running and not f.parking_brake and f.gs_kt >= 0.8)
            )
            if moving_out:
                if self._out_streak == 0:
                    self._out_cand_utc = f.sim_time_utc
                self._out_streak += 1
                if self._out_streak >= 2:
                    self.phase = "TAXI_OUT"
                    if not self.events.out_utc:
                        self.events.out_utc = self._out_cand_utc or f.sim_time_utc
                    self._out_streak = 0
            else:
                self._out_streak = 0
                self._out_cand_utc = None

            # Direct airborne recovery if bridge started mid-air
            if not f.on_ground and f.gs_kt >= 70 and f.alt_ft >= 500:
                self._check_takeoff(f)
            return

        # 2. TAXI_OUT -> CLIMB (OFF) with runway bump debounce
        if self.phase == "TAXI_OUT":
            self._check_takeoff(f)
            return

        # 3. CLIMB -> CRUISE (TOC) or early landing (ON)
        if self.phase == "CLIMB":
            if f.on_ground:
                self._check_touchdown(f)
                return
            self._on_streak = 0
            self._on_cand_utc = None
            self._on_cand_fpm = None

            # Detect TOC: sustained level-off at cruise altitude (>= 10,000 ft, |VS| <= 150 fpm)
            if f.alt_ft >= 10000 and abs(f.vs_fpm) <= 150:
                if self._level_streak == 0:
                    self._level_cand_utc = f.sim_time_utc
                    self._level_alts = [f.alt_ft]
                else:
                    self._level_alts.append(f.alt_ft)
                self._level_streak += 1
                alt_spread = max(self._level_alts) - min(self._level_alts)
                if alt_spread > 260:
                    # Reset if drifting vertically
                    self._level_streak = 1
                    self._level_cand_utc = f.sim_time_utc
                    self._level_alts = [f.alt_ft]
                elif self._level_streak >= 4:
                    self.phase = "CRUISE"
                    avg_alt = sum(self._level_alts) / len(self._level_alts)
                    fl = self._round_fl(avg_alt)
                    self._cruise_alt_ft = avg_alt
                    self._cruise_fl = fl
                    if not self.events.toc_utc:
                        self.events.toc_utc = self._level_cand_utc or f.sim_time_utc
                        self.events.toc_fl = fl
                    self._level_streak = 0
                    self._level_alts = []
            else:
                self._level_streak = 0
                self._level_cand_utc = None
                self._level_alts = []
            return

        # 4. CRUISE -> Step Climb (S/C) or DESCENT (TOD)
        if self.phase == "CRUISE":
            if f.on_ground:
                self._check_touchdown(f)
                return
            cruise_alt = self._cruise_alt_ft if self._cruise_alt_ft is not None else f.alt_ft
            cruise_fl = self._cruise_fl if self._cruise_fl is not None else self._round_fl(cruise_alt)

            # 4A. Step Climb (S/C) tracking
            if not self._sc_active:
                if f.vs_fpm >= 250 and f.alt_ft >= cruise_alt + 300:
                    self._sc_active = True
                    self._sc_start_utc = f.sim_time_utc
                    self._sc_from_fl = cruise_fl
                    self._sc_level_streak = 0
                    self._sc_level_cand_utc = None
                    # Cancel any stale TOD candidate during a climb
                    self._tod_cand_utc = None
                    self._tod_cand_fl = None
            else:
                if abs(f.vs_fpm) <= 150 and f.alt_ft >= cruise_alt + 900:
                    if self._sc_level_streak == 0:
                        self._sc_level_cand_utc = f.sim_time_utc
                    self._sc_level_streak += 1
                    if self._sc_level_streak >= 3:
                        new_fl = self._round_fl(f.alt_ft)
                        from_fl = self._sc_from_fl if self._sc_from_fl is not None else cruise_fl
                        if new_fl >= from_fl + 10:
                            self.events.step_climbs.append(
                                StepClimbEvent(
                                    from_fl=from_fl,
                                    to_fl=new_fl,
                                    start_utc=self._sc_start_utc or f.sim_time_utc,
                                    reached_utc=self._sc_level_cand_utc or f.sim_time_utc,
                                )
                            )
                            self._cruise_alt_ft = f.alt_ft
                            self._cruise_fl = new_fl
                        self._sc_active = False
                        self._sc_start_utc = None
                        self._sc_from_fl = None
                        self._sc_level_streak = 0
                        self._sc_level_cand_utc = None
                elif f.alt_ft <= cruise_alt + 200 and f.vs_fpm <= 50:
                    # Aborted climb back to original FL
                    self._sc_active = False
                    self._sc_start_utc = None
                    self._sc_from_fl = None
                    self._sc_level_streak = 0
                    self._sc_level_cand_utc = None
                else:
                    self._sc_level_streak = 0
                    self._sc_level_cand_utc = None

            # 4B. Two-stage debounced TOD (>= 400 ft candidate, >= 1,500 ft confirmed)
            if not self._sc_active:
                drop_ft = cruise_alt - f.alt_ft
                if drop_ft >= 400 and f.vs_fpm <= -200:
                    if self._tod_cand_utc is None:
                        self._tod_cand_utc = f.sim_time_utc
                        self._tod_cand_fl = cruise_fl
                elif drop_ft < 250 and f.vs_fpm >= -100:
                    # Brief turbulence / transient dip recovered -> cancel candidate
                    self._tod_cand_utc = None
                    self._tod_cand_fl = None

                if drop_ft >= 1500 and (self._tod_cand_utc is not None or f.vs_fpm <= -250):
                    self.phase = "DESCENT"
                    if not self.events.tod_utc:
                        self.events.tod_utc = self._tod_cand_utc or f.sim_time_utc
                        self.events.tod_fl = self._tod_cand_fl or cruise_fl
                    self._tod_cand_utc = None
                    self._tod_cand_fl = None
            return

        # 5. DESCENT -> TAXI_IN (ON)
        if self.phase == "DESCENT":
            if f.on_ground:
                self._check_touchdown(f)
            else:
                # Only clear touchdown candidate if genuinely climbing away (go-around)
                if f.vs_fpm > 300 and f.alt_ft > 300:
                    self._on_streak = 0
                    self._on_cand_utc = None
                    self._on_cand_fpm = None
            return

        # 6. TAXI_IN -> SHUTDOWN (IN)
        if self.phase == "TAXI_IN":
            at_gate_shutdown = (
                f.on_ground
                and f.gs_kt <= 1.0
                and f.parking_brake
                and not f.engines_running
            )
            if at_gate_shutdown:
                if self._in_streak == 0:
                    self._in_cand_utc = f.sim_time_utc
                self._in_streak += 1
                if self._in_streak >= 2:
                    self.phase = "SHUTDOWN"
                    if not self.events.in_utc:
                        self.events.in_utc = self._in_cand_utc or f.sim_time_utc
                    self.events.block_time_min = _minutes_between(
                        self.events.out_utc, self.events.in_utc
                    )
                    self._in_streak = 0
            else:
                self._in_streak = 0
                self._in_cand_utc = None
            return

    def _check_takeoff(self, f: TelemetryFrame) -> None:
        airborne_valid = (not f.on_ground) and f.gs_kt >= 55 and f.vs_fpm >= 100
        if airborne_valid:
            if self._off_streak == 0:
                self._off_cand_utc = f.sim_time_utc
                self._off_start_alt = f.alt_ft
            self._off_streak += 1
            climbed_clear = (f.alt_ft - self._off_start_alt) >= 40 or self._off_streak >= 3
            if self._off_streak >= 3 and climbed_clear:
                self.phase = "CLIMB"
                if not self.events.off_utc:
                    self.events.off_utc = self._off_cand_utc or f.sim_time_utc
                if not self.events.out_utc:
                    # Backfill OUT if bridge attached on runway
                    self.events.out_utc = self.events.off_utc
                self._off_streak = 0
        else:
            self._off_streak = 0
            self._off_cand_utc = None

    def _check_touchdown(self, f: TelemetryFrame) -> None:
        if self._on_cand_utc is None:
            self._on_cand_utc = f.sim_time_utc
            # Prefer last airborne vertical speed if SimConnect zeros VS on the exact touchdown tick
            raw_fpm = self._last_airborne_vs_fpm if self._last_airborne_vs_fpm < -10 else f.vs_fpm
            self._on_cand_fpm = int(round(raw_fpm))
        self._on_streak += 1
        if self._on_streak >= 2:
            self.phase = "TAXI_IN"
            if not self.events.on_utc:
                self.events.on_utc = self._on_cand_utc
                self.events.touchdown_fpm = self._on_cand_fpm
            self.events.flight_time_min = _minutes_between(
                self.events.off_utc, self.events.on_utc
            )
            self._on_streak = 0

    def get_warnings(self) -> List[str]:
        warnings: List[str] = []
        if self.last_frame and self.last_frame.paused:
            warnings.append("PAUSED")
        if self.crashed_latched:
            warnings.append("CRASHED")
        if self.disconnected:
            warnings.append("DISCONNECTED")
        return warnings

    def to_snapshot(self) -> Dict[str, Any]:
        f = self.last_frame
        if f is None:
            return {
                "source": self.source,
                "sessionId": self.session_id,
                "updatedAtRealMs": self._last_real_ts_ms,
                "simTimeUtc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "altitudeFt": 0,
                "groundSpeedKt": 0,
                "verticalSpeedFpm": 0,
                "headingDeg": 0,
                "fuelRemKg": 0,
                "onGround": True,
                "enginesRunning": False,
                "parkingBrakeSet": True,
                "phase": self.phase,
                "warnings": self.get_warnings(),
                "events": self.events.to_dict(),
            }

        snap: Dict[str, Any] = {
            "source": self.source,
            "sessionId": self.session_id,
            "updatedAtRealMs": self._last_real_ts_ms,
            "simTimeUtc": f.sim_time_utc,
            "altitudeFt": int(round(f.alt_ft)),
            "groundSpeedKt": int(round(f.gs_kt)),
            "verticalSpeedFpm": int(round(f.vs_fpm)),
            "headingDeg": int(round(f.hdg_deg)) % 360,
            "fuelRemKg": int(round(max(0.0, f.fuel_kg))),
            "onGround": bool(f.on_ground),
            "enginesRunning": bool(f.engines_running),
            "parkingBrakeSet": bool(f.parking_brake),
            "phase": self.phase,
            "warnings": self.get_warnings(),
            "events": self.events.to_dict(),
            "lat": round(f.lat, 5),
            "lon": round(f.lon, 5),
        }
        if f.callsign:
            snap["callsign"] = f.callsign
        return snap
