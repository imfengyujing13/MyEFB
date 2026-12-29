"""Deterministic full-flight mock replay generator for MacBook E2E testing.

Scenarios:
- Normal VHHH -> HECA: OUT -> runway bump (no false OFF) -> OFF -> TOC FL360 ->
  transient 600ft dip (no false TOD) -> S/C FL360->FL380 -> PAUSED 10s ->
  00:00Z midnight rollover -> TOD FL380 -> ON (-145 fpm) -> IN.
- Crash / CTD (`--crash`): OUT -> OFF -> CLIMB -> CRASHED / DISCONNECTED alert.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from .state_machine import FlightStateMachine, TelemetryFrame, compose_sim_utc


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * max(0.0, min(1.0, t))


def build_vhhh_heca_frames(
    crash_mode: bool = False,
    start_real_ms: Optional[int] = None,
    callsign: str = "CX757",
) -> List[TelemetryFrame]:
    """Build deterministic telemetry frames covering VHHH -> HECA across UTC midnight."""
    # Start 2026-12-26 16:40:00Z (VHHH 00:40 HKT) so cruise crosses 00:00Z cleanly!
    base_year, base_month, base_day = 2026, 12, 26
    zulu_sec = 16 * 3600 + 40 * 60  # 16:40:00Z
    real_ms = start_real_ms if start_real_ms is not None else int(time.time() * 1000)

    vhhh_lat, vhhh_lon = 22.3089, 113.9146
    heca_lat, heca_lon = 30.1219, 31.4056
    frames: List[TelemetryFrame] = []

    def push(
        dt_sim_sec: float,
        lat: float,
        lon: float,
        alt_ft: float,
        gs_kt: float,
        vs_fpm: float,
        hdg_deg: float,
        fuel_kg: float,
        on_ground: bool,
        engines: bool,
        brake: bool,
        paused: bool = False,
        crashed: bool = False,
        dt_real_ms: int = 1000,
    ) -> None:
        nonlocal zulu_sec, real_ms
        zulu_sec += dt_sim_sec
        real_ms += dt_real_ms
        frames.append(
            TelemetryFrame(
                real_ts_ms=real_ms,
                sim_time_utc=compose_sim_utc(base_year, base_month, base_day, zulu_sec),
                lat=lat,
                lon=lon,
                alt_ft=alt_ft,
                gs_kt=gs_kt,
                vs_fpm=vs_fpm,
                hdg_deg=hdg_deg,
                fuel_kg=fuel_kg,
                on_ground=on_ground,
                engines_running=engines,
                parking_brake=brake,
                paused=paused,
                crashed=crashed,
                callsign=callsign,
            )
        )

    # 1. PREFLIGHT at gate VHHH (2 frames)
    for _ in range(2):
        push(60, vhhh_lat, vhhh_lon, 28, 0, 0, 72, 92000, True, False, True)

    # 2. Pushback & TAXI_OUT -> triggers OUT (16:45:00Z)
    push(180, vhhh_lat, vhhh_lon, 28, 3, 0, 252, 91900, True, True, False)
    push(60, vhhh_lat, vhhh_lon, 28, 12, 0, 72, 91700, True, True, False)
    push(240, vhhh_lat, vhhh_lon, 28, 18, 0, 72, 91300, True, True, False)

    # Runway roll + single-frame bump (must NOT falsely trigger OFF!)
    push(60, vhhh_lat, vhhh_lon, 28, 42, 20, 72, 91100, False, True, False)
    push(5, vhhh_lat, vhhh_lon, 28, 65, 0, 72, 91050, True, True, False)
    push(15, vhhh_lat, vhhh_lon, 28, 130, 0, 72, 90950, True, True, False)

    # 3. Rotation & Liftoff -> triggers OFF (~16:54:20Z)
    for i in range(4):
        push(
            10,
            vhhh_lat + 0.01 * (i + 1),
            vhhh_lon + 0.02 * (i + 1),
            120 + i * 280,
            162 + i * 10,
            2200,
            255,
            90800 - i * 80,
            False,
            True,
            False,
        )

    # Crash / CTD scenario branch
    if crash_mode:
        push(120, vhhh_lat + 0.15, vhhh_lon - 0.15, 7800, 265, 1900, 275, 89500, False, True, False)
        push(60, vhhh_lat + 0.25, vhhh_lon - 0.30, 9600, 280, -3200, 275, 89100, False, True, False, crashed=True)
        return frames

    # 4. Climb to FL360 (~24 min)
    for step in range(1, 7):
        t = step / 6.0
        push(
            240,
            _lerp(vhhh_lat, heca_lat, 0.04 * t),
            _lerp(vhhh_lon, heca_lon, 0.04 * t),
            _lerp(1800, 36000, t),
            _lerp(240, 465, t),
            1800 if step < 6 else 120,
            285,
            90000 - step * 650,
            False,
            True,
            False,
        )

    # 5. Level off at FL360 -> triggers TOC FL360
    for i in range(5):
        push(
            120,
            _lerp(vhhh_lat, heca_lat, 0.05 + 0.01 * i),
            _lerp(vhhh_lon, heca_lon, 0.05 + 0.01 * i),
            36000 + (i % 2) * 20,
            472,
            0,
            286,
            85500 - i * 240,
            False,
            True,
            False,
        )

    # 6. Transient cruise dip (-600 ft, < 1500 ft threshold) -> must NOT falsely trigger TOD!
    push(180, _lerp(vhhh_lat, heca_lat, 0.15), _lerp(vhhh_lon, heca_lon, 0.15), 35400, 470, -450, 286, 82000, False, True, False)
    push(180, _lerp(vhhh_lat, heca_lat, 0.17), _lerp(vhhh_lon, heca_lon, 0.17), 35980, 472, 250, 286, 81600, False, True, False)
    push(180, _lerp(vhhh_lat, heca_lat, 0.19), _lerp(vhhh_lon, heca_lon, 0.19), 36000, 474, 0, 286, 81200, False, True, False)

    # 7. Mid-cruise Step Climb FL360 -> FL380 (triggers S/C)
    push(7200, _lerp(vhhh_lat, heca_lat, 0.38), _lerp(vhhh_lon, heca_lon, 0.38), 36000, 478, 0, 288, 66000, False, True, False)
    push(120, _lerp(vhhh_lat, heca_lat, 0.40), _lerp(vhhh_lon, heca_lon, 0.40), 36450, 474, 700, 288, 65600, False, True, False)
    push(120, _lerp(vhhh_lat, heca_lat, 0.42), _lerp(vhhh_lon, heca_lon, 0.42), 37300, 472, 650, 288, 65200, False, True, False)
    for i in range(4):
        push(
            120,
            _lerp(vhhh_lat, heca_lat, 0.44 + 0.01 * i),
            _lerp(vhhh_lon, heca_lon, 0.44 + 0.01 * i),
            38000 + (i % 2) * 15,
            482,
            0,
            288,
            64700 - i * 220,
            False,
            True,
            False,
        )

    # 8. Simulated PAUSED (10s real pause, sim clock frozen)
    for _ in range(2):
        push(0, _lerp(vhhh_lat, heca_lat, 0.48), _lerp(vhhh_lon, heca_lon, 0.48), 38000, 482, 0, 288, 63800, False, True, False, paused=True, dt_real_ms=5000)

    # 9. Continue cruise across 00:00Z midnight into 2026-12-27 (~03:15Z)
    push(14400, _lerp(vhhh_lat, heca_lat, 0.72), _lerp(vhhh_lon, heca_lon, 0.72), 38000, 485, 0, 290, 42500, False, True, False)
    push(10800, _lerp(vhhh_lat, heca_lat, 0.90), _lerp(vhhh_lon, heca_lon, 0.90), 38000, 482, 0, 290, 25000, False, True, False)

    # 10. Top of Descent (TOD FL380 -> candidate at -500 ft, confirmed at -2000 ft)
    push(120, _lerp(vhhh_lat, heca_lat, 0.92), _lerp(vhhh_lon, heca_lon, 0.92), 37450, 470, -1400, 290, 24800, False, True, False)
    push(180, _lerp(vhhh_lat, heca_lat, 0.94), _lerp(vhhh_lon, heca_lon, 0.94), 35200, 455, -1800, 290, 24600, False, True, False)
    push(600, _lerp(vhhh_lat, heca_lat, 0.97), _lerp(vhhh_lon, heca_lon, 0.97), 16000, 340, -1900, 230, 23800, False, True, False)
    push(600, _lerp(vhhh_lat, heca_lat, 0.99), _lerp(vhhh_lon, heca_lon, 0.99), 3200, 195, -800, 230, 23100, False, True, False)
    push(180, heca_lat + 0.02, heca_lon + 0.02, 480, 142, -145, 230, 22800, False, True, False)

    # 11. Touchdown at HECA -> triggers ON (-145 fpm)
    push(10, heca_lat, heca_lon, 382, 132, 0, 230, 22750, True, True, False)
    push(15, heca_lat, heca_lon, 382, 68, 0, 230, 22700, True, True, False)

    # 12. Taxi in & engine shutdown -> triggers IN
    push(300, heca_lat, heca_lon, 382, 14, 0, 110, 22400, True, True, False)
    push(120, heca_lat, heca_lon, 382, 0, 0, 110, 22300, True, False, True)
    push(30, heca_lat, heca_lon, 382, 0, 0, 110, 22300, True, False, True)

    return frames


def generate_replay_bundle(
    crash_mode: bool = False,
    callsign: str = "CX757",
    session_id: str = "mock-vhhh-heca-01",
) -> Dict[str, Any]:
    """Run frames through FlightStateMachine and export a Web-UI-importable replay bundle."""
    frames = build_vhhh_heca_frames(crash_mode=crash_mode, callsign=callsign)
    sm = FlightStateMachine(session_id=session_id, source="MOCK_REPLAY")
    snapshots: List[Dict[str, Any]] = []
    for f in frames:
        snapshots.append(sm.process_frame(f))
    if crash_mode:
        snapshots.append(sm.mark_disconnected(frames[-1].real_ts_ms + 3000))
    return {
        "schema": "myefb-telemetry-replay-v1",
        "scenario": "VHHH-HECA-CRASH" if crash_mode else "VHHH-HECA-FULL",
        "callsign": callsign,
        "generatedAtUtc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "latest": snapshots[-1],
        "snapshots": snapshots,
    }


def export_replay_json(path: str, crash_mode: bool = False, callsign: str = "CX757") -> Path:
    bundle = generate_replay_bundle(crash_mode=crash_mode, callsign=callsign)
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(bundle, ensure_ascii=False, indent=2), encoding="utf-8")
    return out
