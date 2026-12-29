"""CLI entrypoint for MyEFB MSFS SimConnect Light Bridge (Phase 1).

Examples:
  # MacBook replay over localhost HTTP (port 18765) at 120x speed:
  python3 -m msfs_bridge.main --mode mock --speed 120 --port 18765

  # Export deterministic replay JSON for Web UI import:
  python3 -m msfs_bridge.main --mode mock --export ./vhhh_heca_replay.json

  # Windows live MSFS SimConnect mode (local HTTP + optional Supabase):
  python -m msfs_bridge.main --mode simconnect --config ./config.local.toml
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path
from typing import Any, Dict, Optional

from .mock_replay import build_vhhh_heca_frames, export_replay_json
from .publisher import LocalJsonPublisher, SupabaseTelemetryPublisher
from .simconnect_adapter import SimConnectAdapter, SimConnectUnavailableError
from .state_machine import FlightStateMachine


def _load_toml_config(path: Optional[str]) -> Dict[str, Any]:
    if not path:
        return {}
    p = Path(path)
    if not p.exists():
        raise FileNotFoundError(f"Config file not found: {p}")
    try:
        import tomllib  # Python 3.11+
        return tomllib.loads(p.read_text(encoding="utf-8"))
    except ImportError:
        # Lightweight key=value fallback for Python 3.9/3.10
        result: Dict[str, Any] = {}
        section: Dict[str, Any] = result
        for raw_line in p.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("[") and line.endswith("]"):
                sec_name = line[1:-1].strip()
                result[sec_name] = {}
                section = result[sec_name]
                continue
            if "=" in line:
                k, v = line.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if v.lower() in ("true", "false"):
                    section[k] = v.lower() == "true"
                elif v.isdigit():
                    section[k] = int(v)
                else:
                    section[k] = v
        return result


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="msfs_bridge",
        description="MyEFB MSFS SimConnect Light Bridge (Phase 1)",
    )
    parser.add_argument(
        "--mode",
        choices=("mock", "simconnect"),
        default="mock",
        help="Telemetry source: `mock` (Mac/Windows replay) or `simconnect` (Windows MSFS).",
    )
    parser.add_argument("--config", type=str, default=None, help="Optional TOML config file (e.g. config.local.toml).")
    parser.add_argument("--port", type=int, default=None, help="Local CORS HTTP port (default 18765).")
    parser.add_argument("--output-json", type=str, default=None, help="Optional local JSON file to write latest frame.")
    parser.add_argument("--export", type=str, default=None, help="Export replay JSON bundle for Web UI import and exit.")
    parser.add_argument("--crash", action="store_true", help="Run crash/CTD scenario in mock mode.")
    parser.add_argument("--speed", type=float, default=120.0, help="Replay speedup factor in mock mode (default 120).")
    parser.add_argument("--callsign", type=str, default="CX757", help="Flight callsign for mock replay.")
    parser.add_argument("--loop", action="store_true", help="Keep HTTP server alive after mock replay finishes.")
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    args = build_arg_parser().parse_args(argv)
    cfg = _load_toml_config(args.config)
    local_cfg = cfg.get("local") or {}
    sb_cfg = cfg.get("supabase") or {}

    if args.mode == "mock" and args.export:
        out = export_replay_json(args.export, crash_mode=args.crash, callsign=args.callsign)
        print(f"[MyEFB Bridge] Exported replay bundle -> {out}")
        return 0

    port = int(args.port or local_cfg.get("port", 18765))
    out_json = args.output_json or local_cfg.get("output_json")
    local_pub = LocalJsonPublisher(output_path=out_json, http_port=port, enable_http=True)
    local_pub.start()
    print(f"[MyEFB Bridge] Local CORS endpoint ready: http://127.0.0.1:{port}/telemetry")

    sb_pub: Optional[SupabaseTelemetryPublisher] = None
    if sb_cfg.get("enabled") and sb_cfg.get("url") and sb_cfg.get("anon_key"):
        sb_pub = SupabaseTelemetryPublisher(
            supabase_url=sb_cfg["url"],
            anon_key=sb_cfg["anon_key"],
            email=sb_cfg.get("email"),
            password=sb_cfg.get("password"),
            refresh_token=sb_cfg.get("refresh_token"),
            cruise_interval_sec=float(sb_cfg.get("cruise_interval_sec", 45)),
        )
        print("[MyEFB Bridge] Supabase RLS telemetry publisher enabled.")

    session_id = f"{args.mode}-{int(time.time())}"
    sm = FlightStateMachine(
        session_id=session_id,
        source="MOCK_REPLAY" if args.mode == "mock" else "SIMCONNECT",
    )

    def publish_snap(snap: Dict[str, Any], force_sb: bool = False) -> None:
        local_pub.publish(snap)
        if sb_pub is not None:
            try:
                sb_pub.publish(snap, force=force_sb)
            except Exception as exc:
                print(f"[MyEFB Bridge] Supabase push warning: {exc}", file=sys.stderr)

    try:
        if args.mode == "mock":
            frames = build_vhhh_heca_frames(crash_mode=args.crash, callsign=args.callsign)
            delay = max(0.05, 1.0 / max(1.0, args.speed) * 15.0)
            print(f"[MyEFB Bridge] Replaying {len(frames)} frames ({'CRASH' if args.crash else 'FULL VHHH->HECA'})...")
            for idx, frame in enumerate(frames):
                frame.real_ts_ms = int(time.time() * 1000)
                snap = sm.process_frame(frame)
                publish_snap(snap)
                if idx == 0 or idx == len(frames) - 1 or snap["warnings"]:
                    print(
                        f"  [{snap['phase']}] {snap['simTimeUtc']} FL{round(snap['altitudeFt']/100)} "
                        f"GS {snap['groundSpeedKt']}kt warnings={snap['warnings']}"
                    )
                time.sleep(delay)
            if args.crash:
                snap = sm.mark_disconnected(int(time.time() * 1000))
                publish_snap(snap, force_sb=True)
            print("[MyEFB Bridge] Replay complete. Final OOOI events:", sm.events.to_dict())
            if args.loop:
                print("[MyEFB Bridge] Keeping HTTP server alive (Ctrl+C to quit)...")
                while True:
                    time.sleep(1.0)
        else:
            adapter = SimConnectAdapter(callsign_override=cfg.get("callsign") or None)
            print("[MyEFB Bridge] Connecting to MSFS SimConnect...")
            adapter.run_loop(
                on_frame=lambda fr: publish_snap(sm.process_frame(fr)),
                on_disconnect=lambda ts: publish_snap(sm.mark_disconnected(ts), force_sb=True),
                poll_interval_sec=float(local_cfg.get("poll_interval_sec", 1.0)),
            )
    except SimConnectUnavailableError as exc:
        print(f"[MyEFB Bridge] {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("\n[MyEFB Bridge] Stopped by user.")
    finally:
        local_pub.stop()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
