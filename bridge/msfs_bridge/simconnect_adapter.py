"""Windows MSFS SimConnect adapter with lazy import and clean reconnect handling.

Safe to import on macOS/Linux: SimConnect is only imported when `connect()` is called.
"""

from __future__ import annotations

import platform
import time
from typing import Any, Callable, Optional

from .state_machine import TelemetryFrame, compose_sim_utc

LBS_TO_KG = 0.45359237


class SimConnectUnavailableError(RuntimeError):
    """Raised when SimConnect cannot be loaded (e.g. running live mode on macOS)."""


class SimConnectAdapter:
    """Reads MSFS 2020/2024 SimVars and converts them into TelemetryFrame instances."""

    def __init__(self, callsign_override: Optional[str] = None) -> None:
        self.callsign_override = callsign_override
        self._sm: Any = None
        self._aq: Any = None
        self._connected: bool = False

    @property
    def connected(self) -> bool:
        return self._connected

    def connect(self) -> None:
        if platform.system() != "Windows":
            raise SimConnectUnavailableError(
                "SimConnect live mode requires Windows with MSFS 2020/2024 running. "
                "On macOS/Linux, use `--mode mock` to run deterministic flight replay."
            )
        try:
            from SimConnect import AircraftRequests, SimConnect  # type: ignore
        except ImportError as exc:
            raise SimConnectUnavailableError(
                "Python package `SimConnect` is not installed. "
                "Install on Windows via: pip install SimConnect"
            ) from exc

        self._sm = SimConnect()
        self._aq = AircraftRequests(self._sm, _time=200)
        self._connected = True

    def disconnect(self) -> None:
        self._connected = False
        if self._sm is not None:
            try:
                self._sm.exit()
            except Exception:
                pass
        self._sm = None
        self._aq = None

    def _get(self, name: str, default: Any = None) -> Any:
        if self._aq is None:
            return default
        try:
            val = self._aq.get(name)
            return default if val is None else val
        except Exception:
            return default

    def read_frame(self) -> TelemetryFrame:
        if not self._connected or self._aq is None:
            raise ConnectionError("SimConnect is not connected")

        alt_ft = float(self._get("INDICATED_ALTITUDE", self._get("PLANE_ALTITUDE", 0.0)))
        gs_kt = float(self._get("GROUND_VELOCITY", 0.0))
        vs_fpm = float(self._get("VERTICAL_SPEED", 0.0)) * 60.0
        # Some SimConnect wrappers already return fpm; guard unrealistic scaling
        if abs(vs_fpm) > 18000:
            vs_fpm = float(self._get("VERTICAL_SPEED", 0.0))
        hdg_deg = float(self._get("PLANE_HEADING_DEGREES_TRUE", 0.0))
        if abs(hdg_deg) <= 6.3 and hdg_deg != 0:
            # Convert radians -> degrees if wrapper returned radians
            hdg_deg = (hdg_deg * 57.2957795) % 360.0

        fuel_lbs = float(self._get("FUEL_TOTAL_QUANTITY_WEIGHT", 0.0))
        fuel_kg = max(0.0, fuel_lbs * LBS_TO_KG)
        on_ground = bool(int(round(float(self._get("SIM_ON_GROUND", 1)))))
        parking_brake = bool(int(round(float(self._get("BRAKE_PARKING_POSITION", 0)))))

        eng_any = False
        for idx in (1, 2, 3, 4):
            if float(self._get(f"GENERAL_ENG_COMBUSTION:{idx}", 0)) > 0.5:
                eng_any = True
                break
        if not eng_any:
            eng_any = float(self._get("GENERAL_ENG_COMBUSTION:1", 0)) > 0.5

        paused = bool(
            int(round(float(self._get("SIM_DISABLED", 0))))
            or int(round(float(self._get("PAUSE_STATE", 0))))
        )
        crashed = bool(int(round(float(self._get("CRASH_FLAG", 0)))))

        lat = float(self._get("PLANE_LATITUDE", 0.0))
        lon = float(self._get("PLANE_LONGITUDE", 0.0))

        z_year = int(self._get("ZULU_YEAR", 2026))
        z_month = int(self._get("ZULU_MONTH_OF_YEAR", 1))
        z_day = int(self._get("ZULU_DAY_OF_MONTH", 1))
        z_sec = float(self._get("ZULU_TIME", 0.0))
        sim_time_utc = compose_sim_utc(z_year, z_month, z_day, z_sec)

        raw_callsign = self.callsign_override or self._get("ATC_FLIGHT_NUMBER", None)
        callsign = str(raw_callsign).strip() if raw_callsign else None

        return TelemetryFrame(
            real_ts_ms=int(time.time() * 1000),
            sim_time_utc=sim_time_utc,
            lat=lat,
            lon=lon,
            alt_ft=alt_ft,
            gs_kt=gs_kt,
            vs_fpm=vs_fpm,
            hdg_deg=hdg_deg,
            fuel_kg=fuel_kg,
            on_ground=on_ground,
            engines_running=eng_any,
            parking_brake=parking_brake,
            paused=paused,
            crashed=crashed,
            callsign=callsign,
        )

    def run_loop(
        self,
        on_frame: Callable[[TelemetryFrame], None],
        on_disconnect: Callable[[int], None],
        poll_interval_sec: float = 1.0,
        reconnect_delay_sec: float = 5.0,
    ) -> None:
        """Continuously poll SimConnect with automatic reconnect and DISCONNECTED reporting."""
        while True:
            if not self._connected:
                try:
                    self.connect()
                except SimConnectUnavailableError:
                    raise
                except Exception:
                    on_disconnect(int(time.time() * 1000))
                    time.sleep(reconnect_delay_sec)
                    continue
            try:
                frame = self.read_frame()
                on_frame(frame)
                time.sleep(poll_interval_sec)
            except KeyboardInterrupt:
                self.disconnect()
                raise
            except Exception:
                self.disconnect()
                on_disconnect(int(time.time() * 1000))
                time.sleep(reconnect_delay_sec)
