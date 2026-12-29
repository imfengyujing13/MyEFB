"""MyEFB MSFS SimConnect Light Bridge (Phase 1).

Zero heavy dependencies for core state machine and Mac mock replay.
SimConnect is lazy-imported on Windows only.
"""

from .state_machine import (
    FlightEventLog,
    FlightStateMachine,
    StepClimbEvent,
    TelemetryFrame,
    compose_sim_utc,
)

__all__ = [
    "TelemetryFrame",
    "StepClimbEvent",
    "FlightEventLog",
    "FlightStateMachine",
    "compose_sim_utc",
]
