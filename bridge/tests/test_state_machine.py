"""Stdlib unittest suite for MyEFB MSFS Bridge OOOI / TOC / S/C / TOD state machine.

Runs on macOS with zero third-party packages:
  python3 -m unittest discover -s bridge/tests -v
"""

from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from msfs_bridge.mock_replay import build_vhhh_heca_frames, generate_replay_bundle
from msfs_bridge.state_machine import FlightStateMachine, TelemetryFrame, compose_sim_utc


class TestFlightStateMachine(unittest.TestCase):
    def test_compose_sim_utc_midnight_rollover(self) -> None:
        # 23:59:30Z -> 2026-12-26T23:59:30Z
        self.assertEqual(compose_sim_utc(2026, 12, 26, 86370), "2026-12-26T23:59:30Z")
        # 86400s + 95s -> rolls cleanly into 2026-12-27T00:01:35Z
        self.assertEqual(compose_sim_utc(2026, 12, 26, 86495), "2026-12-27T00:01:35Z")
        # Year-end rollover 2026-12-31 + 86460s -> 2027-01-01T00:01:00Z
        self.assertEqual(compose_sim_utc(2026, 12, 31, 86460), "2027-01-01T00:01:00Z")

    def test_full_vhhh_heca_replay_captures_all_events_and_debounce(self) -> None:
        frames = build_vhhh_heca_frames(crash_mode=False, start_real_ms=1_700_000_000_000)
        sm = FlightStateMachine(session_id="test-full", source="MOCK_REPLAY")
        saw_paused = False
        saw_cruise_after_dip = False
        tod_before_dip_recovery = None

        for idx, frame in enumerate(frames):
            snap = sm.process_frame(frame)
            if "PAUSED" in snap["warnings"]:
                saw_paused = True
            # After transient 600ft dip (alt 35400 -> 36000), TOD must STILL be None and phase CRUISE!
            if frame.alt_ft == 35980 and frame.vs_fpm == 250:
                tod_before_dip_recovery = snap["events"].get("todUtc")
                saw_cruise_after_dip = snap["phase"] == "CRUISE"

        final = sm.to_snapshot()
        ev = final["events"]

        self.assertEqual(final["phase"], "SHUTDOWN")
        self.assertTrue(saw_paused, "PAUSED warning must trigger during simulated pause")
        self.assertTrue(saw_cruise_after_dip, "Transient 600ft cruise dip must stay in CRUISE")
        self.assertIsNone(tod_before_dip_recovery, "Transient <1500ft dip must NOT trigger TOD")

        # All OOOI + TOC + S/C + TOD captured
        self.assertIsNotNone(ev.get("outUtc"))
        self.assertIsNotNone(ev.get("offUtc"))
        self.assertIsNotNone(ev.get("tocUtc"))
        self.assertEqual(ev.get("tocFl"), 360)
        self.assertIsNotNone(ev.get("todUtc"))
        self.assertEqual(ev.get("todFl"), 380)
        self.assertIsNotNone(ev.get("onUtc"))
        self.assertIsNotNone(ev.get("inUtc"))

        # Step climb FL360 -> FL380 recorded
        scs = ev.get("stepClimbs") or []
        self.assertGreaterEqual(len(scs), 1, "Must capture at least 1 step climb")
        self.assertEqual(scs[0]["fromFl"], 360)
        self.assertEqual(scs[0]["toFl"], 380)

        # Touchdown rate captured accurately (-145 fpm)
        self.assertEqual(ev.get("touchdownFpm"), -145)

        # Block time & flight time positive and realistic (block > flight > 500 min across UTC midnight)
        self.assertIsNotNone(ev.get("flightTimeMin"))
        self.assertIsNotNone(ev.get("blockTimeMin"))
        self.assertGreater(ev["flightTimeMin"], 550)
        self.assertGreater(ev["blockTimeMin"], ev["flightTimeMin"])
        self.assertTrue(ev["outUtc"].startswith("2026-12-26T"))
        self.assertTrue(ev["inUtc"].startswith("2026-12-27T"))

        # Confirm runway bump (at 42 kt) did NOT falsely set OFF early
        self.assertNotEqual(ev["offUtc"], "2026-12-26T16:54:00Z")

    def test_runway_bounce_does_not_false_trigger_off_or_on(self) -> None:
        sm = FlightStateMachine(session_id="test-bounce", source="SIMCONNECT")
        t0 = 1_700_000_000_000
        # Enter TAXI_OUT
        for i in range(3):
            sm.process_frame(
                TelemetryFrame(
                    real_ts_ms=t0 + i * 1000,
                    sim_time_utc=compose_sim_utc(2026, 12, 26, 36000 + i * 10),
                    lat=22.3, lon=113.9, alt_ft=28, gs_kt=15, vs_fpm=0, hdg_deg=70,
                    fuel_kg=80000, on_ground=True, engines_running=True, parking_brake=False,
                )
            )
        self.assertEqual(sm.phase, "TAXI_OUT")
        # 1-frame runway bump airborne at 70 kt then back on ground -> must stay TAXI_OUT
        sm.process_frame(
            TelemetryFrame(
                real_ts_ms=t0 + 4000,
                sim_time_utc=compose_sim_utc(2026, 12, 26, 36040),
                lat=22.3, lon=113.9, alt_ft=32, gs_kt=70, vs_fpm=150, hdg_deg=70,
                fuel_kg=80000, on_ground=False, engines_running=True, parking_brake=False,
            )
        )
        sm.process_frame(
            TelemetryFrame(
                real_ts_ms=t0 + 5000,
                sim_time_utc=compose_sim_utc(2026, 12, 26, 36050),
                lat=22.3, lon=113.9, alt_ft=28, gs_kt=85, vs_fpm=0, hdg_deg=70,
                fuel_kg=80000, on_ground=True, engines_running=True, parking_brake=False,
            )
        )
        self.assertEqual(sm.phase, "TAXI_OUT")
        self.assertIsNone(sm.events.off_utc)

    def test_crash_and_disconnect_warnings(self) -> None:
        bundle = generate_replay_bundle(crash_mode=True, callsign="CX757")
        latest = bundle["latest"]
        self.assertIn("CRASHED", latest["warnings"])
        self.assertIn("DISCONNECTED", latest["warnings"])
        self.assertEqual(bundle["scenario"], "VHHH-HECA-CRASH")


if __name__ == "__main__":
    unittest.main()
